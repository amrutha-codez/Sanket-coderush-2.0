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

function findDelay(text: string): number | undefined {
  const hours = text.match(/(?<=^| )(\d+) (?:hours?|hrs?|ghanta|ghante|घंटा|घंटे|घण्टा|घण्टे)(?= |$)/);
  const minutes = text.match(/(?<=^| )(\d+) (?:minutes?|mins?|minat|मिनट)(?= |$)/);
  let total = 0;
  if (hours) total += Number(hours[1]) * 60;
  if (minutes) total += Number(minutes[1]);
  if (/half an hour|aadha ghanta|आधा घंटा|आधे घंटे/.test(text)) total += 30;
  if (/(?<=^| )(?:dedh|डेढ) (?:ghanta|ghante|घंटा|घंटे|hours?)/.test(text)) total += 90;
  return total > 0 ? total : undefined;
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
    source: "rules",
    transcript,
  };
  return { confident: type !== "platform_change" || event.platform !== undefined, event };
}
