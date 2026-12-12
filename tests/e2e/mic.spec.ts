import { expect, test } from "@playwright/test";

test("fake mic: audio flows through the worklet and stops cleanly", async ({ page }) => {
  await page.goto("/");
  // Not the fixture's train (12627): an alert would cover the listening screen.
  await page.getByLabel("Your train number").fill("12951");
  await page.getByRole("button", { name: "Start listening" }).click();

  // Live Deepgram connection: allow for a slow network.
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/Listening for train 12951/, {
    timeout: 15_000,
  });
  // The fake mic plays the fixture announcement, so the level meter must move.
  await expect
    .poll(() => page.locator("#level").evaluate((m: HTMLMeterElement) => m.value), { timeout: 5000 })
    .toBeGreaterThan(0);

  await page.getByRole("button", { name: "Stop listening" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Not listening.");
});

test("T4.2 mic permission denied shows a clear message", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  await page.goto("/");
  await page.getByLabel("Your train number").fill("12627");
  await page.getByRole("button", { name: "Start listening" }).click();

  await expect(page.locator("p[role=alert]")).toHaveText(/Microphone access is blocked/);
  await expect(page.getByRole("button", { name: "Start listening" })).toBeEnabled();
});

test("an invalid train number is rejected before asking for the mic", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Your train number").fill("126");
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("Enter your 5-digit train number.");
});
