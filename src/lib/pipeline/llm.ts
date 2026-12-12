import { z } from "zod";
import { isSameTrain } from "./match";
import { normalise, rulesCanRead, trainNumbers } from "./numbers";
import type { AnnouncementEvent } from "./types";

// The model is asked which train numbers it hears, without being told the
// passenger's train: told the train, it tends to say "yes" to any number.
// The code then compares numbers itself, the same way the rules do.
export function buildPrompt(transcript: string): string {
  return `You read Indian railway announcement transcripts from speech-to-text. The transcript may be in English, Hindi, Telugu, Kannada or a mix, English or Hindi words may be written in another script, and some words may be misrecognised.

List every train the announcement is about. Write each train number as the 5 digits that were actually said (numbers are often said digit by digit, in any language). If you cannot hear all 5 digits clearly, use null: never guess digits.

Event types: "arriving" = coming in, will arrive soon. "on_platform" = already standing at / is on / has arrived on the platform. "departing" = ready to leave, will leave, departing. "platform_change" = moved to a different platform (give the new platform). "delayed" = late or held up (give delayMinutes if a duration is said). "cancelled" = will not run.

Transcript: """${transcript}"""

Answer with only this JSON, nothing else:
{"trains": [{"trainNumber": "5 digits"|null, "type": "arriving"|"departing"|"on_platform"|"platform_change"|"delayed"|"cancelled"|null, "platform": number|null, "delayMinutes": number|null}]}`;
}

const ModelAnswer = z.object({
  trains: z.array(
    z.object({
      trainNumber: z.string().regex(/^\d{5}$/).nullable(),
      type: z
        .enum(["arriving", "departing", "on_platform", "platform_change", "delayed", "cancelled"])
        .nullable(),
      platform: z.number().int().min(1).max(99).nullable(),
      delayMinutes: z.number().int().min(1).max(1440).nullable(),
    }),
  ),
});

export type ModelResult =
  | { ok: true; event: AnnouncementEvent | null }
  | { ok: false; reason: string; invalid: boolean };

// Turns the model's reply into an event for the passenger's train, or explains
// why it is not trusted. invalid = the reply could not be read at all.
export function readModelAnswer(text: string, transcript: string, trainNumber: string): ModelResult {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json ?? "");
  } catch {
    return { ok: false, reason: "Model reply is not JSON", invalid: true };
  }
  const answer = ModelAnswer.safeParse(parsed);
  if (!answer.success) return { ok: false, reason: "Model reply has the wrong shape", invalid: true };

  const entry = answer.data.trains.find((t) => t.trainNumber && isSameTrain(t.trainNumber, trainNumber));
  if (!entry?.type) return { ok: true, event: null };

  // Where the rules can read the script, check the model against the transcript.
  // Other scripts (Telugu, Kannada, ...) cannot be checked by the rules.
  if (rulesCanRead(transcript)) {
    if (!trainNumbers(transcript).some((h) => isSameTrain(h, trainNumber))) {
      return { ok: false, reason: "Train number not in the transcript", invalid: false };
    }
    if (entry.platform !== null && !normalise(transcript).split(" ").includes(String(entry.platform))) {
      return { ok: false, reason: "Platform not in the transcript", invalid: false };
    }
  }

  return {
    ok: true,
    event: {
      trainNumber,
      type: entry.type,
      platform: entry.platform ?? undefined,
      delayMinutes: entry.type === "delayed" ? (entry.delayMinutes ?? undefined) : undefined,
      source: "llm",
      transcript,
    },
  };
}
