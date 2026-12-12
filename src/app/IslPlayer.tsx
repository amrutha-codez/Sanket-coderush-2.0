"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { playlist, playSequence } from "@/lib/isl/player";

export function IslPlayer({ tokens }: { tokens: string[] }) {
  // Keyed on the text: the page re-renders often (mic level) with a new array.
  const gloss = tokens.join(" ");
  const steps = useMemo(() => playlist(gloss.split(" ")), [gloss]);
  const first = useRef<HTMLVideoElement>(null);
  const second = useRef<HTMLVideoElement>(null);
  const [current, setCurrent] = useState(0);
  const [done, setDone] = useState(false);
  const [slow, setSlow] = useState(false);
  const [run, setRun] = useState(0);

  useEffect(
    () =>
      playSequence(steps, [first.current!, second.current!], slow ? 0.75 : 1, setCurrent, () =>
        setDone(true),
      ),
    [steps, slow, run],
  );

  function restart(nextSlow: boolean) {
    setSlow(nextSlow);
    setDone(false);
    setRun((r) => r + 1);
  }

  const step = steps[current];

  return (
    <figure className="isl" aria-label="Indian Sign Language">
      <div className="isl-stage">
        <video ref={first} muted playsInline preload="auto" className={step.src && step.slot === 0 ? "on" : ""} />
        <video ref={second} muted playsInline preload="auto" className={step.src && step.slot === 1 ? "on" : ""} />
        {!step.src && (
          <div className="isl-card">
            <span>{step.label}</span>
            <small>Sign video not available yet</small>
          </div>
        )}
      </div>
      <figcaption>
        <p className="isl-gloss" data-testid="gloss">
          {steps.map((s, i) => (
            <span key={i} className={i === current && !done ? "now" : ""}>
              {s.label}
            </span>
          ))}
        </p>
        <div className="isl-controls">
          <button type="button" onClick={() => restart(slow)}>
            Play signs again
          </button>
          <button type="button" aria-pressed={slow} onClick={() => restart(!slow)}>
            {slow ? "Normal speed" : "Slower"}
          </button>
        </div>
        <p className="isl-credit">
          Sign videos: ISL Dictionary, IEQ Foundation, Anuprayaas. Sign choice and order not yet checked by a Deaf ISL user.
        </p>
      </figcaption>
    </figure>
  );
}
