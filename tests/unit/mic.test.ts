import { describe, expect, it } from "vitest";
import { audioLevel, micErrorMessage } from "@/lib/audio/mic";

describe("mic", () => {
  it("T4.2 permission errors map to clear messages", () => {
    expect(micErrorMessage(new DOMException("denied", "NotAllowedError"))).toMatch(
      /Microphone access is blocked/,
    );
    expect(micErrorMessage(new DOMException("insecure", "SecurityError"))).toMatch(/https/);
    expect(micErrorMessage(new DOMException("none", "NotFoundError"))).toMatch(/No microphone/);
    expect(micErrorMessage(new Error("other"))).toMatch(/could not be started/);
  });

  it("audio level is 0 for silence and capped at 1", () => {
    expect(audioLevel(new Int16Array(800))).toBe(0);
    expect(audioLevel(new Int16Array(800).fill(32767))).toBe(1);
  });
});
