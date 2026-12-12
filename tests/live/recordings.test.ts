import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { deepgramUrl } from "@/lib/audio/deepgram";
import { createDedupe } from "@/lib/pipeline/dedupe";
import { rulesCanRead, trainNumbers } from "@/lib/pipeline/numbers";
import { createTracker, type Utterance } from "@/lib/pipeline/tracker";
import type { AnnouncementEvent, EventType } from "@/lib/pipeline/types";

// Runs recorded announcements through the whole pipeline: Deepgram live (the
// app's settings), the tracker, the rules and the Bedrock fallback. Costs
// Deepgram and Bedrock usage, so it runs only when asked:
//   EVAL_PCM=<dir of 16 kHz mono s16le .raw files> EVAL_OUT=<report.md> pnpm test:live recordings

process.loadEnvFile(".env.local");
const { POST } = await import("@/app/api/extract/route");

const PCM = process.env.EVAL_PCM;
const OUT = process.env.EVAL_OUT ?? "recordings-report.md";

type Label = { type: EventType | null; platform?: number; train?: string };

// From the file names (the team's labels). type null: no alert expected.
const LABELS: Record<string, Label> = {
  "Delay(Marathi)": { type: "delayed" },
  "Gujarathi(arrival)": { type: "arriving" },
  "Gujarathi-hindi-English(platformchange)": { type: "platform_change" },
  "Hindi(arrival)": { type: "arriving" },
  "Hindi-English(Delay)": { type: "delayed" },
  "Hindi-English(Delayy)": { type: "delayed" },
  "Kannada(arrival)": { type: "arriving" },
  "Malayalam(arrival)": { type: "arriving" },
  "Marathi-hindi-English(Delay)": { type: "delayed" },
  "Marathi-hindi-English(platformchange)": { type: "platform_change" },
  Passenger_help_medical_hindi: { type: null },
  "Platform-change_Kannada": { type: "platform_change" },
  "Telugu(arrival)": { type: "arriving" },
  "arriving-shortly-platform1_english": { type: "arriving", platform: 1 },
  bengaluru_hubbali__departure: { type: "departing" },
  "noisy-announcement": { type: null },
  "railwaystation-noise": { type: null },
  "train-1033_kasganj-to-pilibhit_departure-at-right-time-from-platform3_hindi": { type: "departing", platform: 3 },
  "train-12049_arriving-platform1_hindi": { type: "arriving", platform: 1, train: "12049" },
  "train-12727_godavari-express_arrivedonplatform2_telagu-english-hindi": { type: "on_platform", platform: 2, train: "12727" },
  "train-13413_ceresca-express_arriving-shortly-on-platform2_hindi": { type: "arriving", platform: 2, train: "13413" },
  "train-20677_vande-bharat_arrivedonplatform1_telagu-english-hindi": { type: "on_platform", platform: 1, train: "20677" },
  "train-Delayed_hindi": { type: "delayed" },
  "train-cancelled_Kannada": { type: "cancelled", train: "12628" },
};

type Message = { kind: "result"; text: string; isFinal: boolean; at: number } | { kind: "end"; at: number };

// Streams the audio at twice real time, with 2 s of silence after it so the
// last utterance ends, and returns Deepgram's messages with their audio time.
async function transcribe(pcm: Buffer, keyterm?: string): Promise<Message[]> {
  const base = keyterm ? deepgramUrl(keyterm) : deepgramUrl("00000").replace(/&keyterm=00000/, "");
  let url = process.env.EVAL_LANGUAGE ? base.replace("language=hi", `language=${process.env.EVAL_LANGUAGE}`) : base;
  if (process.env.EVAL_SPOKEN && keyterm) {
    const hi = ["शून्य", "एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ"];
    const en = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
    for (const words of [hi, en]) url += `&keyterm=${encodeURIComponent([...keyterm].map((d) => words[+d]).join(" "))}`;
  }
  const ws = new WebSocket(url, ["token", process.env.DEEPGRAM_API_KEY!]);
  const messages: Message[] = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.type === "Results") {
      const text = m.channel.alternatives[0].transcript;
      if (text) messages.push({ kind: "result", text, isFinal: m.is_final, at: (m.start + m.duration) * 1000 });
    } else if (m.type === "UtteranceEnd") {
      messages.push({ kind: "end", at: m.last_word_end * 1000 + 1000 });
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const audio = Buffer.concat([pcm, Buffer.alloc(16000 * 2 * 2)]);
  const chunk = 1600; // 50 ms
  for (let i = 0; i < audio.length; i += chunk) {
    ws.send(audio.subarray(i, i + chunk));
    await new Promise((r) => setTimeout(r, 25));
  }
  const closed = new Promise((r) => (ws.onclose = r));
  ws.send(JSON.stringify({ type: "CloseStream" }));
  await closed;
  return messages;
}

async function askModel(transcript: string, trainNumber: string): Promise<AnnouncementEvent | null> {
  const res = await POST(
    new Request("http://local/api/extract", { method: "POST", body: JSON.stringify({ transcript, trainNumber }) }),
  );
  return res.ok ? (await res.json()).event : null;
}

// The page's logic (src/app/page.tsx), on the audio timeline: the announcement
// is read once, after END_PAUSE_MS of silence (UtteranceEnd + 2 s), and any
// speech cancels the wait. `shown` keeps every final alert with the text it read.
async function pipeline(messages: Message[], train: string) {
  const tracker = createTracker(train);
  const shouldAlert = createDedupe();
  const alerts: AnnouncementEvent[] = [];
  const shown: string[] = [];
  let firstMatch: number | null = null;
  let unclear = false;
  let modelCalls = 0;

  const handle = async (result: Utterance | null, at: number) => {
    if (!result) return;
    const { transcript, match, extraction, done } = result;
    if (!match && rulesCanRead(transcript)) return;
    if (!done) return;
    const show = (event: AnnouncementEvent) => {
      if (shouldAlert(event, at)) alerts.push(event);
      shown.push(`${describeEvent(event)} <- "${transcript}"`);
    };
    if (match && extraction.confident && extraction.event) return show(extraction.event);
    modelCalls++;
    const event = await askModel(transcript, train);
    if (event) show(event);
    else if (match) {
      unclear = true;
      shown.push(`UNCLEAR <- "${transcript}"`);
    }
  };

  let quietUntil: number | null = null;
  for (const m of messages) {
    if (quietUntil !== null && m.at >= quietUntil) {
      await handle(tracker.flush(), quietUntil);
      quietUntil = null;
    }
    if (m.kind === "result") {
      quietUntil = null;
      if (tracker.update(m.text, m.isFinal) && firstMatch === null) firstMatch = m.at;
    } else {
      const result = tracker.end(m.at);
      await handle(result, m.at);
      if (result && !result.done && result.match) quietUntil = m.at + 2000;
    }
  }
  await handle(tracker.flush(), Infinity);
  return { alerts, shown, firstMatch, unclear, modelCalls };
}

const describeEvent = (e: AnnouncementEvent) =>
  `${e.type}${e.platform ? ` p${e.platform}` : ""}${e.delayMinutes ? ` ${e.delayMinutes} min` : ""} (${e.source})`;

describe.skipIf(!PCM)("recordings (live)", () => {
  it("runs every recording through the pipeline", { timeout: 1_800_000 }, async () => {
    const rows: string[] = [];
    const transcripts: string[] = [];
    for (const file of readdirSync(PCM!).filter((f) => f.endsWith(".raw")).sort()) {
      const name = file.replace(/\.raw$/, "");
      const label = LABELS[name] ?? { type: null };
      const messages = await transcribe(readFileSync(join(PCM!, file)), label.train);
      const finals = messages.filter((m) => m.kind === "result" && m.isFinal).map((m) => (m as { text: string }).text);
      const full = finals.join(" ");
      const heard = trainNumbers(full);
      const counts = new Map<string, number>();
      for (const h of heard) counts.set(h, (counts.get(h) ?? 0) + 1);
      const train = label.train ?? [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

      const run = train ? await pipeline(messages, train) : null;
      const got = run?.alerts ?? [];
      const typeOk = label.type === null ? got.length === 0 : got.some((e) => e.type === label.type);
      const platformOk =
        label.platform === undefined || got.some((e) => e.type === label.type && e.platform === label.platform);
      const verdict = typeOk && platformOk ? "OK" : "MISS";
      rows.push(
        `| ${name} | ${label.type ?? "none"}${label.platform ? ` p${label.platform}` : ""} | ${label.train ?? "?"} | ${[...counts.keys()].join(", ") || "none"} | ${train ?? "-"}${label.train ? "" : " (heard)"} | ${run?.firstMatch != null ? `${(run.firstMatch / 1000).toFixed(1)} s` : "no"} | ${got.map(describeEvent).join("; ") || (run?.unclear ? "unclear" : "none")} | ${run?.modelCalls ?? 0} | ${verdict} |`,
      );
      transcripts.push(`### ${name}\n\n${full || "(nothing heard)"}\n\nShown:\n${(run?.shown ?? []).map((x) => `- ${x}`).join("\n") || "- nothing"}\n`);
      console.log(rows.at(-1));
    }
    writeFileSync(
      OUT,
      [
        "# Recordings through the pipeline",
        "",
        "| Recording | Label | Labelled train | Train numbers heard | Listened for | First match (audio time) | Alerts | Model calls | Result |",
        "|---|---|---|---|---|---|---|---|---|",
        ...rows,
        "",
        "## What Deepgram heard",
        "",
        ...transcripts,
      ].join("\n"),
    );
  });
});
