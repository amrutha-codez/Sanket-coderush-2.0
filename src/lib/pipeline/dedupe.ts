import type { AnnouncementEvent } from "./types";

export const DEDUPE_WINDOW_MS = 2 * 60 * 1000;

// Returns a check that is true when the event should alert, and false when the
// same event (e.g. the Hindi repeat of an English announcement) was seen within
// the window. A suppressed repeat does not extend the window.
export function createDedupe(windowMs = DEDUPE_WINDOW_MS) {
  const lastAlert = new Map<string, number>();
  return (event: AnnouncementEvent, now: number): boolean => {
    const key = [event.trainNumber, event.type, event.platform, event.delayMinutes].join("|");
    const last = lastAlert.get(key);
    if (last !== undefined && now - last < windowMs) return false;
    lastAlert.set(key, now);
    return true;
  };
}
