import { extractEvent } from "./extract";
import { isSameTrain, matchTrain } from "./match";
import { rulesCanRead, trainNumbers } from "./numbers";
import type { Extraction, TrainMatch } from "./types";

export type Utterance = {
  transcript: string;
  match: TrainMatch | null;
  // The rules' reading; only attempted when the train matched.
  extraction: Extraction;
  // False while the announcement about this train may still be going on:
  // the next utterances are joined on, or flush() closes it.
  done: boolean;
};

const NONE: Extraction = { confident: false, event: null };

// How long after the train is heard the rest of its announcement is collected.
export const ANNOUNCEMENT_MS = 60_000;

// Follows announcements as Deepgram streams them. Deepgram ends an utterance
// at every 1 s pause, and announcements pause after the train number and
// between languages, so once the train is heard the following utterances are
// joined until another train is announced, ANNOUNCEMENT_MS has passed, or
// flush() is called after a quiet spell. Each utterance returns the reading of
// everything heard so far, so details said later (the platform, the delay,
// the same announcement in another language) are added.
export function createTracker(trainNumber: string, trainName?: string) {
  let finals = "";
  let matched: TrainMatch | null = null;
  let open: { transcript: string; match: TrainMatch; since: number } | null = null;
  // Recent utterances the rules cannot read (Telugu, Kannada, ...): the model
  // gets them together, as one alone rarely holds both train and event.
  let unread: { text: string; at: number }[] = [];

  const otherTrain = (text: string) => {
    const heard = trainNumbers(text);
    return heard.length > 0 && heard.every((h) => !isSameTrain(h, trainNumber));
  };

  const close = (): Utterance | null => {
    if (!open) return null;
    const { transcript, match } = open;
    open = null;
    return { transcript, match, extraction: extractEvent(transcript, trainNumber), done: true };
  };

  return {
    // Returns the match the first time the train is mentioned, using interim
    // text too so the first signal is as fast as possible.
    update(text: string, isFinal: boolean): TrainMatch | null {
      const current = `${finals} ${text}`.trim();
      if (isFinal) finals = current;
      if (matched || open) return null;
      matched = matchTrain(current, trainNumber, trainName);
      return matched;
    },

    // The utterance ended: what was heard, and the rules' reading if it was
    // about this train. Null when nothing was said.
    end(now = Date.now()): Utterance | null {
      const heard = finals;
      const heardMatch = matched;
      finals = "";
      matched = null;
      if (!heard) return null;

      // Another train's announcement ends the one being collected.
      if (open && otherTrain(heard)) return close();

      let transcript = heard;
      let match = heardMatch;
      let since = now;
      if (open) {
        ({ match, since } = open);
        transcript = `${open.transcript} ${heard}`;
        open = null;
      }

      if (!match) {
        if (rulesCanRead(heard)) return { transcript, match, extraction: NONE, done: true };
        unread = [...unread.filter((u) => now - u.at < ANNOUNCEMENT_MS), { text: heard, at: now }];
        return { transcript: unread.map((u) => u.text).join(" "), match, extraction: NONE, done: true };
      }
      unread = [];

      const extraction = extractEvent(transcript, trainNumber);
      const done = now - since >= ANNOUNCEMENT_MS;
      if (!done) open = { transcript, match, since };
      return { transcript, match, extraction, done };
    },

    // Closes an announcement still being collected, when no more speech came.
    flush: close,
  };
}
