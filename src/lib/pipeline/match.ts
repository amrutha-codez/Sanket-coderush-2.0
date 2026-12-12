import { normalise, trainNumbers } from "./numbers";
import type { TrainMatch } from "./types";

function digitDistance(a: string, b: string): number {
  if (a.length !== b.length) return Infinity;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff;
}

// One misheard digit is tolerated, but the last digit must agree: up and down
// trains differ only in the last digit (12627 / 12628).
export function isSameTrain(heard: string, train: string): boolean {
  return heard === train || (digitDistance(heard, train) === 1 && heard.at(-1) === train.at(-1));
}

export function matchTrain(
  transcript: string,
  trainNumber: string,
  trainName?: string,
): TrainMatch | null {
  const heard = trainNumbers(transcript);
  if (heard.includes(trainNumber)) return { by: "number", heard: trainNumber };

  const near = heard.find((h) => isSameTrain(h, trainNumber));
  if (near) return { by: "fuzzy", heard: near };

  // Trust a heard number over the name: another train may share part of the name.
  if (heard.length === 0 && trainName) {
    const text = ` ${normalise(transcript)} `;
    if (text.includes(` ${normalise(trainName)} `)) return { by: "name", heard: trainName };
  }
  return null;
}
