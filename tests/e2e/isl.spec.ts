import { expect, test, type Page } from "@playwright/test";
import { installFakeDeepgram } from "./fake-deepgram";

declare global {
  interface Window {
    __media: { type: string; src: string; at: number }[];
  }
}

async function alertFor(page: Page, finalText: string) {
  await installFakeDeepgram(page);
  // Media events do not bubble, but they pass the document in the capture phase.
  await page.addInitScript(() => {
    window.__media = [];
    for (const type of ["playing", "ended"]) {
      document.addEventListener(
        type,
        (e) => window.__media.push({ type, src: (e.target as HTMLVideoElement).currentSrc, at: performance.now() }),
        true,
      );
    }
  });
  await page.goto("/");
  await page.getByLabel("Your train number").fill("12627");
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/Listening for train 12627/);
  await page.evaluate((t) => {
    window.__say(t, true);
    window.__utteranceEnd();
  }, finalText);
  // The train-heard alert signs the number while the announcement goes on; measure
  // only the final event's signs, played again from the start.
  await expect(page.getByTestId("alert").locator(".alert-event")).not.toHaveText("Your train was announced", {
    timeout: 8000,
  });
  await page.evaluate(() => (window.__media = []));
  await page.getByRole("button", { name: "Play signs again" }).click();
}

test("T7.15 clips play back to back with gaps under 150 ms", async ({ page }) => {
  test.setTimeout(60_000);
  await alertFor(page, "train number 12627 has been cancelled");
  await expect(page.getByTestId("gloss")).toHaveText("train12627cancel");
  // TRAIN ONE TWO SIX TWO SEVEN CANCEL: 7 clips, all available.
  await expect.poll(() => page.evaluate(() => window.__media.filter((m) => m.type === "ended").length), {
    timeout: 40_000,
  }).toBe(7);

  const events = await page.evaluate(() => window.__media);
  const playing = events.filter((e) => e.type === "playing").map((e) => e.src.split("/").pop());
  expect(playing).toEqual(["TRAIN.mp4", "ONE.mp4", "TWO.mp4", "SIX.mp4", "TWO.mp4", "SEVEN.mp4", "CANCEL.mp4"]);

  const gaps: number[] = [];
  events.forEach((e, i) => {
    if (e.type !== "ended") return;
    const next = events.slice(i + 1).find((n) => n.type === "playing");
    if (next) gaps.push(next.at - e.at);
  });
  expect(gaps).toHaveLength(6);
  console.log("gaps ms:", gaps.map((g) => g.toFixed(1)).join(", "));
  expect(Math.max(...gaps)).toBeLessThan(150);
});

test("an arrival plays every sign as a clip, PLATFORM included", async ({ page }) => {
  test.setTimeout(60_000);
  await alertFor(page, "train number 12627 is arriving on platform number 6");
  const alert = page.getByTestId("alert");
  await expect(alert.locator(".alert-event")).toHaveText("The train is arriving on platform 6");
  await expect(page.getByTestId("gloss")).toHaveText("train12627platform6come");
  await expect.poll(() => page.evaluate(() => window.__media.filter((m) => m.type === "ended").length), {
    timeout: 40_000,
  }).toBe(9);
  const played = await page.evaluate(() =>
    window.__media.filter((m) => m.type === "playing").map((m) => m.src.split("/").pop()),
  );
  expect(played.slice(-3)).toEqual(["PLATFORM.mp4", "SIX.mp4", "COME.mp4"]);
  await expect(alert.locator(".isl-card")).toHaveCount(0);
});

test("replay and slower speed restart the signs", async ({ page }) => {
  await alertFor(page, "train number 12627 has been cancelled");
  await expect.poll(() => page.evaluate(() => window.__media.filter((m) => m.type === "playing").length)).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Slower" }).click();
  await expect(page.getByRole("button", { name: "Normal speed" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => (document.querySelector("video.on") as HTMLVideoElement)?.playbackRate)).toBe(0.75);
  await expect(page.locator("video.on")).toHaveAttribute("src", "/isl/TRAIN.mp4");
});
