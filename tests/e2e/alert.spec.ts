import { expect, test, type Page } from "@playwright/test";
import { installFakeDeepgram } from "./fake-deepgram";

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

async function listen(page: Page) {
  await installFakeDeepgram(page);
  await page.goto("/");
  await page.getByLabel("Your train number").fill("12627");
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/Listening for train 12627/);
}

async function announce(page: Page) {
  await page.evaluate(() => window.__say("train number 1 2 6 2 7", false));
}

async function finish(page: Page, text = "train number 1 2 6 2 7 platform changed to platform 6") {
  await page.evaluate((t) => {
    window.__say(t, true);
    window.__utteranceEnd();
  }, text);
}

test("T6.1 flash and large text on match, then the event", async ({ page }) => {
  await listen(page);
  await announce(page);

  const alert = page.getByTestId("alert");
  await expect(alert).toBeVisible();
  await expect(alert.locator(".alert-event")).toHaveText("Your train was announced");
  const flash = alert.locator(".flash");
  await expect(flash).toBeAttached();
  expect(await flash.evaluate((el) => getComputedStyle(el).animationName)).toBe("flash");
  const size = await alert.locator(".alert-event").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(48);
  await expect(page.getByRole("button", { name: "Got it" })).toBeFocused();

  await finish(page);
  await expect(alert.locator(".alert-event")).toHaveText("The platform has changed to 6");
});

test("reduced motion: no flashing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await listen(page);
  await announce(page);
  const flash = page.getByTestId("alert").locator(".flash");
  expect(await flash.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

test.describe("on Android", () => {
  test.use({ userAgent: ANDROID_UA });

  test("T6.2 vibrates on match, then with the event pattern", async ({ page }) => {
    await listen(page);
    await announce(page);
    await finish(page);
    await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The platform has changed to 6");
    expect(await page.evaluate(() => window.__vibrations)).toEqual([
      [600, 150, 600, 150, 600],
      [200, 100, 200, 100, 200],
    ]);
  });

  test("vibrates on every announcement of the train, even with the alert still on screen", async ({ page }) => {
    await listen(page);
    const vibrations = () => page.evaluate(() => window.__vibrations.length);
    await announce(page);
    await finish(page);
    await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The platform has changed to 6");
    expect(await vibrations()).toBe(2);

    // The same announcement again, "Got it" not tapped: the train-heard signal fires again.
    await announce(page);
    expect(await vibrations()).toBe(3);
    await finish(page);
    await page.waitForTimeout(2500);
    // Same event within 2 minutes: no second event pattern, but the details are shown again.
    await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The platform has changed to 6");
    expect(await page.evaluate(() => window.__vibrations)).toEqual([
      [600, 150, 600, 150, 600],
      [200, 100, 200, 100, 200],
      [600, 150, 600, 150, 600],
    ]);

    // A new event for the train: train-heard, then the event's own pattern.
    await announce(page);
    await finish(page, "train number 1 2 6 2 7 has been cancelled");
    await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The train has been cancelled");
    expect((await page.evaluate(() => window.__vibrations)).slice(3)).toEqual([
      [600, 150, 600, 150, 600],
      [800, 200, 800, 200, 800],
    ]);
  });
});

test("vibrates without an Android user agent too (Chrome desktop-site mode)", async ({ page }) => {
  await listen(page);
  await announce(page);
  await finish(page);
  await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The platform has changed to 6");
  expect(await page.evaluate(() => window.__vibrations)).toEqual([
    [600, 150, 600, 150, 600],
    [200, 100, 200, 100, 200],
  ]);
});

for (const [name, viewport] of [
  ["phone 360px", { width: 360, height: 740 }],
  ["laptop 1440px", { width: 1440, height: 900 }],
] as const) {
  test(`T6.3 alert is readable on ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await listen(page);
    await announce(page);
    await finish(page, "train number 1 2 6 2 7 is running late by one hour twenty minutes");
    const alert = page.getByTestId("alert");
    await expect(alert.locator(".alert-event")).toHaveText("The train is running 1 hour 20 minutes late");

    const fits = await page.evaluate(() => {
      const root = document.documentElement;
      const button = document.querySelector(".alert-screen .dismiss")!.getBoundingClientRect();
      return { noSideScroll: root.scrollWidth <= root.clientWidth, buttonOnScreen: button.bottom <= window.innerHeight };
    });
    expect(fits).toEqual({ noSideScroll: true, buttonOnScreen: true });
    await page.screenshot({ path: `test-results/screenshots/alert-${viewport.width}.png` });
  });
}

test("T6.4 Got it returns to the listening screen", async ({ page }) => {
  await listen(page);
  await announce(page);
  await finish(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByTestId("alert")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/Listening for train 12627/);

  // Still listening: the same announcement again within 2 minutes shows its details
  // again (the train-heard alert is up) instead of leaving only "Your train was announced".
  await announce(page);
  await finish(page);
  await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The platform has changed to 6");
  await page.getByRole("button", { name: "Got it" }).click();
  await announce(page);
  await finish(page, "train number 1 2 6 2 7 has been cancelled");
  await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The train has been cancelled");
});

test("keeps listening after the train is heard and signs the full event from a later utterance", async ({ page }) => {
  await listen(page);
  await page.evaluate(() => {
    window.__say("passengers attention please train number 1 2 6 2 7 karnataka express", true);
    window.__utteranceEnd();
  });
  const alert = page.getByTestId("alert");
  await expect(alert.locator(".alert-event")).toHaveText("Your train was announced");
  await expect(alert).toContainText("Listening to the full announcement...");

  await page.evaluate(() => {
    window.__say("has arrived on platform number 2", true);
    window.__utteranceEnd();
  });
  await expect(alert.locator(".alert-event")).toHaveText("The train has arrived on platform 2");
  await expect(page.getByTestId("gloss")).toHaveText("train12627platform 2arrive");
});

test("waits for the whole announcement (3 s pause), then shows it in English and Hindi", async ({ page }) => {
  await listen(page);
  await page.evaluate(() => {
    window.__say("train number 1 2 6 2 7 is running late", true);
    window.__utteranceEnd();
  });
  const alert = page.getByTestId("alert");
  await expect(alert.locator(".alert-event")).toHaveText("Your train was announced");
  await expect(alert.locator(".alert-event-hi")).toHaveText("आपकी ट्रेन की घोषणा हुई है");
  await expect(alert).toContainText("Listening to the full announcement...");

  // Speech again within 3 s: still the same announcement, nothing decided yet.
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    window.__say("by one hour twenty minutes", true);
    window.__utteranceEnd();
  });
  await page.waitForTimeout(1000);
  await expect(alert.locator(".alert-event")).toHaveText("Your train was announced");

  await expect(alert.locator(".alert-event")).toHaveText("The train is running 1 hour 20 minutes late");
  await expect(alert.locator(".alert-event-hi")).toHaveText("ट्रेन 1 घंटा 20 मिनट देरी से चल रही है");
  await expect(alert.locator(".fact")).toContainText(["Train / ट्रेन12627", "Delay / देरी1 hour 20 minutes / 1 घंटा 20 मिनट"]);
  await expect(page.getByTestId("gloss")).toHaveText("train126271hour20minutelate");
  await expect(alert).not.toContainText("Listening to the full announcement...");
});

test("the test button vibrates and flashes", async ({ page }) => {
  await installFakeDeepgram(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Test vibration and flash" }).click();
  expect(await page.evaluate(() => window.__vibrations)).toEqual([[600, 150, 600, 150, 600]]);
  await expect(page.locator(".test-flash")).toBeAttached();
  await expect(page.getByRole("note")).toContainText("Vibration sent");
});

test("a late train shows the delay, the platform and the time, in English and Hindi", async ({ page }) => {
  await listen(page);
  await announce(page);
  await finish(
    page,
    "train number 1 2 6 2 7 is reported running late by 30 minutes it is expected to arrive here at 18 hours on platform number 7",
  );
  const alert = page.getByTestId("alert");
  await expect(alert.locator(".alert-event")).toHaveText(
    "The train is running 30 minutes late and will arrive on platform 7 at 18:00",
  );
  await expect(alert.locator(".alert-event-hi")).toHaveText("ट्रेन 30 मिनट देरी से चल रही है और 18:00 बजे प्लेटफॉर्म 7 पर आएगी");
  await expect(alert.locator(".fact")).toContainText([
    "Train / ट्रेन12627",
    "Platform / प्लेटफॉर्म7",
    "Time / समय18:00",
    "Delay / देरी30 minutes / 30 मिनट",
  ]);
  await expect(page.getByTestId("gloss")).toHaveText("train1262730minutelateplatform7come");
});
