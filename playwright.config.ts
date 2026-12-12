import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Chrome's fake mic plays this file on a loop. Live tests call Deepgram with the
// key in .env.local (loaded by the server).
const fakeAudio = resolve("tests/fixtures/audio/synthetic-en-12627-arriving.wav");

export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: "http://localhost:3100",
    permissions: ["microphone"],
    // The service worker would bypass page.route mocks; tests/e2e/pwa.spec.ts allows it.
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        launchOptions: {
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            `--use-file-for-fake-audio-capture=${fakeAudio}`,
          ],
        },
      },
    },
  ],
  // A production build: the service worker is only registered there.
  webServer: {
    command: "pnpm build && pnpm start -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
