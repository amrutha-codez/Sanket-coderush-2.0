import { describe, expect, it, vi } from "vitest";
import { VIBRATION_PATTERNS, vibrate } from "@/lib/alert/vibrate";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const nav = (userAgent: string, withVibrate = true) => {
  const fn = vi.fn(() => true);
  return { fn, nav: (withVibrate ? { userAgent, vibrate: fn } : { userAgent }) as unknown as Navigator };
};

describe("vibrate", () => {
  it("T6.2 vibrates with the event's pattern on Android", () => {
    const { fn, nav: android } = nav(ANDROID);
    expect(vibrate("platform_change", android)).toBe(true);
    expect(fn).toHaveBeenCalledWith([200, 100, 200, 100, 200]);
    vibrate("match", android);
    expect(fn).toHaveBeenLastCalledWith(VIBRATION_PATTERNS.match);
  });

  it("T6.2 vibrates wherever the API exists, whatever the user agent (Android in desktop-site mode)", () => {
    const { fn, nav: desktopSite } = nav(MAC_CHROME);
    expect(vibrate("cancelled", desktopSite)).toBe(true);
    expect(fn).toHaveBeenCalledWith(VIBRATION_PATTERNS.cancelled);
  });

  it("T6.2 does nothing without the Vibration API (iPhone)", () => {
    expect(vibrate("cancelled", nav(IPHONE, false).nav)).toBe(false);
  });

  it("every signal has a distinct pattern", () => {
    const patterns = Object.values(VIBRATION_PATTERNS).map((p) => p.join(","));
    expect(new Set(patterns).size).toBe(patterns.length);
  });
});
