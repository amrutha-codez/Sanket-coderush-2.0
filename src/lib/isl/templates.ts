import type { AnnouncementEvent } from "@/lib/pipeline/types";

// Template gloss: the fixed ISL sign order for each event, always available
// (the AI gloss is optional). Order follows ISL: subject first, verb last,
// time before the verb. A Deaf ISL user must confirm each template (T7.17).

const DIGITS = ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE"];

// Numbers with their own sign in the clip set.
const NUMBER_SIGNS: Record<number, string> = {
  ...Object.fromEntries(DIGITS.map((token, n) => [n, token])),
  10: "TEN", 11: "ELEVEN", 12: "TWELVE", 13: "THIRTEEN", 14: "FOURTEEN", 15: "FIFTEEN",
  16: "SIXTEEN", 17: "SEVENTEEN", 18: "EIGHTEEN", 19: "NINETEEN", 20: "TWENTY",
  21: "TWENTY_ONE", 30: "THIRTY", 50: "FIFTY", 60: "SIXTY", 70: "SEVENTY",
};

// "Platform <n>" signed as one phrase, from one signer, where the clip set has it.
const PLATFORM_PHRASES: Record<number, string> = {
  1: "PLATFORM_ONE", 2: "PLATFORM_TWO", 3: "PLATFORM_THREE", 4: "PLATFORM_FOUR",
};

const LABELS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(NUMBER_SIGNS).map(([n, token]) => [token, n])),
  ...Object.fromEntries(Object.entries(PLATFORM_PHRASES).map(([n, token]) => [token, `platform ${n}`])),
};

export function digitTokens(digits: string): string[] {
  return [...digits].map((d) => DIGITS[Number(d)]);
}

// A number with its own sign, else signed digit by digit (45 -> FOUR FIVE).
export function numberTokens(n: number): string[] {
  return NUMBER_SIGNS[n] ? [NUMBER_SIGNS[n]] : digitTokens(String(n));
}

function durationTokens(minutes: number): string[] {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [
    ...(hours ? [...numberTokens(hours), "HOUR"] : []),
    ...(rest ? [...numberTokens(rest), "MINUTE"] : []),
  ];
}

export function templateGloss(event: AnnouncementEvent): string[] {
  const train = ["TRAIN", ...digitTokens(event.trainNumber)];
  const platform =
    event.platform === undefined
      ? []
      : PLATFORM_PHRASES[event.platform]
        ? [PLATFORM_PHRASES[event.platform]]
        : ["PLATFORM", ...numberTokens(event.platform)];
  switch (event.type) {
    case "arriving":
      return [...train, ...platform, "COME"];
    case "departing":
      return [...train, ...platform, "GO"];
    case "on_platform":
      return [...train, ...platform, "ARRIVE"];
    case "platform_change":
      return [...train, "PLATFORM", "CHANGE", ...platform];
    case "delayed":
      return [...train, ...durationTokens(event.delayMinutes ?? 0), "LATE", ...(platform.length ? [...platform, "COME"] : [])];
    case "cancelled":
      return [...train, "CANCEL"];
  }
}

// The word shown under the video: numbers as digits ("21"), others in lower case.
export function tokenLabel(token: string): string {
  return LABELS[token] ?? token.toLowerCase().replace(/_/g, " ");
}
