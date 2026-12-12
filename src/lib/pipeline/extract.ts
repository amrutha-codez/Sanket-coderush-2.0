import { isSameTrain } from "./match";
import { normalise } from "./numbers";
import type { AnnouncementEvent, EventType, Extraction } from "./types";

const CANONICAL = new Map<string, string>([
  ...["platform", "plat", "pf", "प्लेटफार्म", "प्लेटफॉर्म", "प्लैटफॉर्म", "प्लेटफोर्म"].map(
    (w): [string, string] => [w, "platform"],
  ),
  ...["number", "sankhya", "kramank", "संख्या", "क्रमांक", "नंबर", "नम्बर"].map((w): [string, string] => [w, "number"]),
]);

function prepare(text: string): string {
  return normalise(text)
    .split(" ")
    .map((t) => CANONICAL.get(t) ?? t)
    .join(" ");
}

// Highest priority first: a cancellation outranks everything, and "will arrive
// late" or "will now arrive on platform 6 instead of 4" are not arrivals.
const CUES: [EventType, string[]][] = [
  ["cancelled", ["cancel", "will not run", "रद्द", "radd", "निरस्त", "nirast"]],
  [
    "platform_change",
    [
      "platform changed", "platform has been changed", "platform is changed", "platform change",
      "change in platform", "changed to platform", "instead of platform",
      "बदल", "परिवर्तन", "के स्थान पर", "के बजाय", "की जगह",
      "badal", "parivartan", "ke sthan par", "ke bajaye", "ki jagah",
    ],
  ],
  [
    "delayed",
    [
      "late", "delay", "running behind", "behind schedule", "reschedul",
      "देर", "विलंब", "विलम्ब", "लेट", "deri", "der se", "vilamb",
    ],
  ],
  [
    "departing",
    [
      "depart", "will leave", "leaving", "ready to leave", "about to leave",
      "जाने के लिए तैयार", "छूट", "रवाना", "प्रस्थान",
      "jaane ke liye taiyar", "jane ke liye taiyar", "chhoot", "chhut", "ravana", "prasthan",
    ],
  ],
  [
    "on_platform",
    [
      "standing on", "is standing", "has arrived", "arrived on", "arrived at", "has reached", "is on platform",
      "is at platform", "is now on platform",
      "खड़ी", "पहुंच चुकी", "पहुँच चुकी", "पहुंच गई", "पहुँच गई", "पहुंच गयी", "पहुँच गयी",
      "आ चुकी", "आ गई", "आ गयी", "लग चुकी", "लगी हुई",
      "khadi", "pahunch chuki", "pahunch gayi", "aa chuki", "aa gayi", "lag chuki",
    ],
  ],
  [
    "arriving",
    [
      "arriv", "come", "coming", "reach",
      "आ रही", "आने वाली", "आएगी", "आयेगी", "पहुंच",
      "aa rahi", "aane wali", "aayegi", "aaegi", "pahunch",
    ],
  ],
].map(([type, cues]) => [type as EventType, (cues as string[]).map(prepare)]);

const PLATFORM_RE = /(?<=^| )(?:platform (?:number |no |num )?(\d{1,2})|(\d{1,2}) number platform)(?= |$)/g;
const OLD_AFTER = [" के स्थान पर", " के बजाय", " की जगह", " से", " ke sthan par", " ke bajaye", " ki jagah", " se"].map(
  (s) => " " + prepare(s),
);

function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text}`.includes(` ${phrase}`);
}

// The part of the announcement about this train: from its number up to the next
// other train number. If the number was not heard (name match), the whole text.
function segmentFor(text: string, trainNumber: string): string {
  const tokens = text.split(" ");
  const isTrain = (t: string) => /^\d{5}$/.test(t);
  const start = tokens.findIndex((t) => isTrain(t) && isSameTrain(t, trainNumber));
  if (start === -1) return text;
  const end = tokens.findIndex((t, i) => i > start && isTrain(t) && !isSameTrain(t, trainNumber));
  return tokens.slice(start, end === -1 ? undefined : end).join(" ");
}

function findPlatform(text: string, type: EventType): number | undefined {
  const mentions = [...text.matchAll(PLATFORM_RE)].map((m) => ({
    platform: Number(m[1] ?? m[2]),
    before: text.slice(0, m.index),
    after: text.slice(m.index + m[0].length),
  }));
  if (type !== "platform_change") return mentions[0]?.platform;

  const fresh = mentions.filter(
    (m) => !m.before.endsWith("instead of ") && !OLD_AFTER.some((s) => m.after.startsWith(s)),
  );
  return (fresh.find((m) => m.before.endsWith(" to ")) ?? fresh[0])?.platform;
}

const HOUR = "(?:hours?|hrs?|ghanta|ghante|घंटा|घंटे|घण्टा|घण्टे|घंटों)";
const MINUTE = "(?:minutes?|mins?|minat|minit|मिनट|मिनिट|मिनटों)";
// Hindi fractions of an hour, written with or without the nukta (ढ़ / ढ).
const FRACTION_HOURS: [RegExp, number][] = [
  [new RegExp(`(?<=^| )(?:sawa|सवा) ${HOUR}`), 75],
  [new RegExp(`(?<=^| )(?:dedh|डेढ़|डेढ़|डेढ) ${HOUR}`), 90],
  [new RegExp(`(?<=^| )(?:dhai|ढाई|ढ़ाई) ${HOUR}`), 150],
];

// Clock times: "at 8 hours", "at 18 hours 30 minutes", "8 बजे", "3 बजकर 20 मिनट", "18:30".
const TIMES = [
  new RegExp(`(?<=^| )at (\\d{1,2}) ${HOUR}(?: (\\d{1,2}) ${MINUTE})?(?= |$)`, "g"),
  new RegExp(`(?<=^| )(\\d{1,2}) (?:बजकर|bajkar) (\\d{1,2}) ${MINUTE}(?= |$)`, "g"),
  /(?<=^| )(\d{1,2}) (?:बजे|baje)(?= |$)/g,
  /(?<=^| )(\d{1,2}):(\d{2})(?= |$)/g,
];

function findTime(text: string): string | undefined {
  const found = TIMES.flatMap((re) => [...text.matchAll(re)])
    .filter((m) => Number(m[1]) < 24 && Number(m[2] ?? 0) < 60)
    .sort((x, y) => x.index - y.index)[0];
  return found && `${Number(found[1])}:${String(Number(found[2] ?? 0)).padStart(2, "0")}`;
}

// The first duration said, after removing clock times ("expected at 8 hours" is
// not 8 hours late). Hindi and English repeat the delay, so they are not added.
function findDelay(text: string): number | undefined {
  const t = TIMES.reduce((acc, re) => acc.replace(re, " "), text);
  const candidates: [number, number][] = [];
  for (const m of t.matchAll(new RegExp(`(?<=^| )(\\d+)( and a half)? ${HOUR}(?: (\\d+) ${MINUTE})?(?= |$)`, "g"))) {
    candidates.push([m.index, Number(m[1]) * 60 + (m[2] ? 30 : 0) + Number(m[3] ?? 0)]);
  }
  for (const m of t.matchAll(new RegExp(`(?<=^| )(\\d+) ${MINUTE}(?= |$)`, "g"))) candidates.push([m.index, Number(m[1])]);
  for (const m of t.matchAll(/half an hour|aadha ghanta|आधा घंटा|आधे घंटे/g)) candidates.push([m.index, 30]);
  for (const m of t.matchAll(/(?<=^| )(?<!half )an hour(?= |$)/g)) candidates.push([m.index, 60]);
  for (const [re, minutes] of FRACTION_HOURS) {
    const m = t.match(re);
    if (m) candidates.push([m.index ?? 0, minutes]);
  }
  // A minute count inside "1 hour 20 minutes" is part of the hour phrase found first.
  const first = candidates.filter(([, n]) => n > 0).sort((x, y) => x[0] - y[0])[0];
  return first?.[1];
}

// Spoken digits are joined into one number, so a number said right after the
// train number ("12627 छह नंबर प्लेटफार्म") is glued onto it: split it off.
function splitTrain(text: string, trainNumber: string): string {
  return text.replace(new RegExp(`(?<=^| )${trainNumber}(\\d{1,2})(?= |$)`, "g"), `${trainNumber} $1`);
}

export function extractEvent(transcript: string, trainNumber: string): Extraction {
  const text = segmentFor(splitTrain(prepare(transcript), trainNumber), trainNumber);
  const found = CUES.find(([, cues]) => cues.some((c) => hasPhrase(text, c)));
  if (!found) return { confident: false, event: null };

  const type = found[0];
  const event: AnnouncementEvent = {
    trainNumber,
    type,
    platform: findPlatform(text, type),
    delayMinutes: type === "delayed" ? findDelay(text) : undefined,
    time: findTime(text),
    source: "rules",
    transcript,
  };
  return { confident: type !== "platform_change" || event.platform !== undefined, event };
}
