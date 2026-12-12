export type EventType =
  | "arriving"
  | "departing"
  | "on_platform"
  | "platform_change"
  | "delayed"
  | "cancelled";

export type AnnouncementEvent = {
  trainNumber: string;
  type: EventType;
  platform?: number;
  delayMinutes?: number;
  // The time the announcement gives ("expected at 18 hours", "3 बजकर 20 मिनट"), "H:MM".
  time?: string;
  source: "rules" | "llm";
  transcript: string;
};

export type TrainMatch = {
  by: "number" | "fuzzy" | "name";
  heard: string;
};

// confident: false means the rules could not settle the event; use the LLM fallback.
export type Extraction = {
  confident: boolean;
  event: AnnouncementEvent | null;
};
