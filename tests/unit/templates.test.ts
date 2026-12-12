import { describe, expect, it } from "vitest";
import { clipUrl } from "@/lib/isl/manifest";
import { playlist } from "@/lib/isl/player";
import { numberTokens, templateGloss, tokenLabel } from "@/lib/isl/templates";
import type { AnnouncementEvent, EventType } from "@/lib/pipeline/types";
import trims from "../../scripts/trims.json";

const event = (type: EventType, extra: Partial<AnnouncementEvent> = {}): AnnouncementEvent => ({
  trainNumber: "12627",
  type,
  source: "rules",
  transcript: "",
  ...extra,
});

const TRAIN = ["TRAIN", "ONE", "TWO", "SIX", "TWO", "SEVEN"];
const ALL_TYPES: EventType[] = ["arriving", "departing", "on_platform", "platform_change", "delayed", "cancelled"];

describe("template gloss", () => {
  it("T7.6 every event type has a template gloss", () => {
    expect(templateGloss(event("arriving", { platform: 6 }))).toEqual([...TRAIN, "PLATFORM", "SIX", "COME"]);
    expect(templateGloss(event("departing", { platform: 3 }))).toEqual([...TRAIN, "PLATFORM_THREE", "GO"]);
    expect(templateGloss(event("on_platform", { platform: 1 }))).toEqual([...TRAIN, "PLATFORM_ONE", "ARRIVE"]);
    expect(templateGloss(event("platform_change", { platform: 6 }))).toEqual([...TRAIN, "PLATFORM", "CHANGE", "PLATFORM", "SIX"]);
    expect(templateGloss(event("delayed", { delayMinutes: 20 }))).toEqual([...TRAIN, "TWENTY", "MINUTE", "LATE"]);
    expect(templateGloss(event("delayed", { delayMinutes: 30, platform: 5 }))).toEqual([...TRAIN, "THIRTY", "MINUTE", "LATE", "PLATFORM", "FIVE", "COME"]);
    expect(templateGloss(event("cancelled"))).toEqual([...TRAIN, "CANCEL"]);
    expect(templateGloss(event("arriving"))).toEqual([...TRAIN, "COME"]);
    expect(templateGloss(event("platform_change", { platform: 2 }))).toEqual([...TRAIN, "PLATFORM", "CHANGE", "PLATFORM_TWO"]);
    expect(tokenLabel("PLATFORM_FOUR")).toBe("platform 4");
    expect(templateGloss(event("delayed"))).toEqual([...TRAIN, "LATE"]);
  });

  it("T7.7 train number is signed digit by digit", () => {
    expect(templateGloss(event("cancelled", { trainNumber: "22691" })).slice(0, 6)).toEqual([
      "TRAIN", "TWO", "TWO", "SIX", "NINE", "ONE",
    ]);
  });

  it("T7.8 numbers use their own sign when there is one, else digits", () => {
    expect(numberTokens(20)).toEqual(["TWENTY"]);
    expect(numberTokens(21)).toEqual(["TWENTY_ONE"]);
    expect(numberTokens(45)).toEqual(["FOUR", "FIVE"]);
    expect(numberTokens(0)).toEqual(["ZERO"]);
    expect(templateGloss(event("delayed", { delayMinutes: 80 }))).toEqual([
      ...TRAIN, "ONE", "HOUR", "TWENTY", "MINUTE", "LATE",
    ]);
    expect(templateGloss(event("delayed", { delayMinutes: 120 }))).toEqual([...TRAIN, "TWO", "HOUR", "LATE"]);
  });

  it("T7.9 every template token exists in the manifest", () => {
    const vocabulary = new Set(Object.keys(trims.clips));
    const used = new Set<string>();
    for (const type of ALL_TYPES) {
      for (const n of [0, 6, 13, 21, 45, 80, 125]) {
        templateGloss(event(type, { platform: n, delayMinutes: n })).forEach((t) => used.add(t));
      }
    }
    expect([...used].filter((t) => !vocabulary.has(t))).toEqual([]);
    expect([...used].filter((t) => !clipUrl(t))).toEqual([]);
  });

  it("labels numbers as digits and words in lower case", () => {
    expect(tokenLabel("TWENTY_ONE")).toBe("21");
    expect(tokenLabel("SIX")).toBe("6");
    expect(tokenLabel("PLATFORM")).toBe("platform");
  });
});

describe("playlist", () => {
  it("alternates clips between the two video elements and marks missing signs", () => {
    const steps = playlist(["TRAIN", "ONE", "STATION", "SIX", "COME"]);
    expect(steps.map((s) => [s.token, s.src ?? null, s.slot])).toEqual([
      ["TRAIN", "/isl/TRAIN.mp4", 0],
      ["ONE", "/isl/ONE.mp4", 1],
      ["STATION", null, 0],
      ["SIX", "/isl/SIX.mp4", 0],
      ["COME", "/isl/COME.mp4", 1],
    ]);
    expect(steps[2].label).toBe("station");
  });
});
