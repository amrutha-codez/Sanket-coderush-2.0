# SANKET Development Log

A step-by-step record of what has actually been built and tested, how it was
done, and why. Only verified work is recorded here.

## Current stage

**Stage: v1.0, locked 2026-12-12. All phases built and tested; deployed at https://sanket-sigma.vercel.app; the team reports it working on an Android phone.**

Built: live listening (Deepgram, Hindi), train match, whole-announcement reading (rules, Bedrock fallback), English + Hindi alert, ISL clip sequence (40 clips), Android vibration, flash, offline PWA. Not built (by decision): the AI gloss route (T7.10-T7.14); the template gloss is used. Waiting on people: T7.5 eye check of the clips, T7.17 Deaf ISL user check of the templates, T7.16 iPhone check, the Hindi translations checked by a Hindi speaker, a long-term Bedrock key, and the GitHub link for automatic deploys (repo owner installs the Vercel app).

## Starting point

The project zip contains only the 11 presentation slides (`.webp`). There is no
existing code, configuration or dependency to reuse. Everything starts from scratch.

## Decisions made so far (and why)

| Decision | Why |
|---|---|
| The mic is the only input; no railway API | No official public API exists for live announcements. Listening to the station is realistic and needs no railway partnership. |
| Web app, not native Android (for now) | Faster to build and demo on all devices. Accepted trade-off: the tab must stay open on screen. |
| Next.js + Vercel | One codebase for the UI and the two server routes; free HTTPS, which mic access requires. |
| Deepgram Nova-3 live streaming | Already available to the team; handles Hindi/English code-switching; numerals and keyterm options help with train numbers. |
| Rules first, Bedrock as fallback | Announcements are templated, so rules are fast, free and predictable. The LLM covers unusual phrasing only. |
| AudioWorklet PCM | Identical audio format in Chrome and Safari. |
| ISL Option A: AI gloss + stitched dictionary clips | AI (Bedrock) handles translation and word order; every sign shown is a real dictionary clip. Generative video models produce meaningless signing, so they are not used. UK rail systems (e.g. Signapse) work the same way, blending pre-recorded signs. |
| ISL clips from the ISL Dictionary on Google Drive | It already covers train, platform, station, arrive, late, cancel, change, hour, minute and the numbers. Link and file list are in CLAUDE.md, "ISL data source". Permission still needed. |
| Vibration only on Android | No vibration API exists on iOS Safari or desktop; the visual flash covers those devices. |

## Roadmap

| Phase | Task | Depends on |
|---|---|---|
| 0 | Project setup: Next.js, pnpm, Vitest, Playwright, lint, Vercel preview | - |
| 1 | Pipeline logic: numbers, match, extract, dedupe (pure TS) + transcript fixtures | 0 |
| 2 | `/api/extract` Bedrock fallback with zod validation | 1 |
| 3 | `/api/deepgram-token` short-lived token route | 0 |
| 4 | Mic capture: AudioWorklet PCM, permissions, wake lock | 0 |
| 5 | Live Deepgram client wired into the pipeline; audio fixtures; e2e | 1, 3, 4 |
| 6 | Alert UI: flash, large text, Android vibration patterns, responsive layout | 5 |
| 7 | ISL: clip preparation script, template gloss, `/api/gloss` (Bedrock), sequential player | 2, 6 |
| 8 | PWA: cache clips offline, installable | 7 |
| 9 | Real-device testing and the demo run; measure accuracy and latency | all |

Two things run in parallel from Phase 1 onward, because they take the longest:
- Email the ISL Dictionary owner (isldictionary2021@gmail.com) for permission.
- Download the listed clips, watch each one, and note its trim points.

Data source: ISL Dictionary, https://drive.google.com/drive/folders/1U-Pr4r1-cupgNOOq9NH_uTsQnPSVEKco
(full clip list in CLAUDE.md).

## Open questions (must be answered before the related phase)

1. Which AWS region, and which Bedrock model IDs are enabled on your account? (Phase 2)
2. Does your Deepgram key have permission to create temporary tokens? (Phase 3: the first key got 403 from `/v1/auth/grant`; it was replaced with a Member-role key, which works.)
3. Has the ISL Dictionary owner given permission? (Yes, per the team, for this
   personal, experimental project.) Who on the team sets the PLATFORM and MINUTE
   trim points and checks the clips? Is a Deaf ISL user available to check the
   template sentences? (Phase 7)
4. Which trains and stations should the test fixtures use? (Phase 1: placeholder trains used for now, 12627 Karnataka Express, 12951 Mumbai Rajdhani, 12002 Shatabdi Express, 22691 Rajdhani Express, 12809 Mumbai Mail)

## Log

Each completed task adds an entry in this format:

```
### Phase N.x - <task>  (date)
What: ...
How: key files, commands, dependencies
Why: decisions taken
Tests: IDs from TEST.md, all passing
Issues: problem -> fix
```

### Phase 0 - Project setup  (2026-12-11)
What: Next.js app (App Router, TypeScript strict, `src/` dir, ESLint), Vitest and
Playwright configured, placeholder home page, README, `.env.example`.
How:
- `pnpm dlx create-next-app@latest sanket --ts --eslint --app --src-dir --no-tailwind --import-alias "@/*" --use-pnpm --yes`
  (scaffolded in a temp folder, then copied in, because the folder already held the .md files).
- `pnpm add -D vitest @playwright/test`; `vitest.config.ts` (tests in `tests/unit`, `tests/api`,
  `@` alias to `src`), `playwright.config.ts` (tests in `tests/e2e`, starts `pnpm dev`).
- Versions: Next.js 16.5.1, React 19.3.1, Vitest 5.1.2, Playwright 1.66.0, pnpm 10.34.10.
Why: Google fonts removed from the layout so the build does not need network access.
Tailwind left out (not in the stack).
Tests: T0.1, T0.2, T0.3, T0.5 passing (T0.4 Vercel deferred, checked on localhost); e2e smoke test (`tests/e2e/home.spec.ts`) passing.
Issues:
- pnpm was not installed and `corepack enable` needs admin rights -> a user-level shim in
  `~/bin` (`pnpm` and `pnpm.cmd`) runs `corepack pnpm@10.34.10`. pnpm 11+ ships only a
  native binary, which Windows blocked, so pnpm 10 is used.
- Playwright's own Chromium would not launch (`spawn UNKNOWN`) -> `channel: "chrome"` uses
  the installed Google Chrome.

### Phase 1 - Pipeline logic  (2026-12-11)
What: pure TypeScript pipeline in `src/lib/pipeline/`: spoken numbers to digits,
train matching, rule-based event extraction, repeat suppression. 36 transcript
fixtures (English, Hindi Devanagari, Hinglish, 5 negatives).
How:
- `numbers.ts`: `normalise()` lowercases, strips punctuation and the Devanagari nukta,
  converts Devanagari digits and number words (English, romanised Hindi, Devanagari) and
  joins adjacent numbers ("twelve six twenty seven" -> 12627). `trainNumbers()` returns
  the 5-digit numbers.
- `match.ts`: exact match, else one wrong digit as long as the last digit agrees, else the
  train name, but only when no train number was heard.
- `extract.ts`: canonicalises platform and number words (प्लेटफार्म, PF, संख्या, sankhya),
  looks only at the part of the transcript from this train's number to the next train
  number, picks the event by cue phrases in priority order
  (cancelled > platform_change > delayed > departing > on_platform > arriving), then the
  platform (for a change: not the one after "instead of" or before "के स्थान पर"/"से")
  and the delay (hours + minutes, half an hour, डेढ़ घंटा).
  Returns `{ confident, event }`; not confident when no cue matches, or a platform change
  has no platform.
- `dedupe.ts`: `createDedupe()` keyed on train, type, platform and delay; 2-minute window;
  a suppressed repeat does not extend the window.
- Tests: `tests/unit/{numbers,match,extract,dedupe}.test.ts`, `pnpm test`.
Why: the last digit must agree in fuzzy matching because up and down trains differ only
in the last digit (12627 / 12628); without this a passenger would be alerted for the
train going the other way. Name match is only used when no number was heard, so a
different train with a similar name does not trigger an alert.
Tests: T1.1 to T1.18 passing; fixture accuracy 36/36, no false alerts.
Issues:
- `vitest.config.ts` gave a Vite ESM warning -> renamed to `vitest.config.mts`.
- Known limitation: a different train that differs from the passenger's train in one
  middle digit (12617 vs 12627) would still match. Acceptable for now; revisit with real
  audio in Phase 5.
- The fixtures are written by the team, not real recordings: 36/36 says the rules fit
  these phrasings, not that they fit real station audio. Phase 5 measures that.

### Phase 4 - Mic capture  (2026-12-11)
What: the setup screen (train number, Start/Stop listening, mic level meter, error
message) captures the mic as 16 kHz linear16 PCM in 50 ms chunks and keeps the screen
awake while listening. Nothing is sent anywhere yet (Deepgram comes in Phase 5).
How:
- `public/pcm-worklet.js`: AudioWorklet processor `pcm-encoder`. The conversion is the
  `PcmEncoder` class (averages the input samples behind each output sample, so it works
  for 48 kHz and 44.1 kHz and filters out content that would alias). The processor is
  only registered inside the worklet scope, so unit tests can import the class.
- `src/lib/audio/mic.ts`: `startMic(onChunk)` creates the AudioContext before any await
  (Safari needs the user gesture), asks for the mic, loads the worklet, returns `stop()`.
  `micErrorMessage()` turns NotAllowed/Security/NotFound/NotReadable errors into plain
  instructions. `audioLevel()` drives the meter.
- `src/lib/alert/wakelock.ts`: `keepScreenOn()` takes a screen wake lock, takes it again
  when the tab becomes visible (browsers drop it when hidden), returns a release function.
- `src/app/page.tsx`: client component for the setup screen; `globals.css`: large,
  high-contrast controls and visible focus outlines.
- Playwright runs Chrome with `--use-fake-device-for-media-stream` and
  `--use-fake-ui-for-media-stream` and grants the microphone permission.
Why:
- Echo cancellation and noise suppression are off: they are tuned for a voice close to the
  phone and may remove a distant loudspeaker. Auto gain stays on because the station
  speaker is far away. Check this on real phones in Phase 9.
- The worklet node is connected to the destination (it outputs silence) so that every
  browser keeps processing it.
- The page refuses to start outside a secure context with a clear message, because
  phones opening the dev server over plain http on the LAN get no microphone.
Tests: T4.1 (`tests/unit/pcm.test.ts`, 440 Hz sine at 48 kHz, max error under 1%),
T4.2 (`tests/unit/mic.test.ts` and `tests/e2e/mic.spec.ts`), T4.3
(`tests/unit/wakelock.test.ts`, stubbed API). E2E with Chrome's fake mic: audio reaches
the level meter and stop works. 29 unit + 4 e2e tests passing.
Issues: e2e `getByRole("alert")` also matched Next.js's hidden route announcer -> tests
target `p[role=alert]`.

### Phase 3 - Deepgram token route  (2026-12-11)
What: `GET /api/deepgram-token` returns `{ token, expiresIn }`, a 60-second Deepgram
token, so the API key never reaches the browser.
How: `src/app/api/deepgram-token/route.ts` calls `POST https://api.deepgram.com/v1/auth/grant`
with `Authorization: Token <DEEPGRAM_API_KEY>` and `{ "ttl_seconds": 60 }`. Any failure
returns 502 `{ "error": "Speech service unavailable." }` and logs only the status code.
`await connection()` stops Next.js from prerendering the route (with Cache Components
a GET handler that reads no request data would otherwise be built once, with one
token baked in); the build lists it as dynamic (ƒ).
Facts from the Deepgram docs (developers.deepgram.com, token-based authentication and
grant-token reference): default TTL 30 s, max 3600 s; the key needs Member role or
higher; the token is only checked when the WebSocket opens, the connection then stays
open. Not documented on those pages: how a browser passes the token to the WebSocket.
Confirmed live: `new WebSocket(url, ["bearer", token])` connects; a bad token is refused.
Checked live: the key opens a Nova-3 WebSocket with `language=multi`, `numerals=true`
and `keyterm` (server-side, `["token", key]` subprotocol).
Tests: T3.1 (`tests/api/deepgram-token.test.ts`, fetch mocked; also 403 and network
error -> 502 without leaking the key), T3.3 (`pnpm build`, then grep `.next/static` for
the key value: 0 files), T3.2 (`pnpm test:live`, about 70 s: the token opens a stream,
the open stream outlives the 60 s token, a new connection with the expired token is
refused). `vitest.live.config.mts` runs `tests/live/` and loads `.env.local` with
Node's `process.loadEnvFile`.
Issues: `/v1/auth/grant` returned 403 "Insufficient permissions" with the first key (role
below Member) -> replaced with a Member-role key. Known gap: anyone who can reach the site can
request tokens (Deepgram usage); acceptable for the demo, add rate limiting before a
public launch.

### Phase 5 - Live transcription  (2026-12-11)
What: Start listening now streams the mic to Deepgram, shows the live transcript, and
raises an alert for the passenger's train: first "Your train was announced" as soon as
the number is heard, then the event ("Arriving on platform 6") when the announcement
ends. Unclear announcements show the transcript itself (the LLM fallback is Phase 2).
How:
- `src/lib/audio/deepgram.ts`: `connectDeepgram()` fetches a token from
  `/api/deepgram-token`, opens `wss://api.deepgram.com/v1/listen` with
  `["bearer", token]` and `model=nova-3, language=multi, encoding=linear16,
  sample_rate=16000, numerals=true, interim_results=true, endpointing=100,
  utterance_end_ms=1000, keyterm=<train number>`. Audio is dropped until the socket is
  open. On an unexpected close it reconnects with a new token after 1, 2, 4... s (max
  10 s); the backoff resets once a connection opens. `close()` sends `CloseStream`.
- `src/lib/pipeline/tracker.ts` (pure): `update(text, isFinal)` matches the train on
  finals plus the current interim text and reports the first match of an utterance;
  `end()` runs `extractEvent` on the joined finals and resets.
- `src/lib/alert/describe.ts`: event -> short English text.
- `src/app/page.tsx`: wires mic -> Deepgram -> tracker -> dedupe -> alert; connection
  status shown as text; "Got it" dismisses the alert.
- Test audio: `tests/fixtures/audio/synthetic-en-12627-arriving.wav`, made with Windows
  text-to-speech (System.Speech, Zira voice, 16 kHz mono, 3 s of trailing silence).
  Playwright's fake mic plays it in a loop (`--use-file-for-fake-audio-capture`).
Why:
- Streaming that file to Deepgram showed `speech_final` after every short pause, so one
  announcement arrived as 4 final segments. Extraction waits for `UtteranceEnd` (1 s
  without words) so it sees the whole announcement; matching uses interim text so the
  first signal comes about 1 s after the number is spoken.
- "Karnataka" was transcribed as "carnetaka": the train name is not passed to the
  matcher yet; the number does the matching.
- A repeat of an already-shown event (dedupe) does not raise a new alert; if the user
  had dismissed it, the early "announced" notice is withdrawn.
Tests: T5.1-T5.3 (`tests/e2e/live.spec.ts`, live Deepgram, two runs, all passing),
T5.4 (`tests/unit/deepgram.test.ts`, fake WebSocket and timers: reconnect with a new
token, 1 s then 2 s backoff, reset after open, no reconnect after stop). Also
`tracker.test.ts`, `describe.test.ts`. 40 unit tests, 7 e2e tests passing.
T5.5 not run: needs 20 real recordings (5 with crowd noise). Only English TTS voices
are installed, so Hindi audio must come from real recordings.
Issues: none.

### Phase 6 - Alert UI  (2026-12-12)
What: when the passenger's train is announced the page switches to a full-screen alert:
black text on yellow, the event in very large type ("Platform changed to 6"), the train
number, the time it was heard, and a large "Got it" button that takes focus. The
background flashes and Android phones vibrate, first when the train number is heard and
again with the event's own pattern when the details are known. "Got it" returns to the
listening screen; listening never stops.
How:
- `src/lib/alert/vibrate.ts`: one pattern per signal (`match` and each event type, all
  distinct); `vibrate()` only calls `navigator.vibrate` when the user agent is Android.
- `src/app/AlertScreen.tsx`: the alert screen; `page.tsx` keeps the alert in a ref as well
  as state so the transcript callbacks see the current alert, and bumps `flashKey` to
  replay the flash for each new signal.
- `globals.css`: `.alert-screen` is fixed full-screen; text sizes use `clamp()` so they
  scale from a 360 px phone to a laptop; `.flash` is a white layer behind the text.
- E2E alert tests use `tests/e2e/fake-deepgram.ts`: it replaces only the Deepgram
  WebSocket (Next.js dev sockets still work) and the token route, records
  `navigator.vibrate` calls, and lets the test push transcripts and utterance ends.
Why:
- Flash rate is 2 per second for 3 s, under the WCAG 2.3.1 limit of 3 flashes per second
  (seizure safety); with `prefers-reduced-motion` there is no flashing, the yellow screen
  is the visual change.
- The flash layer sits behind the text so the text stays readable during the flash.
- Android only: iOS Safari has no Vibration API; desktop Chrome accepts the call and does
  nothing. Chrome on Android only vibrates after the user has tapped the page, which the
  "Start listening" tap provides.
Tests: T6.1 (flash animation running, headline at least 48 px, focus on "Got it"), T6.2
(`tests/unit/vibrate.test.ts` with Android, iPhone and Mac user agents; e2e on an Android
user agent records match then platform-change patterns; desktop records none), T6.3
(360x740 and 1440x900: no sideways scroll, "Got it" on screen; screenshots in
`test-results/screenshots/`, checked by eye), T6.4 (dismiss returns to listening; a repeat
within 2 minutes stays quiet, a new event alerts). 43 unit and 14 e2e tests passing.
Issues: lint treated the e2e helper `useFakeDeepgram` as a React hook -> renamed
`installFakeDeepgram`.

### Phase 7 - ISL clips, template gloss and player  (2026-12-12; AI gloss route waits for Phase 2)
What: when an event is extracted, the alert screen plays the ISL sign sequence for it
(e.g. TRAIN 1 2 6 2 7 CANCEL) from real ISL Dictionary clips, with the signs written
underneath and the current one highlighted, "Play signs again", "Slower" (0.75x) and a
source credit. A sign without a clip is shown as a word card, never as another sign.
How:
- Tools: `uv` installed with `python -m pip install uv` (user scripts folder; shims
  `~/bin/uv` and `uv.cmd`). ffmpeg comes from the `imageio-ffmpeg` package declared
  inline in the script, because no system ffmpeg is installed.
- Clips: `scripts/trims.json` lists 38 tokens with Drive file IDs (Numbers folder IDs
  found with the Google Drive connector). Download uses the public
  `drive.google.com/uc?export=download&id=` URL. `scripts/prepare_clips.py`:
  download, sheet, detect, build, review, check (see CLAUDE.md, "Clip preparation").
- Trimming: `detect` measures the difference from the rest pose at each end (48x48
  grayscale, 25 fps). Two earlier versions failed and were replaced: "difference from the
  first frame" ran to the clip end because signers do not return to the same pose;
  "movement between frames, biggest burst" cut number signs short because a held
  handshape does not move. Results checked on contact sheets.
- Caption: the English word in the top-left corner reached into the square crop in 23
  clips (letters like "n", "me", "ate" at the edge). It is covered with the background
  colour, found as pixels that differ from the background in both the first and last
  frame (hands are at rest then). GO, whose hand reaches into that area, needed no cover.
- App: `src/lib/isl/templates.ts` (template gloss, number tokens, labels),
  `src/lib/isl/manifest.ts`, `src/lib/isl/player.ts` (playlist with alternating video
  slots; `playSequence` preloads the next clip, plays a card for 1.2 s for tokens without
  a clip), `src/app/IslPlayer.tsx`. "Got it" is now sticky at the bottom of the alert.
Why:
- ARRIVE and LEAVE sources are 30+ s explanations, PLATFORM, MINUTE and STATION hold
  several signs. Choosing a segment without knowing ISL could show a wrong sign, so they
  are not built: COME and GO (single-sign clips, COME was already the planned
  alternative) are used for arriving and departing, and PLATFORM and MINUTE wait for an
  ISL user's trim points (two numbers in `trims.json`, then `build`).
- Platform change follows the CLAUDE.md example: `PLATFORM CHANGE PLATFORM <n>`.
- The player is keyed on the gloss text, not the array: the page re-renders 20 times a
  second (mic level) and would otherwise restart the video each time.
Tests: T7.1 (team), T7.3, T7.4 (`prepare_clips.py check`), T7.6-T7.8
(`tests/unit/templates.test.ts`), T7.15 (`tests/e2e/isl.spec.ts`, gaps 1-10 ms, limit
150 ms). Failing by design until clips exist: T7.2, T7.9 (PLATFORM, MINUTE). Pending:
T7.5 (14 of 33 checked by eye), T7.10-T7.14 (Phase 2), T7.16 (iPhone), T7.17 (Deaf ISL
user). 49 unit and 17 e2e tests passing, 3 full e2e runs clean.
Issues:
- Motion detection: two methods failed (above) before the rest-pose method.
- Flaky e2e: `getByRole("status")` sometimes also matched a Next.js dev overlay element
  -> scoped to `getByRole("main")`.

### Phase 7.1 - PLATFORM and MINUTE clips chosen by Claude  (2026-12-12)
What: at the team's request, Claude chose the PLATFORM and MINUTE segments itself
instead of waiting for an ISL user. Every template sign now has a clip.
How: 4 fps contact sheets cropped to the signer (`raw_clips/zoom/`), plus an uncropped
sheet with a 10% grid to see how far the arms reach.
- PLATFORM (10 s video): looks like several signs in a row: palms together (resembles
  TRAIN, 1.25-1.75 s), shoulder/chin/arm-sweep movements (2-5 s), then a forearm held
  flat over the other hand, shown twice (5.25-7.25 s and 7.5-9.25 s). The repeated
  forearm movement was taken: 5.2-7.0 s (ends before the arms spread out of frame).
  The signer stands right of centre, so the build now accepts a per-clip `crop`
  position; PLATFORM uses 0.72 to keep both arms and leave out the logo.
- MINUTE (11 s explanation): wrist tap (2.25-2.75 s), spread fingers (4-4.75 s,
  7.5-8.5 s) and, between them, an index finger moving along the other wrist like a
  clock hand on a watch: 5.6-7.1 s.
Why: both choices are guesses by someone who does not know ISL. They are marked
`unverified` in `trims.json` and the manifest, the app states under the player that sign
choice and order are not yet checked by a Deaf ISL user, and T7.5/T7.17 stay open.
Tests: T7.9 now passes (every template token has a clip); the e2e test now checks that
an arrival plays TRAIN 1 2 6 2 7 PLATFORM 6 COME as clips with no word card. 49 unit
and 17 e2e tests passing, two full e2e runs clean.
Issues: the first PLATFORM cut (to 7.4 s) included the arms spreading out of frame ->
ended at 7.0 s.

### Phase 8 - PWA: offline clips, installable  (2026-12-12)
What: after the first visit the app and all 35 sign clips are stored on the device; with
the network off the app still opens and the signs play. The app can be added to the
home screen (manifest, icons, iOS settings). Listening still needs the network.
How:
- `public/sw.js` (hand-written, no library): on install fetches `/`, finds the
  `/_next/static/...` files named in that HTML, reads `isl-manifest.json` and caches all
  of them plus the worklet, manifest and icon. Clips and static files: cache first;
  pages: network first with the cache as fallback; `/api/*` and other origins
  (Deepgram) are not touched. Range requests for video get a 206 built from the cached
  file. Old caches are deleted on activate; `VERSION` must change when clips change.
- `src/app/page.tsx` registers `/sw.js` in production builds only.
- `src/app/manifest.ts` (name, standalone, black theme, 192/512 icons),
  `src/app/icon.png`, `src/app/apple-icon.png`, `public/icon-192.png`,
  `public/icon-512.png` (placeholder "S" on yellow, made with ffmpeg; the Next.js
  favicon was removed), `appleWebApp` and `themeColor` in `layout.tsx`, no-cache headers
  for `/sw.js` in `next.config.ts` (as in the Next.js PWA guide).
- Playwright now runs against a production build on port 3100
  (`pnpm build && pnpm start -p 3100`) because the worker only runs there. Service
  workers are blocked in all tests (they would bypass the `page.route` mocks) except
  `tests/e2e/pwa.spec.ts`.
Why:
- Next.js docs point to a library (Serwist) for offline caching; this app is one page
  plus a fixed set of clips, so a 90-line worker is simpler and adds no dependency.
- Safari plays video from a service worker only if range requests are answered with 206.
- Pages network first so a new deploy reaches phones when they are online.
Tests: T8.1, T8.2 (`tests/e2e/pwa.spec.ts`: all clips cached; offline reload opens the
app with working JS; every clip 200 offline; a video element plays PLATFORM to the end
offline; a range request returns 206 with the right bytes), T8.3 automated part
(manifest, icons, iOS meta, sw.js headers). Installing on real phones waits for the
HTTPS deploy. 49 unit and 21 e2e tests passing, two full runs clean.
Issues: none.

### Fix after the first manual run - signs on every alert  (2026-12-12)
What: on the first manual run the user saw no ISL video. Reproduced against the running
dev server with Chrome's fake mic: the signs did play once the event was known ("Arriving
on platform 6"), but the alert shows nothing to sign while it says "Reading the
details..." or when the wording is not recognised. Now every alert signs TRAIN and the
train digits as soon as the train is heard (always true), and the full sentence replaces
it once the event is known. Arriving also recognises "come", "reach", "पहुंच", "pahunch"
("पहुंच चुकी" still means on the platform).
How: `src/app/AlertScreen.tsx` (an `IslPlayer` with `TRAIN` + `digitTokens(train)` for
the matched and unclear states), `src/lib/pipeline/extract.ts` (cues), new unit test in
`tests/unit/extract.test.ts`. A throwaway Playwright script drove the running app and
read the video elements' state to confirm playback.
Tests: 50 unit tests; 21 e2e tests, two clean runs. Two flaky e2e tests fixed (see the
TEST.md failure log): the fake-mic test now listens for a train that is not in the fixture
and waits up to 15 s for the live Deepgram connection.

### Phase 2 - Model fallback on Amazon Bedrock  (2026-12-12, open issues below)
What: when the rules cannot settle an announcement, the server asks a model on Amazon
Bedrock. Two cases: (1) the rules matched the train but not the event; (2) the text is in
a script the rules cannot read (Telugu, Kannada, ...). English or Hindi text that the
rules read as another train never goes to the model.
How:
- Model: `qwen.qwen3-coder-30b-a3b-instruct`, chosen by comparison (43 transcripts:
  gpt-oss-120b 41 correct / 0.50 s median, DeepSeek v3.1 40 / 0.33 s, Qwen3 41 / 0.17 s;
  all 6 real recordings right for all three). Claude models were not usable: the account
  lists them in ap-south-1 but every request returns "not found".
- Access: an Amazon Bedrock API key (`AWS_BEARER_TOKEN_BEDROCK`), no IAM user or role. The
  route calls `https://bedrock-mantle.{AWS_REGION}.api.aws/v1/chat/completions` (OpenAI
  format) with `fetch`, `temperature: 0`, a 4 s timeout. `BEDROCK_MODEL_ID` selects the model.
- `src/lib/pipeline/llm.ts` (pure): `buildPrompt(transcript)` asks for every train number
  heard (5 digits or null, never guessed) with event, platform and delay;
  `readModelAnswer()` validates with zod, picks the passenger's train with the same
  one-digit rule as the rules, and, where the rules can read the script, requires the train
  number and platform to appear in the transcript. `rulesCanRead()` (in `numbers.ts`).
- `src/app/api/extract/route.ts`: 400 bad input, 502 unreadable reply or Bedrock failure,
  422 reply rejected by the checks, 200 `{ event }`.
- `src/lib/extract-client.ts`; `page.tsx` calls it for the two cases above; on failure a
  matched alert shows the heard text and signs the train number.
- Tracker: a matched utterance with an unclear event is joined to the next utterance once
  (long announcements pause after the train name), unless that one names another train.
- Hindi: "क्रमांक" read as "number", "तेन" as 3 (recording 05).
Why:
- First design told the model the passenger's train and asked yes/no. Live checks showed
  it said yes to every train for a Kannada transcript and for a garbled Hindi one (false
  alerts) and no to the right train for a shortened Telugu one. Asking for the numbers it
  hears, without the passenger's train, fixed all of these; it still invented a number once
  (14190 for a garbled one), which the transcript check rejects in readable scripts.
- Qwen gave different answers for the same transcript (1 in 4 wrong) -> temperature 0
  (8 of 8 identical after).
- Event definitions in the prompt fixed "is standing on the platform" read as arriving.
Tests: T2.1-T2.4 (`tests/unit/llm.test.ts`, `tests/api/extract.test.ts`), T2.5
(`tests/live/extract.test.ts`: 5 hard transcripts read correctly, 5 "other train" checks
return no event, two runs), T2.6 (bundle grep: 0). Browser: `tests/e2e/fallback.spec.ts`
(Telugu alerts with signs, unclear wording asks the model, other-train English never asks,
model failure falls back, model "no" shows nothing). 68 unit/API, 26 e2e passing.
Open issues found by running the real recordings end to end through the app:
1. FALSE ALERT: listening for 12627, the Telugu SCR announcement for 12727 alerted. 12727
   and 12627 differ in one middle digit and the one-wrong-digit rule (Phase 1, T1.7)
   accepts that. Both are real trains. Proposed: exact matching only.
2. The model reads the Telugu announcements in fragments (Deepgram ends an utterance at
   each pause), so it sometimes gets only part of it (recording 02: "Arriving", no
   platform). Proposed: give the model the last few utterances together.
3. Short looping test clips (recording 10, 4 s) never pause, so the announcement never
   ends. A test-harness problem: add trailing silence to looped clips.

### Full-announcement signs, keep listening, recordings evaluation  (2026-12-12)
What:
- The alert no longer stops at "Your train was announced": once the train is heard the
  tracker keeps joining the following utterances until the rules are confident, another
  train is announced, 20 s pass, or 4 s pass without speech. Only then is the model asked,
  with the whole announcement. Unreadable-script utterances of the last 20 s go together.
- "Has arrived / is on platform" is signed in full: `TRAIN <digits> PLATFORM <n> ARRIVE`,
  text "Arrived on platform <n>". Arriving keeps COME.
- New clip ARRIVE from the team's `isl_videos/Arrived-isl.mp4` (IEQ Foundation ISL lesson,
  screen recording): 10.4-12.2 s, cropped to the signer with an exact square (`rect` in
  `trims.json`), clear of the slide, name badge and logo. Marked unverified. The other
  team videos were not used: `leave-isl.mp4` is American Sign Language; CHANGE and LATE
  exist already; the greetings and emergency signs have no event yet.
- Clips crossfade for 0.2 s (none with reduced motion), so the signs play as one video.
- Credits name the IEQ Foundation next to the ISL Dictionary. Service worker `sanket-v2`.
How: `src/lib/pipeline/tracker.ts` (`done`, `flush`, `ANNOUNCEMENT_MS`), `src/app/page.tsx`
(`QUIET_MS`), `scripts/prepare_clips.py` (`local`, `rect`, `credit`), `templates.ts`,
`describe.ts`, `globals.css`. New `tests/live/recordings.test.ts` streams each recording to
Deepgram live with the app's settings (2x real time) and runs the page's logic on the audio
timeline; it runs only with `EVAL_PCM` set (`EVAL_LANGUAGE` overrides `multi`).
Results (23 unique recordings; 3 byte-identical copies skipped): 6/23 correct with
`language=multi`, 9/23 with `language=hi`. No false alerts. Findings:
- Deepgram `multi` returns no text at all for several Hindi recordings (`Hindi(arrival)`,
  `train-12049`) that `hi` transcribes.
- Marathi, Gujarati, Telugu, Kannada and Malayalam recordings come back empty or as other
  languages, even with their own language code.
- Some recordings say no train number (`bengaluru_hubbali__departure`, `train-Delayed_hindi`,
  `Platform-change_Kannada`), so number matching cannot alert on them.
- `train-13413`: Deepgram hears "platform नौ" (9) in both modes; the file name says 2.
Tests: 71 unit/API, 27 e2e (new: train, pause, then the event -> full signs).

### Platform phrase signs, Hindi speech recognition  (2026-12-12)
What:
- Four phrase clips from the team's Anuprayaas videos (`isl_videos/platform-1-isl.mp4` ...
  `platfform4-isl.mp4`): PLATFORM_ONE to PLATFORM_FOUR, each the PLATFORM sign followed by
  the number from one signer, as captioned by the source. Cropped with `rect` [400, 50, 480]
  (the signer, without the app overlay, logo or the "Platform n" caption) and trimmed rest
  pose to rest pose (all under 3 s). Templates use them for platforms 1-4 in arriving,
  departing, arrived and platform change; other platforms keep PLATFORM + number.
  `railway-communication.mp4` (ticket and help phrases) is not used. Service worker `sanket-v3`.
- Deepgram `language=multi` -> `language=hi`. Measured on the 17 recordings with English or
  Hindi: `hi` 9, `multi` 5, `en-IN` 5, `hi` with the train number also as spoken digit words
  in keyterms 9 (no gain, not adopted). `hi` was never worse than `en-IN`, including on the
  English recording, and keeps English words ("platform number", "is arriving") in Latin script,
  which the rules read. Deepgram docs: Nova-3 lists `hi` and `en-IN`; keyterms work on Nova-3;
  `numerals` does not convert Hindi number words (numbers.ts does).
- Checked: the rules read "arriving on platform 5 instead of platform 4" and the Hindi
  "के बजाय" form as a platform change, and "has arrived / आ चुकी" as arrived.
Remaining misses are Deepgram not hearing the train number (`train-12049`, `train-1033` heard
as "एक सौ तैंतीस"), transcripts that stop early (`Gujarathi-hindi-English`), and recordings
without a train number.
Tests: 71 unit/API, 27 e2e, live Deepgram token check with `hi`.

### Announcement in English and Hindi, details added while listening  (2026-12-12)
What:
- The alert states the event as a full sentence in English ("The train is arriving on
  platform 6") and in Hindi ("ट्रेन प्लेटफॉर्म 6 पर आ रही है"), both in large type, with a
  facts row in both languages: train, platform, delay. "Listening to the full
  announcement... / पूरी घोषणा सुनी जा रही है..." shows while more may follow.
- The tracker no longer closes the announcement when the rules first understand it. It keeps
  joining utterances until another train is announced, 20 s pass, or 4 s pass without speech.
  The alert appears as soon as the event is clear and updates (text, facts, ISL signs) when a
  later utterance adds a detail, e.g. "running late" then "by one hour twenty minutes".
- Hindi text uses Noto Sans Devanagari through next/font (self-hosted, works offline).
- Credits name Anuprayaas (platform phrase clips).
How: `src/lib/alert/describe.ts` (`{ en, hi }`), `src/app/AlertScreen.tsx` (`.alert-event-hi`,
`.facts`, `listening` prop), `src/app/page.tsx` (`collecting`), `tracker.ts` (`done` only on
window end), `layout.tsx` (font), `globals.css`.
Tests: 73 unit/API, 28 e2e. T6.3 now checks the "Got it" button: with the longer text,
"Play signs again" is below the fold on a 360x740 phone (reached by scrolling), and the
check had been reading the first button on the screen instead of "Got it".

### Deploy to Vercel  (2026-12-12)
What: production deploy at https://sanket-sigma.vercel.app (Vercel project `sanket`, Hobby
plan). Uploaded from this folder with the Vercel CLI; linking the GitHub repo failed with
"You need admin or write access" because the repo belongs to another account, whose owner
must install the Vercel GitHub app on it before `vercel git connect` works.
How:
```
pnpm dlx vercel@latest login                      # device sign-in in the browser
pnpm dlx vercel@latest link --yes --project sanket --scope vsmodapk-5078s-projects
pnpm dlx vercel@latest env add <KEY> production --sensitive   # value on stdin, the 4 keys
pnpm dlx vercel@latest deploy --prod --yes --scope vsmodapk-5078s-projects
```
`.vercelignore` keeps `.env*`, the recordings, the original videos and test output out of
the upload. The CLI also wrote `.vercel/` and a `VERCEL_OIDC_TOKEN` line in `.env.local`
(both git-ignored).
Checked live: page, clips, service worker and manifest served; `/api/deepgram-token` issues a
token; `/api/extract` reached Bedrock; Chrome with the fake mic went through the whole flow
(alert in English and Hindi, signs playing).
Open: the API routes are public, so anyone with the link uses the team's Deepgram and Bedrock
credit; the Bedrock key is short-term and must be replaced with a long-term key; real-phone
tests (Phase 9) can start now.

### Quiet microphone on Android: software boost and a diagnostics view  (2026-12-12)
What: on an Android phone the live site reached "Listening" but nothing was transcribed.
Deepgram's request list showed the phone's sessions arriving with the right length and
settings, so the audio got there but held no recognisable speech. With echo cancellation
off, many Android phones give Chrome a raw, very quiet mic input, and Chrome's auto gain may
not apply. The worklet now boosts quiet audio towards a peak of 0.5 (at most 20x; never turns
loud audio down; the envelope falls by half in about 1 s). \`?debug=1\` shows the mic sample
rate, the raw peak, the boost, the seconds of audio sent, Deepgram's message counts and the
final words heard.
How: \`public/pcm-worklet.js\` (\`maxGain\`, posts \`{ pcm, gain, peak }\`), \`src/lib/audio/mic.ts\`
(\`ChunkInfo\`, \`sampleRate\`), \`deepgram.ts\` (\`onMessage\`), \`page.tsx\` (diagnostics).
Tests: 74 unit (boost: 0.01 -> 0.2, 0.05 -> 0.5, 0.8 unchanged, off by default), 28 e2e; the
fixture at -32 dB peak goes through the whole flow on the dev server; redeployed and
rechecked live. Still to confirm on the phone.

### Whole announcement before the event, Android vibration and flash  (2026-12-12)
The team confirmed the live site works on an Android phone after the mic boost.
What:
- The event is decided once per announcement, after 3 s without speech (Deepgram's
  UtteranceEnd after 1 s, then a 2 s timer that any new speech cancels), or when another
  train is announced, or after 60 s. Before, the alert showed the first confident reading
  and updated it, so a fragment could show "arriving" for "has arrived" or miss the
  platform. The train match still flashes and vibrates at once.
- More "arrived" wordings: arrived on/at, has reached, is now on / is at platform, आ गई,
  पहुंच/पहुँच गई, लग चुकी.
- Vibration no longer checks for "Android" in the user agent (Chrome's desktop-site mode
  drops it); it is called wherever `navigator.vibrate` exists.
- The flash now changes the whole background behind the text (black on dark colours, white
  on yellow/amber), still 2 per second, a steady frame with reduced motion.
- "Test vibration and flash" on the start screen; `?debug=1` shows whether the last
  vibration was accepted.
Tests: 76 unit, 29 e2e. T7.15 now measures the event's signs after a replay, since the
train-heard alert signs the number while the announcement goes on.

### Platform missing on repeats, Hindi number order, vibration help  (2026-12-12)
Reported on the phone: no vibration, and no platform number shown.
- Platform: when the same announcement was played again within 2 minutes (as when
  testing), the repeat rule closed the train-heard alert, so only "Your train was
  announced" was ever seen. Now the details are shown again, without a second signal.
- "12627 छह नंबर प्लेटफार्म": the number reader joined 6 onto the train number (126276);
  `splitTrain` in extract.ts splits a 1-2 digit tail off the passenger's train number.
- Vibration: the call is made (unit and e2e), so the phone or browser drops it. The test
  button now says when the page is open in another app's browser (user agent "; wv)") and
  which settings to check (silent mode, Do Not Disturb, touch vibration, battery saver).
Tests: 77 unit, 29 e2e.

### Vibrate on every match  (2026-12-12, v1.1)
Reported: the phone did not vibrate for every match.
Cause: the train-heard signal only fired when no alert was on screen, so a second
announcement while the first alert was up ("Got it" not tapped) passed silently; a repeat
of the same event also skipped the event pattern.
Fix: every announcement of the train flashes and vibrates when the train is heard and
switches the screen back to "Your train was announced" until the announcement is read, so a
repeat's details are shown fresh. The match pattern is longer, [600,150,600,150,600], to be
felt in a hand or pocket. The 2-minute rule now only stops a second event pattern.
Tests: 77 unit, 30 e2e (new: second announcement with the alert on screen, repeat, new event).

### Complete details: late trains, platform, announced time  (2026-12-12)
Reported: the alert did not show complete information, such as arriving late or the
platform number.
Found by running the team's recordings through the current page logic (the evaluation
now copies it: read once after 3 s of silence, every final alert recorded with its text):
- "expected to arrive here at 8 hours" was read as an 8-hour delay and added to the Hindi
  "30 minute": 510 min. Clock times are now read as `time` and removed first; the delay is
  the first duration said.
- A late train's platform was found but only shown in the small facts box. The sentence now
  says "...late and will arrive on platform 7 at 8:00" (Hindi "...और 8:00 बजे प्लेटफॉर्म 7
  पर आएगी"), the signs add PLATFORM 7 COME, and a Time / समय box shows the time.
- Departures with a time: "The train will depart from platform 3 at 3:20".
- More delay forms: डेढ़ (with nukta), सवा, ढाई घंटे, मिनिट, "one and a half hours", "an hour".
Recordings after the fix: Gomti 30 min, platform 7, 8:00; Parasnath 600 min, platform 2,
18:00. The rest of the misses are Deepgram not hearing the train number or stopping early.
Tests: 79 unit, 31 e2e.
