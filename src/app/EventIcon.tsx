import type { ReactNode } from "react";
import type { EventType } from "@/lib/pipeline/types";

const TRAIN = (
  <>
    <rect x="13" y="5" width="22" height="30" rx="6" />
    <path d="M13 19h22" />
    <circle cx="19" cy="27" r="1.5" />
    <circle cx="29" cy="27" r="1.5" />
    <path d="M17 35l-4 7M31 35l4 7" />
  </>
);

const SHAPES: Record<EventType | "matched", ReactNode> = {
  matched: TRAIN,
  on_platform: (
    <>
      {TRAIN}
      <path d="M4 44h40" />
    </>
  ),
  arriving: <path d="M6 42h36M24 6v26M14 22l10 10 10-10" />,
  departing: <path d="M8 8v32M16 24h24M30 14l10 10-10 10" />,
  platform_change: <path d="M8 16h30M30 8l8 8-8 8M40 32H10M18 24l-8 8 8 8" />,
  delayed: (
    <>
      <circle cx="24" cy="24" r="18" />
      <path d="M24 13v11l8 6" />
    </>
  ),
  cancelled: (
    <>
      <circle cx="24" cy="24" r="18" />
      <path d="M11.5 11.5l25 25" />
    </>
  ),
};

export function EventIcon({ type }: { type: EventType | "matched" }) {
  return (
    <svg
      className="event-icon"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SHAPES[type]}
    </svg>
  );
}
