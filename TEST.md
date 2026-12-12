# SANKET Test Plan

Status key: `[ ]` pending, `[x]` passed, `[!]` failed (see notes)

Rules:
- Test every feature right after building it. Do not start the next task until its tests pass.
- Re-run `pnpm test` before each new task, to catch regressions.
- Record failures under "Failure log" with the cause and the fix.

## Tools

| Type | Tool | Command |
|---|---|---|
| Unit | Vitest | `pnpm test` |
| API (route handlers) | Vitest, with Deepgram/Bedrock mocked | `pnpm test` |
| Live API smoke | Vitest, tagged `live`; needs real keys | `pnpm test:live` |
| E2E | Playwright on a production build (port 3100), Chrome fake mic (`--use-file-for-fake-audio-capture`) | `pnpm test:e2e` |
| Real devices | Manual checklist below | - |

## Fixtures

- `tests/fixtures/transcripts.json` (36 placeholder cases written by the team, not recordings): at least 30 announcement transcripts (English, Hindi,
  Hinglish), each with the expected train number, event type, platform and delay. At least 5
  should be for other trains (negatives).
- `tests/fixtures/audio/`: at least 20 real announcement recordings (WAV, 16 kHz mono), at
  least 5 of them with crowd noise mixed in. Each has an expected-result entry.
  So far it holds only `synthetic-en-12627-arriving.wav`: Windows text-to-speech (Zira voice),
  not a real announcement. It drives the e2e plumbing tests (T5.1-T5.3) and does not count
  towards T5.5.

---

## Phase 0: Project setup

- [x] T0.1 `pnpm build` succeeds on a fresh install
- [x] T0.2 `pnpm lint` passes
- [x] T0.3 `pnpm test` runs (empty suite passes)
- [x] T0.4 Deployed to Vercel production over HTTPS: https://sanket-sigma.vercel.app (2026-12-12, uploaded with the Vercel CLI; the GitHub link needs the repo owner to install the Vercel app). Checked live: page, clips, sw.js, manifest 200; Deepgram token issued; Bedrock route read an English transcript; Chrome with the fake mic heard the fixture and showed "The train is arriving on platform 6" in English and Hindi with the signs playing
- [x] T0.5 `pnpm build && pnpm start` serves the home page on localhost (HTTP 200, title SANKET)

## Phase 1: Pipeline logic (unit)

Numbers (`numbers.ts`)
- [x] T1.1 Digit-by-digit English: "one two six two seven" -> "12627"
- [x] T1.2 Grouped English: "twelve six twenty seven" -> "12627"
- [x] T1.3 Hindi words: "ek do chhe do saat" / "एक दो छह दो सात" -> "12627"
- [x] T1.4 Already-numeric and spaced digits: "1 2 6 2 7", "12627" -> "12627"
- [x] T1.5 Mixed in a sentence: only the train number is extracted, not the platform or time

Match (`match.ts`)
- [x] T1.6 Exact number match
- [x] T1.7 One wrong digit -> match; two wrong digits -> no match
- [x] T1.8 Train name match with no number heard
- [x] T1.9 Other train numbers in the same transcript -> no false match

Extract (`extract.ts`)
- [x] T1.10 Each event type detected from its English template
- [x] T1.11 Each event type detected from its Hindi template
- [x] T1.12 Platform number extracted; "platform number six" -> 6
- [x] T1.13 Delay minutes extracted; "one hour twenty minutes" -> 80
- [x] T1.14 Unknown phrasing returns low confidence (triggers the LLM fallback)
- [x] T1.15 Accuracy across `transcripts.json` >= 90%

Dedupe (`dedupe.ts`)
- [x] T1.16 Same event within 2 min -> suppressed
- [x] T1.17 Same event after 2 min -> alerts again
- [x] T1.18 Different event for the same train (e.g. platform changes 5 -> 6) -> alerts

Tracker (`tracker.ts`)
- [x] T1.19 After the train is heard, later utterances are joined until the event is clear (`done` false until then)
- [x] T1.20 `flush()` closes an announcement when no more speech comes; the window closes after `ANNOUNCEMENT_MS` (20 s)
- [x] T1.21 Another train's announcement closes the one being collected
- [x] T1.22 Utterances in a script the rules cannot read are sent together (last 20 s)
- [x] T1.23 A confident event does not close the announcement; details said later (the delay length) are added
- [x] T1.26 Clock times are not delays: the team's Gomti recording reads 30 min, platform 7, 8:00 (was 510 min); Parasnath 600 min, platform 2, 18:00; more delay forms (डेढ़/सवा/ढाई घंटे, मिनिट, one and a half hours, an hour)
- [x] T1.25 A platform number said right after the train number (Hindi order "12627 छह नंबर प्लेटफार्म") is read
- [x] T1.24 "Arrived" wordings are not "arriving": arrived on, has reached, is now on platform, आ गई, पहुँच गई; a whole Hindi + English announcement read at once
- [x] T4.3 The worklet boosts quiet input (0.01 -> 0.2, 0.05 -> 0.5), leaves 0.8 alone, off by default in the encoder

## Phase 2: Bedrock extraction route (Qwen3 on Bedrock, OpenAI-compatible endpoint, Bedrock API key)

- [x] T2.1 POST /api/extract with a valid transcript returns a schema-valid event (mocked Bedrock)
- [x] T2.2 Malformed LLM JSON -> 502 with an error body, no crash
- [x] T2.3 LLM returns a train or platform not present in the transcript -> rejected (422; checked where the rules can read the script)
- [x] T2.4 Missing or oversized body -> 400
- [x] T2.5 Live smoke: 5 fallback transcripts are extracted correctly (`live`) -- Telugu x2, Kannada, 2 English wordings; plus 5 "other train" checks return no event; two runs
- [x] T2.6 AWS credentials never appear in any client bundle (grep the `.next/static` output: Bedrock key, its variable name, Deepgram key: 0 files)

## Phase 3: Deepgram token route

- [x] T3.1 GET /api/deepgram-token returns a short-lived token (mocked)
- [x] T3.2 Token expires as documented (`live`, `tests/live/deepgram-token.test.ts`): opens a stream, open stream outlives the 60 s token, expired token refused
- [x] T3.3 The Deepgram API key never appears in any client bundle (grep of `.next/static` for the key value: 0 files)

## Phase 4: Audio capture

- [x] T4.1 Worklet converts 48 kHz float input to 16 kHz Int16 (unit, synthetic sine)
- [x] T4.2 Mic permission denied -> clear on-screen message
- [x] T4.3 Wake Lock acquired on start, released on stop (where supported; unit test with a stubbed API, check on real phones in T9.5)

## Phase 5: Live transcription

- [x] T5.1 E2E: fake mic plays a fixture WAV and a transcript appears on screen
- [x] T5.2 E2E: a matching announcement triggers the alert state
- [x] T5.3 E2E: a non-matching announcement does not trigger an alert
- [x] T5.4 The WebSocket reconnects after a forced disconnect
- [!] T5.5 Accuracy across the audio fixtures: train match >= 18/20, no false alerts -- 23 unique team recordings run end to end (`EVAL_PCM=... pnpm test:live recordings`, 2026-12-12): 6/23 correct with `language=multi`, 9/23 with `language=hi`; all 4 no-alert recordings stayed quiet. Deepgram returns no text in `multi` mode for several Hindi recordings, and empty or wrong text for Marathi, Gujarati, Telugu, Kannada and Malayalam even with their own language code. Speech-to-text is the bottleneck, not the extraction model. English/Hindi subset (17): 9 with `hi`, 5 with `multi`, 5 with `en-IN`, 9 with `hi` + spoken-digit keyterms -> app switched to `hi`

## Phase 6: Alert UI

- [x] T6.1 Flash + large text shown on match
- [x] T6.2 `vibrate()` called with the event's pattern on Android only (unit, with user-agent stubs)
- [x] T6.3 Alert is readable at 360 px wide and on a 1440 px laptop screen (Playwright screenshots); no side scroll and "Got it" on screen (the check now targets `.dismiss`: it used the first button, which became "Play signs again")
- [x] T6.4 Dismiss returns to the listening state
- [x] T6.6 E2E: the event is decided only after a 3 s pause: "running late", speech again within 3 s ("by one hour twenty minutes"), then the alert shows "running 1 hour 20 minutes late" in English and Hindi with the facts and signs; never the partial reading
- [x] T6.7 E2E: "Test vibration and flash" vibrates with the match pattern and flashes; the alert flash covers the whole background (screenshots)
- [x] T6.8 Vibration is called without an Android user agent (Chrome desktop-site mode), unit + e2e
- [x] T6.11 E2E: a late train shows the delay, platform and time in English and Hindi, the facts row, and signs LATE PLATFORM 7 COME
- [x] T6.9 E2E: the same announcement again within 2 minutes shows its details again (no second event pattern) instead of closing the alert
- [x] T6.11 E2E: every announcement of the train vibrates (match pattern), also with the previous alert still on screen; a new event then plays its own pattern
- [ ] T6.10 Vibration on the team's Android phone (manual): the call is made, the phone does not vibrate; the test button now names in-app browsers and the phone settings to check
- [x] T6.5 E2E: train number, pause, then the event -> the alert changes from "Your train was announced" to the event and signs the full gloss ("Arrived on platform 2": TRAIN 1 2 6 2 7 PLATFORM 2 ARRIVE)

## Phase 7: ISL clips and AI gloss (Option A)

Clip preparation (`scripts/prepare_clips.py`, `uv run`)
- [x] T7.1 Written permission obtained from the ISL Dictionary owner (blocker for public demo) -- team reports permission; personal, experimental project (2026-12-12). Source credited in the app.
- [!] T7.2 Every token in CLAUDE.md "Clips needed" has a trimmed MP4 in `public/isl/` -- 40 built (incl. COME, GO, and PLATFORM, MINUTE, ARRIVE chosen by Claude, unverified; PLATFORM_ONE-FOUR phrase clips from the team's Anuprayaas videos); ARRIVE comes from the team's IEQ Foundation screen recording (cropped to the signer); STATION not built (not used by any template); LEAVE not built (the team's leave-isl.mp4 is American Sign Language, not ISL), GO is used
- [x] T7.3 Every clip: 480x480, H.264, no audio track, under 1 MB, at most 3 s (script check: `uv run scripts/prepare_clips.py check`, 33 clips, 19-58 kB each)
- [x] T7.4 Manifest lists exactly the files that exist (no missing, no extra)
- [ ] T7.5 Each trimmed clip shows only its sign: no explanation or example (manual, team) -- contact sheets in `raw_clips/review/`; 16 of 35 checked by eye by Claude (TRAIN, COME, GO, LATE, CANCEL, CHANGE, HOUR, ZERO, TWO, FOUR, SIX, TWENTY_ONE, THIRTY, SIXTY, PLATFORM, MINUTE); team check still needed. PLATFORM and MINUTE come from multi-sign videos and are the least certain

Template gloss (`templates.ts`, unit)
- [x] T7.6 Every event type has a template gloss
- [x] T7.7 Train number -> digit tokens (12627 -> ONE TWO SIX TWO SEVEN)
- [x] T7.8 Delay minutes -> number tokens (20 -> TWENTY; 45 -> FOUR FIVE if 45 has no clip)
- [x] T7.9 Every template token exists in the manifest (platforms 1-4 use one phrase clip, e.g. PLATFORM_TWO) (PLATFORM and MINUTE segments chosen by Claude at the team's request, marked `unverified`; a token without a clip would show as a word card)

Gloss route (`/api/gloss`, Bedrock mocked) -- waits for Phase 2 (Bedrock), done last by decision
- [ ] T7.10 Valid AI gloss returned unchanged
- [ ] T7.11 AI gloss with a token not in the manifest -> template gloss returned
- [ ] T7.12 AI gloss missing the train digits or the platform number -> template gloss returned
- [ ] T7.13 Bedrock error or timeout (over 3 s) -> template gloss returned, no 5xx
- [ ] T7.14 Live smoke: 5 events produce valid gloss (`live`)

Playback
- [x] T7.15 Clips play back to back with gaps under 150 ms (Playwright timing: 1-10 ms over 4 runs); 0.2 s crossfade between clips, none with reduced motion
- [ ] T7.16 Plays muted inline on iPhone Safari after the start tap (manual)
- [ ] T7.17 A Deaf ISL user has checked each template sentence (manual sign-off)

## Phase 8: PWA / offline clips

- [x] T8.1 Service worker caches every clip on first load (`tests/e2e/pwa.spec.ts`: all 35 clips, the page, its JS/CSS, the worklet)
- [x] T8.2 Clips play with the network off (the mic still needs a network for Deepgram) -- offline reload opens the app with working JS, all clips return 200, a video element plays PLATFORM to the end; byte ranges answered with 206
- [ ] T8.3 Installable on Android and iOS home screens -- automated part passes (manifest, icons, apple-touch-icon, iOS meta, sw.js no-cache); installing on real phones needs the HTTPS deploy (T0.4)

## Phase 9: Device and demo testing (manual)

| ID | Check | Android Chrome | iPhone Safari | Mac Safari | Mac Chrome |
|---|---|---|---|---|---|
| T9.1 | Mic starts after tap | [ ] | [ ] | [ ] | [ ] |
| T9.2 | Matching announcement alerts | [ ] | [ ] | [ ] | [ ] |
| T9.3 | Vibration | [ ] | n/a | n/a | n/a |
| T9.4 | ISL video plays | [ ] | [ ] | [ ] | [ ] |
| T9.5 | Screen stays awake for 10 min | [ ] | [ ] | [ ] | [ ] |
| T9.6 | Latency under 3 s (measured) | [ ] | [ ] | [ ] | [ ] |

- [ ] T9.7 Full demo run: announcements from a third device, all three screens alert together

## Results summary

| Phase | Passed | Failed | Pending |
|---|---|---|---|
| 0 | 5 | 0 | 0 |
| 1 | 26 | 0 | 0 |
| 2 | 6 | 0 | 0 |
| 3 | 3 | 0 | 0 |
| 4 | 4 | 0 | 0 |
| 5 | 4 | 1 | 0 |
| 6 | 10 | 0 | 1 |
| 7 | 8 | 1 | 8 |
| 8 | 2 | 0 | 1 |
| 9 | 0 | 0 | 7 |

## Failure log

| Date | Test | Cause | Fix |
|---|---|---|---|
| 2026-12-11 | T0 e2e smoke | Playwright's downloaded Chromium fails with `spawn UNKNOWN` (Windows blocks new executables in AppData) | `channel: "chrome"` in playwright.config.ts uses the installed Google Chrome |
| 2026-12-11 | T4.2 e2e | `getByRole("alert")` also matched Next.js's hidden route announcer | Tests target `p[role=alert]` |
| 2026-12-11 | T3.2 live | Deepgram `/v1/auth/grant` returns 403 FORBIDDEN "Insufficient permissions": the key's role is below Member. The key itself is valid (live Nova-3 WebSocket opened with it) | New key with Member role in `.env.local`; passes |
| 2026-12-12 | lint (Phase 6) | e2e helper named `useFakeDeepgram` was treated as a React hook by `react-hooks/rules-of-hooks` | Renamed to `installFakeDeepgram` |
| 2026-12-12 | T7.2 / T7.9 | PLATFORM, MINUTE, STATION sources hold several signs; ARRIVE and LEAVE are 30 s explanations. Picking a segment without knowing ISL could show a wrong sign | COME and GO used instead of ARRIVE and LEAVE. PLATFORM (5.2-7.0 s, crop shifted right) and MINUTE (5.6-7.1 s) chosen by Claude at the team's request on 2026-12-12, marked `unverified` in trims.json and the manifest |
| 2026-12-12 | e2e (several) | `getByRole("status")` sometimes also matched a Next.js dev overlay element (strict mode violation), flaky | Tests use `getByRole("main").getByRole("status")`; 3 full runs clean |
| 2026-12-12 | Manual run (dev server) | User saw no ISL video: the alert only plays signs once the event is extracted; while "Reading the details..." or when the wording was not recognised ("will come", "reaching") there was no video | Alerts now sign TRAIN + train digits at once; arriving cues added: come, reach, पहुंच, pahunch (unit test added) |
| 2026-12-12 | e2e mic test | Listened for 12627, the fixture's train, so a slow run could show the alert over the status line; also waited only 5 s for the live Deepgram connection | Listens for 12951; waits up to 15 s |
| 2026-12-12 | T7.15 (once) | One failure while the dev server ran alongside the tests (CPU load); the largest gap seen in the following runs was 70 ms | Not changed; re-run with nothing else running if it recurs |
| 2026-12-12 | Phase 2 design | Told the passenger's train and asked "is this about it?", Qwen said yes to any train for a Kannada and a garbled Hindi transcript, and no to the right train for a short Telugu one | The model now lists the train numbers it hears without being told the passenger's train; code compares the numbers; temperature 0 |
| 2026-12-12 | Live run, recording 01 for train 12627 | FALSE ALERT: 12727 (Godavari Express) matched 12627 (Karnataka Express) through the one-wrong-digit rule from Phase 1 (T1.7); both are real trains | Open: exact-only matching proposed, team to decide |
| 2026-12-12 | T7.15 (once) | 492 ms gap while the recordings evaluation ran in parallel (suite took 1.5 min instead of 50 s) | Not changed; two reruns alone: largest gap 21 ms |
