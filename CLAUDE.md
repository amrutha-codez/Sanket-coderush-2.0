# Project Summary

SANKET is a web app that turns spoken railway platform announcements into
Indian Sign Language (ISL) alerts for Deaf and hard-of-hearing travellers.

The passenger opens the app, enters their train number and taps "Start
listening". The device microphone captures announcements played nearby. When an
announcement mentions the passenger's train, the app alerts them with a
full-screen flash, large text, a vibration (Android only) and an ISL video.
AI (Bedrock) translates the announcement into ISL gloss, and the app assembles
the video from real, verified ISL dictionary sign clips.

There is no railway data API. The microphone is the only input. The demo plays
announcements from a separate device (phone or speaker).

## Goals

1. Detect the passenger's train number in live announcement audio (English,
   Hindi and mixed speech).
2. Identify what happened: arriving, departing, on platform, platform change,
   delayed, cancelled. Also extract the platform number and the delay in minutes.
3. Alert the passenger quickly and clearly on Android Chrome, iPhone Safari
   and desktop browsers (macOS).
4. Show the event in ISL. AI chooses and orders the signs (ISL gloss), but every
   sign shown is a real clip from the ISL dictionary. AI never invents a sign.

## Success Criteria

1. Detects the correct train in at least 18 of 20 test announcements, and
   gives no false alert on announcements for other trains.
2. Under 3 seconds from the end of the spoken train number to the alert, on a
   normal network.
3. Extracts the correct event type and platform in at least 18 of 20 test
   announcements.
4. Every announcement of the passenger's train vibrates and flashes when the
   train is heard. A repeated announcement (the same event within 2 minutes)
   shows its details again but does not repeat the event's vibration pattern.
5. Works end to end on Android Chrome, iPhone Safari and Mac (Safari and
   Chrome). Vibration on Android only; visual alert everywhere.
6. No API key or cloud credential is ever sent to the browser.
7. Every gloss token played exists in the clip manifest. An invalid AI gloss
   falls back to the template gloss and never plays a wrong or missing sign.

# Architecture

## Pipeline

```
mic -> AudioWorklet (16 kHz linear16 PCM) -> Deepgram live WebSocket
    -> transcript -> normalise numbers -> match train
    -> [match] vibrate + flash immediately
    -> extract event (rules; Bedrock only if rules are not confident)
    -> dedupe -> ISL gloss (Bedrock, limited to manifest vocabulary;
       template gloss as fallback) -> clip sequence -> alert screen
```

## ISL approach (Option A: AI-stitched dictionary signs)

1. The event (and the transcript) go to `/api/gloss`.
2. Bedrock returns an ordered list of gloss tokens in ISL word order
   (subject-object-verb, time first), using only tokens in `isl-manifest.json`.
3. The server checks that every token is in the manifest. If any token fails,
   the server returns the deterministic template gloss for that event type instead.
4. The browser plays each token's clip back to back. Numbers are signed digit by
   digit (train 12627 -> ONE TWO SIX TWO SEVEN); delays use the number clips
   (20 -> TWENTY).
5. Later (optional): AI frame interpolation to smooth the joins between clips.

Example: platform change, train 12627, platform 6
`TRAIN ONE TWO SIX TWO SEVEN PLATFORM CHANGE PLATFORM SIX`
(a Deaf ISL user must confirm the order for each template).

Templates (`src/lib/isl/templates.ts`): arriving `TRAIN <digits> PLATFORM <n> COME`,
departing `... PLATFORM <n> GO`, on platform / arrived `... PLATFORM <n> ARRIVE`, platform change
`... PLATFORM CHANGE PLATFORM <n>`, delayed `... [<h> HOUR] [<m> MINUTE] LATE`,
cancelled `... CANCEL`. A delay with a platform ends `... LATE PLATFORM <n> COME`. Platforms 1-4 are signed as one phrase clip
(`PLATFORM_ONE` ... `PLATFORM_FOUR`) instead of PLATFORM + the number. The player (`src/lib/isl/player.ts`) alternates two
video elements so the next clip is loaded while the current one plays, with a
0.2 s crossfade (none with reduced motion): every clip starts and ends at the
rest pose, so the signs play as one continuous video.

## ISL data source

ISL Dictionary videos (Google Drive, one sign per MP4, A-Z folders plus Numbers):
https://drive.google.com/drive/folders/1U-Pr4r1-cupgNOOq9NH_uTsQnPSVEKco

Owner: isldictionary2021@gmail.com. No licence is stated. The team reports
permission for this personal, experimental project (2026-12-12). Credit the
source in the app (done, under the player) and the slides.

Prior work to cite (not data): Punjabi University Patiala, "Demonstration of
Announcements at Airports and Railway Stations in ISL using Synthetic
Animations" (2020), https://www.youtube.com/watch?v=p0iZyXYEryc

### Clips (vocabulary)

The full list, with Drive file IDs and trim points, is `scripts/trims.json`.
Built clips are listed in `public/isl/isl-manifest.json`.

| Token | Source | Status |
|---|---|---|
| TRAIN, LATE, CANCEL, CHANGE, HOUR | T/Train, L/Late_(Sign_1), C/Cancel_Call_off, C/Change, H/Hour | built |
| COME | C/Come.mp4 | built; used for "arriving" instead of ARRIVE |
| GO | G/Go.mp4 | built; used for "departing" instead of LEAVE |
| ZERO-NINE, TEN-TWENTY, TWENTY_ONE, THIRTY, FIFTY, SIXTY, SEVENTY | Z/Zero, Numbers/* | built |
| PLATFORM | P/Platform.mp4 (10 s, several movements) | built from 5.2-7.0 s (forearm held flat over the other hand), crop shifted right; chosen by Claude, unverified |
| MINUTE | M/Minute_(Explanation).mp4 (11 s) | built from 5.6-7.1 s (index finger moving along the other wrist); chosen by Claude, unverified |
| STATION | S/Station.mp4 (15 s) | needs trim points from an ISL user; not used in templates |
| ARRIVE | `../isl_videos/Arrived-isl.mp4`: screen recording of an IEQ Foundation ISL lesson (signer Ravi Poonia) | built from 10.4-12.2 s (word sign after the "Arrival" title: fist lands on the open palm), cropped to the signer clear of slide, badge and logo; used for "arrived / on platform"; chosen by Claude, unverified |
| PLATFORM_ONE - PLATFORM_FOUR | `../isl_videos/platform-1-isl.mp4` ... `platfform4-isl.mp4`: Anuprayaas ISL videos (screen recordings), captioned "Platform 1" ... "Platform 4" by the source | built rest pose to rest pose, cropped to the signer clear of the app overlay, logo and caption; trim points chosen by Claude |
| LEAVE | S/Station_Leave.m4v (33 s explanation) | not used (the team's `leave-isl.mp4` is American Sign Language) |

`unverified` in `trims.json` (copied into the manifest) marks a segment
chosen by eye without ISL knowledge; an ISL user must confirm it. The app says
under the player that sign choice and order are not yet checked by a Deaf ISL
user. Signs without a clip are shown as a word card ("Sign video not available
yet"), never as another sign. Numbers without their own sign (22-29, 31-49,
...) are signed digit by digit. Still to find: NOW, WAIT; signers differ
between clips.

### Clip preparation (scripts/, Python via uv)

```
uv run scripts/prepare_clips.py download   # originals -> raw_clips/ (git-ignored)
uv run scripts/prepare_clips.py sheet      # contact sheets of the originals
uv run scripts/prepare_clips.py detect     # trim points from motion, for single-sign clips
uv run scripts/prepare_clips.py build      # public/isl/<TOKEN>.mp4 + isl-manifest.json, then check
uv run scripts/prepare_clips.py review     # contact sheets of the built clips, to check by eye
uv run scripts/prepare_clips.py check      # 480x480, H.264, no audio, < 1 MB, <= 3 s, manifest = files
```

- ffmpeg comes from the `imageio-ffmpeg` package (declared in the script), so
  no system ffmpeg is needed.
- `detect` finds when the signer leaves the opening rest pose and when they
  reach the closing one (3 frames in a row), pads 0.08 s, and cuts at 3 s (the
  tail is the hands going down). Clips with a `review` note in `trims.json`
  are skipped; an ISL user sets their `start`/`end` by hand. An optional
  `crop` (0 left, 0.5 centre, 1 right) moves the square crop for signers who
  stand off centre.
- After a rebuild, bump `VERSION` in `public/sw.js` so phones fetch the new clips.
- `build` crops the centre square, covers the English caption where it
  reaches into the crop (found as the pixels that differ from the background
  in both the first and last frame), scales to 480x480, H.264 CRF 26, no
  audio, `+faststart`.

## Stack

| Part | Choice |
|---|---|
| Framework | Next.js (App Router), TypeScript, strict mode |
| Package manager | pnpm |
| Hosting | Vercel (HTTPS is required for mic access): https://sanket-sigma.vercel.app, project `sanket`, uploaded with the Vercel CLI (not linked to GitHub: the repo owner must install the Vercel app first) |
| Speech-to-text | Deepgram Nova-3 live streaming, `language=hi` (Hindi; keeps English words in Latin script), numerals on, keyterms = user's train number and name. Chosen by measurement on the team's recordings: 9/17 English/Hindi recordings right with `hi`, 5 with `multi`, 5 with `en-IN`; `multi` returned no text at all for some Hindi recordings |
| Extraction fallback | Amazon Bedrock, `qwen.qwen3-coder-30b-a3b-instruct` (chosen by comparison; Claude not available on the account), OpenAI-compatible `bedrock-mantle` endpoint via `fetch`, Amazon Bedrock API key; server only |
| ISL gloss | Template gloss only for now; AI gloss (Bedrock, manifest vocabulary) not built |
| ISL clips | ISL Dictionary (Google Drive, see "ISL data source"), trimmed with ffmpeg |
| Validation | zod |
| Tests | Vitest (unit + route handlers), Playwright (e2e, fake mic audio) |
| ISL clip storage | MP4 files in `public/isl/`, described by `isl-manifest.json` |
| Offline | PWA service worker caches app shell and clips (Phase 8) |

## Directory layout

```
src/
  app/
    page.tsx                    setup + listening + alert screens
    api/deepgram-token/route.ts short-lived Deepgram token
    api/extract/route.ts        Bedrock extraction fallback
    api/gloss/route.ts          Bedrock ISL gloss + manifest check + template fallback
  lib/
    pipeline/                   pure logic, no browser or network calls
      types.ts                  AnnouncementEvent and friends
      numbers.ts                spoken numbers -> digits (EN + HI)
      match.ts                  train matching
      extract.ts                rule-based event extraction
      dedupe.ts                 repeat suppression
    audio/
      mic.ts                    getUserMedia + AudioWorklet wiring
      deepgram.ts               live WebSocket client
    alert/
      vibrate.ts                vibration patterns (wherever the Vibration API exists)
      wakelock.ts
    isl/
      templates.ts              event -> template gloss (fallback)
      validate.ts               gloss tokens must exist in the manifest
      manifest.ts               token -> clip URL (from isl-manifest.json)
      player.ts                 plays the clip sequence (two alternating videos)
public/
  pcm-worklet.js
  sw.js                         service worker: caches app + clips (Phase 8)
  icon-192.png, icon-512.png    PWA icons (placeholder "S" on yellow)
  isl/                          <TOKEN>.mp4 + isl-manifest.json
scripts/
  prepare_clips.py              trim/encode clips, build manifest (uv run)
  trims.json
raw_clips/                      downloaded originals (git-ignored)
tests/
  unit/  api/  e2e/
  fixtures/transcripts.json  fixtures/audio/*.wav
```

## Core types

```ts
type EventType =
  | "arriving" | "departing" | "on_platform"
  | "platform_change" | "delayed" | "cancelled";

type AnnouncementEvent = {
  trainNumber: string;      // 5 digits
  type: EventType;
  platform?: number;
  delayMinutes?: number;
  time?: string;            // the time said ("at 18 hours", "8 बजे"), "H:MM"
  source: "rules" | "llm";
  transcript: string;
};
```

## Key decisions

- Web app first. A native Android app is out of scope for now.
- PCM over AudioWorklet, not MediaRecorder: Safari's MediaRecorder produces
  MP4/AAC while Chrome produces WebM/Opus. PCM behaves the same everywhere.
- The worklet boosts quiet input towards a peak of 0.5 (at most 20x, never
  turns loud audio down): with echo cancellation off, Android phones give a
  raw, very quiet mic input that Deepgram could not transcribe. `?debug=1`
  shows the mic rate, raw peak, boost, audio sent, Deepgram messages, words
  heard and whether the last vibration was accepted.
- Train matching tolerates one misheard digit, but never in the last digit:
  up and down trains differ only there (12627 / 12628). The train name is used
  only when no train number was heard.
- Match on interim transcripts (fast first signal); extract only after
  Deepgram's `UtteranceEnd` (1 s of silence). `speech_final` fires at every short
  pause and would split one announcement into several pieces.
- Once the train is heard, listen to the whole announcement before deciding
  the event: the tracker joins the following utterances until 3 s without
  speech (`END_PAUSE_MS` in page.tsx: Deepgram's UtteranceEnd after 1 s, then
  2 s more; any new speech restarts the wait), another train is announced,
  or 60 s pass (`ANNOUNCEMENT_MS`). Only then is the full text read (rules;
  the model only if the rules cannot settle it), so "has arrived" is not
  taken for "arriving" and a platform said late is not lost. Until then the
  alert says "Your train was announced / Listening to the full
  announcement..." and signs the train number.
- The alert states the event as a full sentence in English and in Hindi
  (`describeEvent` returns both), with a facts row (train, platform, delay).
  Hindi uses Noto Sans Devanagari (Atkinson has no Devanagari). Text in scripts the
  rules cannot read is sent with the other unreadable utterances of the last 20 s.
- Every alert signs something: TRAIN + the train digits as soon as the train
  is heard, the full template gloss once the event is known.
- Alert flash: the whole background flashes behind the text (to black on the
  dark event colours, to white on yellow and amber, so the text stays
  readable) with a frame round the edge; at most 2 flashes per second (WCAG
  2.3.1 allows 3); a steady frame with `prefers-reduced-motion`. Signal twice:
  on the train match, then with the event's own vibration pattern.
- Every time the train is heard (once per announcement) the app flashes and
  vibrates with the match pattern [600,150,600,150,600] and shows "Your train
  was announced", even if an earlier alert is still on screen (it used to stay
  silent then). A repeat (the same event within 2 minutes) does not play the
  event pattern again, but its details are shown again.
- Clock times ("expected at 8 hours", "at 18 hours 30 minutes", "8 बजे",
  "3 बजकर 20 मिनट") are read as `time` and removed before the delay is read;
  the delay is the first duration said (Hindi and English repeat it, so they
  are not added). A late train's alert says where and when it will arrive
  ("running 30 minutes late and will arrive on platform 7 at 8:00") and signs
  `... LATE PLATFORM <n> COME`; a departure with a time says it. Facts row:
  train, platform, time, delay.
- Spoken digits are joined into one number, so a number said right after the
  train number ("12627 छह नंबर प्लेटफार्म") is split off the train number
  before the platform is read.
- Vibration is called wherever `navigator.vibrate` exists, without checking
  the user agent: Chrome's "Desktop site" mode on Android drops "Android".
  The start screen has a "Test vibration and flash" button.
- The model is never told the passenger's train: it lists the train numbers it
  hears and the code compares them. Told the train and asked yes/no, it said
  yes to wrong trains. `temperature: 0`. In English/Hindi text the model's
  train and platform must appear in the transcript. The model is asked only
  when the rules matched but cannot settle the event, or when the text is in
  a script the rules cannot read (Telugu, Kannada, ...).
- Rules before LLM: announcements follow fixed templates. Bedrock handles only
  transcripts the rules cannot parse. LLM output is validated with zod and
  checked against the transcript (the train number and platform must appear in it).
- Vibrate on match, before extraction finishes. Speed matters more than detail
  for the first signal.
- ISL: Option A. Bedrock writes the gloss; the app stitches real dictionary
  clips. No generative video model makes signs (they produce meaningless
  signing). This replaces the earlier "human-recorded clips only, nothing
  generated" rule; update the Workflow slide to match.
- The template gloss is always available, so the alert never depends on
  Bedrock being reachable.
- ISL videos are `muted playsinline`. All permissions (mic, wake lock, video
  unlock) are taken on the single "Start listening" tap.
- No VAD in v1. Stream continuously while listening. Add Silero VAD later only
  if Deepgram usage becomes a problem.
- No database, no accounts, no push service. State lives in the page.
- Offline: a hand-written service worker (`public/sw.js`), no PWA library. On
  install it caches `/`, the `/_next/static` files named in that HTML, the
  worklet and every clip in `isl-manifest.json`. Clips and static files:
  cache first (byte ranges answered with 206, which Safari needs for video).
  Pages: network first, cache when offline. `/api/*` and Deepgram: never
  cached. Registered in production builds only. Bump `VERSION` in `sw.js`
  when the clips are rebuilt.

## Environment variables (server only)

```
DEEPGRAM_API_KEY=
AWS_REGION=ap-south-1
AWS_BEARER_TOKEN_BEDROCK=        # Amazon Bedrock API key; no IAM user or role
BEDROCK_MODEL_ID=qwen.qwen3-coder-30b-a3b-instruct
```

Never prefix these with `NEXT_PUBLIC_`.

# Code standards and guidelines

1. Simpler is better - do not overcomplicate
2. Comments only when necessary
3. Be concise, short README, no emojis
4. IMPORTANT: Avoid overly defensive programming; avoid isinstance/typeof
   checks; only manage exceptions when necessary (network, mic permission,
   JSON from the LLM)
5. Use uv for any Python helper script; ALWAYS `uv run xxx`, NEVER `python3 xxx`.
   For JS ALWAYS `pnpm xxx`, never npm or yarn.
6. Keep `src/lib/pipeline/` pure: no DOM, no fetch. That keeps it unit-testable.
7. TypeScript strict; no `any`.

# How Claude works on this project

1. Work on one task from the roadmap in TUTORIAL.md at a time.
2. After each task, write and run its tests from TEST.md. Fix failures before
   moving on. Never mark a test passed without running it.
3. After a task passes, update TEST.md (status), TUTORIAL.md (what, how, why,
   commands, issues), and this file if an architectural decision changed.
4. Re-run the full unit suite before starting the next task, to catch regressions.
5. Do not guess credentials, model IDs, regions or API behaviour. Check the
   official docs or ask.
6. Do not write a feature into TUTORIAL.md until it is implemented and tested.

# Commands

```
pnpm dev            # local dev server (localhost counts as secure for mic)
pnpm test           # Vitest unit + API tests
pnpm test:live      # live Deepgram/Bedrock checks (uses .env.local)
pnpm test:e2e       # Playwright, on a production build (port 3100)
pnpm lint
pnpm build
pnpm dlx vercel@latest deploy --prod --yes --scope vsmodapk-5078s-projects   # redeploy
```
