import type { EventType } from "@/lib/pipeline/types";

export type Signal = "match" | EventType;

// Milliseconds, vibrate/pause alternating. Each pattern is distinct so the
// event can be told apart without looking at the screen.
export const VIBRATION_PATTERNS: Record<Signal, number[]> = {
  // Long, so it is felt in a hand or a pocket.
  match: [600, 150, 600, 150, 600],
  arriving: [100, 100, 100],
  departing: [300, 100, 100, 100, 300],
  on_platform: [250, 250, 250],
  platform_change: [200, 100, 200, 100, 200],
  delayed: [500, 200, 500],
  cancelled: [800, 200, 800, 200, 800],
};

// Called wherever the Vibration API exists: Android phones vibrate, iOS
// Safari has no API, desktop Chrome accepts the call and does nothing. The
// user agent is not checked: Chrome's "Desktop site" mode drops "Android".
// False when the browser refuses (no API, or no tap on the page yet).
export function vibrate(signal: Signal, nav: Navigator = navigator): boolean {
  if (!("vibrate" in nav)) return false;
  return nav.vibrate(VIBRATION_PATTERNS[signal]);
}
