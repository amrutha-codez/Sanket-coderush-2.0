import { expect, test, type Page } from "@playwright/test";

// Live: Deepgram transcribes tests/fixtures/audio/synthetic-en-12627-arriving.wav
// ("Train number 1 2 6 2 7 ... is arriving on platform number 6"), played by the fake mic.
test.setTimeout(60_000);

async function listenFor(page: Page, train: string) {
  await page.goto("/");
  await page.getByLabel("Your train number").fill(train);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(`Listening for train ${train}. Keep this screen open.`, {
    timeout: 10_000,
  });
}

test("T5.1 the transcript of the fake mic audio appears on screen", async ({ page }) => {
  await listenFor(page, "12627");
  await expect(page.getByTestId("heard")).toContainText(/train|platform|attention/i, { timeout: 30_000 });
});

test("T5.2 a matching announcement triggers the alert with the extracted event", async ({ page }) => {
  await listenFor(page, "12627");
  const alert = page.getByTestId("alert");
  await expect(alert).toBeVisible({ timeout: 30_000 });
  await expect(alert).toContainText("Announcement for train 12627");
  await expect(alert.locator(".alert-event")).toHaveText("The train is arriving on platform 6", { timeout: 30_000 });
});

test("T5.3 an announcement for another train does not trigger an alert", async ({ page }) => {
  await listenFor(page, "12951");
  await expect(page.getByTestId("heard")).toContainText(/platform number 6/i, { timeout: 40_000 });
  // Give the utterance end (1 s of silence) and extraction time to happen.
  await page.waitForTimeout(4000);
  await expect(page.getByTestId("alert")).toHaveCount(0);
});
