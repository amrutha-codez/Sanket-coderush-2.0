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

// An announcement has ended after this much silence. Deepgram reports an
// UtteranceEnd after 1 s of it (utterance_end_ms), so the rest is waited here.
const END_PAUSE_MS = 3000;
const UTTERANCE_END_MS = 1000;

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
  // ?debug=1: what the mic and Deepgram are doing, to diagnose a phone.
  const [debug, setDebug] = useState(false);
  const [diag, setDiag] = useState({ rate: 0, gain: 1, peak: 0, seconds: 0, messages: {} as Record<string, number>, words: 0, vibrated: "-" });
  const [testResult, setTestResult] = useState<string | null>(null);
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
    const ok = vibrate(s);
    setDiag((d) => ({ ...d, vibrated: `${s}: ${ok ? "accepted" : "refused"}` }));
  }

  function testSignal() {
    setFlashKey((k) => k + 1);
    const sent = vibrate("match");
    // Android in-app browsers (a link opened from WhatsApp, Gmail, ...) mark themselves "wv".
    const inApp = /; wv\)/.test(navigator.userAgent);
    setTestResult(
      inApp
        ? "This page is open inside another app, which usually blocks vibration. Open it in Chrome: tap the menu, then Open in Chrome."
        : sent
          ? "Vibration sent. If the phone did not vibrate: turn off silent mode and Do Not Disturb, turn on vibration for touch interactions (Settings, Sound and vibration), turn off battery saver, then try again."
          : "This browser cannot vibrate (iPhone, or a computer). Alerts still flash and show on screen.",
    );
  }

  async function start() {
    if (!/^\d{5}$/.test(train)) {
      setError("Enter your 5-digit train number.");
      return;
    }
    setError(null);
    setStarting(true);
    const debugOn = new URLSearchParams(location.search).has("debug");
    setDebug(debugOn);

    const tracker = createTracker(train);
    const shouldAlert = createDedupe();
    let stream: ReturnType<typeof connectDeepgram> | null = null;
    let mic: Mic;
    try {
      mic = await startMic((pcm, info) => {
        setLevel(audioLevel(pcm));
        stream?.send(pcm);
        if (debugOn) setDiag((d) => ({ ...d, gain: info.gain, peak: info.peak, seconds: d.seconds + pcm.length / 16000 }));
      });
      if (debugOn) setDiag((d) => ({ ...d, rate: mic.sampleRate }));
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
        // The same event as an alert of the last 2 minutes (a repeated
        // announcement): the train-heard alert is up, so show the details again,
        // without signalling a second time.
        showAlert({ kind: "event", event, at: Date.now() });
      }
    };

    // The announcement about this train goes on after pauses (between the train
    // name and the platform, between languages): it is read only once it has
    // ended, after END_PAUSE_MS of silence, so the event and platform come from
    // all of it. The train match itself signals at once.
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const handle = (result: Utterance | null) => {
      if (!result) return;
      const { transcript, match, extraction, done } = result;

      // Rules read the text and it is not about this train: nothing to do.
      if (!match && rulesCanRead(transcript)) return;
      setCollecting(!done);
      if (!done) {
        quiet = setTimeout(() => handle(tracker.flush()), END_PAUSE_MS - UTTERANCE_END_MS);
        return;
      }

      if (match && extraction.confident && extraction.event) {
        showEvent(extraction.event);
        return;
      }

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
      onMessage: (type) => debugOn && setDiag((d) => ({ ...d, messages: { ...d.messages, [type]: (d.messages[type] ?? 0) + 1 } })),
      onTranscript: (text, isFinal) => {
        // Speech again: the announcement has not ended.
        clearTimeout(quiet);
        setHeard(text);
        if (debugOn && isFinal) setDiag((d) => ({ ...d, words: d.words + text.split(" ").length }));
        // First signal as soon as the train is heard, before the details: on every
        // announcement of the train, even with an earlier alert still on screen.
        if (tracker.update(text, isFinal)) {
          // A new announcement: back to "Your train was announced" until it has
          // been read, so its details (even a repeat) replace the old ones.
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
        <>
          <p className="hint">
            Keep this screen open near the station speaker. When your train is announced, this screen shows the
            announcement in sign language and large text.
          </p>
          <button type="button" className="secondary" onClick={testSignal}>
            Test vibration and flash
          </button>
          {testResult && (
            <>
              <div className="flash test-flash" key={flashKey} aria-hidden="true" />
              <p className="hint" role="note">
                {testResult}
              </p>
            </>
          )}
        </>
      )}

      {debug && (
        <pre className="diag">
          {[
            `mic sample rate: ${diag.rate} Hz`,
            `raw peak: ${diag.peak.toFixed(4)}  boost: x${diag.gain.toFixed(1)}`,
            `audio sent: ${diag.seconds.toFixed(1)} s`,
            `deepgram messages: ${JSON.stringify(diag.messages)}`,
            `final words heard: ${diag.words}`,
            `last vibration: ${diag.vibrated}`,
          ].join("\n")}
        </pre>
      )}

      <footer className="credit">Sign videos from the ISL Dictionary, the IEQ Foundation and Anuprayaas.</footer>
    </main>
  );
}
