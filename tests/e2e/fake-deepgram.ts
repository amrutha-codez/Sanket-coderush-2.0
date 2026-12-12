import type { Page } from "@playwright/test";

declare global {
  interface Window {
    __say: (text: string, isFinal: boolean) => void;
    __utteranceEnd: () => void;
    __vibrations: number[][];
  }
}

// Replaces the Deepgram WebSocket with a fake the test drives, so alert tests
// run without the network. Other sockets (Next.js dev reload) are left alone.
export async function installFakeDeepgram(page: Page) {
  await page.route("**/api/deepgram-token", (route) =>
    route.fulfill({ json: { token: "fake", expiresIn: 60 } }),
  );
  await page.addInitScript(() => {
    type Handler = ((e: { data: string }) => void) | null;
    class FakeDeepgram {
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: Handler = null;
      onclose: (() => void) | null = null;
      constructor() {
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.();
        }, 50);
        const emit = (msg: object) => this.onmessage?.({ data: JSON.stringify(msg) });
        window.__say = (text, isFinal) =>
          emit({ type: "Results", is_final: isFinal, channel: { alternatives: [{ transcript: text }] } });
        window.__utteranceEnd = () => emit({ type: "UtteranceEnd" });
      }
      send() {}
      close() {
        this.readyState = 3;
        this.onclose?.();
      }
    }
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(target, args: [string, string[]]) {
        return args[0].includes("api.deepgram.com")
          ? (new FakeDeepgram() as unknown as WebSocket)
          : new target(...args);
      },
    });

    window.__vibrations = [];
    navigator.vibrate = (pattern) => {
      window.__vibrations.push(pattern as number[]);
      return true;
    };
  });
}
