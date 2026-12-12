import { describe, expect, it } from "vitest";
import { createDedupe } from "@/lib/pipeline/dedupe";
import type { AnnouncementEvent } from "@/lib/pipeline/types";

const event = (platform: number): AnnouncementEvent => ({
  trainNumber: "12627",
  type: "platform_change",
  platform,
  source: "rules",
  transcript: "",
});

describe("dedupe", () => {
  it("T1.16 same event within 2 minutes is suppressed", () => {
    const shouldAlert = createDedupe();
    expect(shouldAlert(event(6), 0)).toBe(true);
    expect(shouldAlert({ ...event(6), transcript: "Hindi repeat" }, 60_000)).toBe(false);
    expect(shouldAlert(event(6), 119_999)).toBe(false);
  });

  it("T1.17 same event after 2 minutes alerts again", () => {
    const shouldAlert = createDedupe();
    expect(shouldAlert(event(6), 0)).toBe(true);
    expect(shouldAlert(event(6), 120_000)).toBe(true);
  });

  it("T1.18 a different event for the same train alerts", () => {
    const shouldAlert = createDedupe();
    expect(shouldAlert(event(5), 0)).toBe(true);
    expect(shouldAlert(event(6), 10_000)).toBe(true);
    expect(shouldAlert({ ...event(6), type: "delayed", platform: undefined, delayMinutes: 20 }, 20_000)).toBe(true);
  });
});
