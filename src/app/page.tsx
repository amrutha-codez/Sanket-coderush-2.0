"use client";

import { useEffect, useRef, useState } from "react";
import { vibrate, type Signal } from "@/lib/alert/vibrate";
import { keepScreenOn } from "@/lib/alert/wakelock";
import { connectDeepgram, type StreamStatus } from "@/lib/audio/deepgram";
import { audioLevel, micErrorMessage, startMic, type Mic } from "@/lib/audio/mic";
import { createDedupe } from "@/lib/pipeline/dedupe";
import { extractWithModel } from "@/lib/extract-client";
import { rulesCanRead } from "@/lib/pipeline/numbers";
import { createTracker, type Utterance } from "@/lib/pipeline/tracker";
import type { AnnouncementEvent } from "@/lib/pipeline/types";
import { AlertScreen, type Alert } from "./AlertScreen";
import { LevelBars } from "./LevelBars";

const STATUS_TEXT: Record<StreamStatus, string> = {
  connecting: "Connecting to the speech service...",
  open: "Listening for train {train}. Keep this screen open.",
  reconnecting: "Connection lost. Reconnecting...",
  closed: "Not listening.",
};

const QUIET_MS = 4000;

export default function Home() {
  const [train, setTrain] = useState("");
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState<StreamStatus>("closed");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState("");
  const [alert, setAlert] = useState<Alert | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const [collecting, setCollecting] = useState(false);
  const alertRef = useRef<Alert | null>(null);
  const stopAll = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => () => void stopAll.current?.(), []);

  // Keeps the app and the ISL clips on the device (not in development, where
  // a cached page would hide code changes).
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js");
    }
  }, []);

  function showAlert(next: Alert | null) {
    alertRef.current = next;
    setAlert(next);
  }

  function signal(s: Signal) {
    setFlashKey((k) => k + 1);
    vibrate(s);
  }

  async function start() {
    if (!/^\d{5}$/.test(train)) {
      setError("Enter your 5-digit train number.");
      return;
    }
    setError(null);
    setStarting(true);

    const tracker = createTracker(train);
    const shouldAlert = createDedupe();
    let stream: ReturnType<typeof connectDeepgram> | null = null;
    let mic: Mic;
    try {
      mic = await startMic((pcm) => {
        setLevel(audioLevel(pcm));
        stream?.send(pcm);
      });
    } catch (e) {
      setError(micErrorMessage(e));
      setStarting(false);
      return;
    }

    const showEvent = (event: AnnouncementEvent) => {
      if (shouldAlert(event, Date.now())) {
        showAlert({ kind: "event", event, at: Date.now() });
        signal(event.type);
      } else if (alertRef.current?.kind === "matched") {
        // A repeat (e.g. in another language) of an alert the user already saw.
        showAlert(null);
      }
    };

    // The announcement about this train may go on after a pause: wait for the
    // rest, and close it when nothing more is said for QUIET_MS.
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const handle = (result: Utterance | null) => {
      if (!result) return;
      const { transcript, match, extraction, done } = result;

      // Rules read the text and it is not about this train: nothing to do.
      if (!match && rulesCanRead(transcript)) return;
      setCollecting(!done);
      if (!done) quiet = setTimeout(() => handle(tracker.flush()), QUIET_MS);

      // Shown as soon as the rules are sure; details heard later update it.
      if (match && extraction.confident && extraction.event) {
        showEvent(extraction.event);
        return;
      }
      if (!done) return;

      // The rules could not settle the whole announcement (unclear wording, or
      // a script they cannot read, such as Telugu or Kannada): ask the model.
      void extractWithModel(transcript, train).then((event) => {
        if (event) {
          showEvent(event);
        } else if (match) {
          const wasMatched = alertRef.current?.kind === "matched";
          showAlert({ kind: "unclear", transcript, at: Date.now() });
          if (!wasMatched) signal("match");
        }
      });
    };

    stream = connectDeepgram({
      trainNumber: train,
      onStatus: setStatus,
      onTranscript: (text, isFinal) => {
        setHeard(text);
        // First signal as soon as the train is heard, before the details.
        if (tracker.update(text, isFinal) && !alertRef.current) {
          showAlert({ kind: "matched", at: Date.now() });
          signal("match");
        }
      },
      onUtteranceEnd: () => {
        clearTimeout(quiet);
        handle(tracker.end());
      },
    });

    const releaseWakeLock = await keepScreenOn();

    stopAll.current = async () => {
      clearTimeout(quiet);
      stream.close();
      await mic.stop();
      await releaseWakeLock();
    };
    setStarting(false);
  }

  async function stop() {
    await stopAll.current?.();
    stopAll.current = null;
    setLevel(0);
    setHeard("");
    setCollecting(false);
  }

  const listening = status !== "closed";

  if (alert) {
    return (
      <AlertScreen
        alert={alert}
        train={train}
        flashKey={flashKey}
        listening={collecting}
        onDismiss={() => showAlert(null)}
      />
    );
  }

  return (
    <main className="home">
      <header className="brand">
        <h1>SANKET</h1>
        <p>Railway announcements as Indian Sign Language alerts.</p>
      </header>

      <div className="board">
        <label htmlFor="train">Your train number</label>
        <input
          id="train"
          inputMode="numeric"
          autoComplete="off"
          maxLength={5}
          placeholder="12627"
          value={train}
          disabled={listening || starting}
          onChange={(e) => setTrain(e.target.value.replace(/\D/g, ""))}
        />
      </div>

      {!listening && (
        <button type="button" className="primary" onClick={start} disabled={starting}>
          {starting ? "Starting..." : "Start listening"}
        </button>
      )}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <div className={`band band-${status}`}>
        {listening && <LevelBars level={level} />}
        <p role="status">{STATUS_TEXT[status].replace("{train}", train)}</p>
      </div>

      {listening ? (
        <>
          <label htmlFor="level" className="visually-hidden">
            Microphone level
          </label>
          <meter id="level" className="visually-hidden" min={0} max={1} value={level} />
          <section className="heard">
            <h2>Last heard</h2>
            <p data-testid="heard">{heard || "Nothing yet. Announcements appear here as they are heard."}</p>
          </section>
          <button type="button" className="secondary" onClick={stop}>
            Stop listening
          </button>
        </>
      ) : (
        <p className="hint">
          Keep this screen open near the station speaker. When your train is announced, this screen shows the
          announcement in sign language and large text.
        </p>
      )}

      <footer className="credit">Sign videos from the ISL Dictionary, the IEQ Foundation and Anuprayaas.</footer>
    </main>
  );
}
