import { ANNOUNCED, LISTENING, describeEvent, duration } from "@/lib/alert/describe";
import { digitTokens, templateGloss } from "@/lib/isl/templates";
import type { AnnouncementEvent } from "@/lib/pipeline/types";
import { EventIcon } from "./EventIcon";
import { IslPlayer } from "./IslPlayer";

export type Alert = { at: number } & (
  | { kind: "matched" }
  | { kind: "event"; event: AnnouncementEvent }
  | { kind: "unclear"; transcript: string }
);

type Props = {
  alert: Alert;
  train: string;
  flashKey: number;
  // The rest of the announcement is still being heard; details may follow.
  listening: boolean;
  onDismiss: () => void;
};

function Fact({ en, hi, value }: { en: string; hi: string; value: string }) {
  return (
    <div className="fact">
      <dt>
        {en} <span lang="hi">/ {hi}</span>
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

export function AlertScreen({ alert, train, flashKey, listening, onDismiss }: Props) {
  const time = new Date(alert.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const event = alert.kind === "event" ? alert.event : null;
  const tone = event ? event.type : "matched";
  const tokens = event ? templateGloss(event) : ["TRAIN", ...digitTokens(train)];
  const words = event ? describeEvent(event) : ANNOUNCED;

  return (
    <section className="alert-screen" data-tone={tone} role="alert" aria-live="assertive" data-testid="alert">
      {/* Restarting the key replays the flash for each new signal. */}
      <div className="flash" key={flashKey} aria-hidden="true" />
      <div className="alert-content">
        <header className="alert-head">
          <p className="alert-train">
            <EventIcon type={tone} />
            Announcement for train {train}
          </p>
          <p className="alert-event">{words.en}</p>
          <p className="alert-event-hi" lang="hi">
            {words.hi}
          </p>
        </header>

        {/* Unclear or not yet read: only the train number is signed. */}
        <IslPlayer key={alert.at} tokens={tokens} />

        <div className="alert-meta">
          <dl className="facts">
            <Fact en="Train" hi="ट्रेन" value={train} />
            {event?.platform !== undefined && <Fact en="Platform" hi="प्लेटफॉर्म" value={String(event.platform)} />}
            {event?.time && <Fact en="Time" hi="समय" value={event.time} />}
            {event?.delayMinutes ? (
              <Fact en="Delay" hi="देरी" value={`${duration(event.delayMinutes).en} / ${duration(event.delayMinutes).hi}`} />
            ) : null}
          </dl>
          {(listening || alert.kind === "matched") && (
            <p className="alert-detail">
              {LISTENING.en} <span lang="hi">{LISTENING.hi}</span>
            </p>
          )}
          {alert.kind === "unclear" && (
            <p className="alert-transcript">Heard: &ldquo;{alert.transcript}&rdquo;</p>
          )}
          <p className="alert-detail">Heard at {time}</p>
        </div>

        <button type="button" className="dismiss" onClick={onDismiss} autoFocus>
          Got it
        </button>
      </div>
    </section>
  );
}
