import { clipUrl } from "./manifest";
import { tokenLabel } from "./templates";

export type Step = { token: string; label: string; src?: string; slot: 0 | 1 };

// How long a sign without a clip is shown as a word card.
export const CARD_MS = 1200;

// Video steps alternate between two video elements, so the next clip loads
// while the current one plays and there is no gap between signs.
export function playlist(tokens: string[]): Step[] {
  let videos = 0;
  return tokens.map((token) => {
    const src = clipUrl(token);
    const slot = src ? ((videos++ % 2) as 0 | 1) : 0;
    return { token, label: tokenLabel(token), src, slot };
  });
}

// Plays the steps in order; returns a function that stops playback.
export function playSequence(
  steps: Step[],
  videos: [HTMLVideoElement, HTMLVideoElement],
  rate: number,
  onStep: (index: number) => void,
  onDone: () => void,
): () => void {
  let index = -1;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const load = (step: Step | undefined) => {
    if (!step?.src) return;
    const video = videos[step.slot];
    if (video.getAttribute("src") !== step.src) {
      video.src = step.src;
      video.load();
    }
  };
  const nextClip = (from: number) => steps.slice(from).find((s) => s.src);

  const advance = () => {
    if (stopped) return;
    index++;
    if (index >= steps.length) {
      onDone();
      return;
    }
    const step = steps[index];
    onStep(index);
    if (!step.src) {
      load(nextClip(index + 1));
      timer = setTimeout(advance, CARD_MS / rate);
      return;
    }
    const video = videos[step.slot];
    load(step);
    video.playbackRate = rate;
    video.currentTime = 0;
    video.onended = advance;
    // Muted inline video may still be refused (e.g. data saver): stop and
    // let the user press "Play signs again".
    video.play().catch(onDone);
    load(nextClip(index + 1));
  };

  advance();
  return () => {
    stopped = true;
    clearTimeout(timer);
    for (const video of videos) {
      video.onended = null;
      video.pause();
    }
  };
}
