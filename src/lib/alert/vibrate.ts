import type { EventType } from "@/lib/pipeline/types";

export type Signal = "match" | EventType;

// Milliseconds, vibrate/pause alternating. Each pattern is distinct so the
// event can be told apart without looking at the screen.
export const VIBRATION_PATTERNS: Record<Signal, number[]> = {
  match: [400, 100, 400],
  arriving: [100, 100, 100],
  departing: [300, 100, 100, 100, 300],
  on_platform: [250, 250, 250],
  platform_change: [200, 100, 200, 100, 200],
  delayed: [500, 200, 500],
  cancelled: [800, 200, 800, 200, 800],
};

export function isAndroid(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

// Only Android browsers vibrate; iOS Safari has no Vibration API and desktop
// Chrome accepts the call but does nothing.
export function vibrate(signal: Signal, nav: Navigator = navigator): boolean {
  if (!isAndroid(nav.userAgent) || !("vibrate" in nav)) return false;
  return nav.vibrate(VIBRATION_PATTERNS[signal]);
}
