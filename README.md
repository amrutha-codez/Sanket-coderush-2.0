# SANKET

Web app that listens to railway platform announcements through the device
microphone and alerts Deaf and hard-of-hearing passengers with a visual flash,
large text in English and Hindi, vibration (Android) and Indian Sign Language
clips.

See CLAUDE.md for the architecture, TUTORIAL.md for progress, TEST.md for the
test plan.

## Setup

Requires Node.js 20+ and pnpm 10 (`corepack pnpm@10` works if pnpm is not
installed).

```
pnpm install
cp .env.example .env.local   # fill in keys (server only)
pnpm dev                     # http://localhost:3000
```

Keys in `.env.local` (never committed):

- `DEEPGRAM_API_KEY`: Deepgram, live speech-to-text (Nova-3, Hindi; English
  words are kept).
- `AWS_BEARER_TOKEN_BEDROCK`, `AWS_REGION`, `BEDROCK_MODEL_ID`: an Amazon
  Bedrock API key, used only for announcements the rules cannot read.

The app works offline once loaded (sign videos included) and can be added to
the home screen; listening still needs the network. The microphone needs
localhost or https.

## Commands

```
pnpm test        # Vitest unit + API tests
pnpm test:e2e    # Playwright on a production build, port 3100 (uses the installed Google Chrome)
pnpm test:live   # live checks against Deepgram and Bedrock (keys from .env.local)
pnpm lint
pnpm build
```

Recordings evaluation (costs Deepgram and Bedrock usage): convert the files in
`train_announcement_audio/` to 16 kHz mono s16le `.raw`, then
`EVAL_PCM=<dir> EVAL_OUT=report.md pnpm test:live recordings`.

## ISL clips

The trimmed clips are in `public/isl/`, listed in `public/isl/isl-manifest.json`
with their source. Sources:

- ISL Dictionary (https://drive.google.com/drive/folders/1U-Pr4r1-cupgNOOq9NH_uTsQnPSVEKco)
- IEQ Foundation ISL lesson "Arrival" (ARRIVE)
- Anuprayaas ISL videos (PLATFORM_ONE to PLATFORM_FOUR)

To rebuild them (needs uv). Dictionary clips are downloaded; the IEQ and
Anuprayaas clips are read from `../isl_videos/` next to this folder (screen
recordings, not in the repository).

```
uv run scripts/prepare_clips.py download
uv run scripts/prepare_clips.py build
```

To add a sign: add its token and `start`/`end` (seconds) to
`scripts/trims.json`, with a Drive file ID (`drive`) or a local video
(`local`, plus an exact square crop `rect`), then run `build`. After any
rebuild, change `VERSION` in `public/sw.js` so installed copies fetch the new
clips. `detect` can suggest `start`/`end` for clips that show a single sign.
