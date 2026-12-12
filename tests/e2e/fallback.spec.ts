import { expect, test, type Page } from "@playwright/test";
import { installFakeDeepgram } from "./fake-deepgram";

const TELUGU = "రైలు నంబర్ ఒకటి రెండు ఆరు రెండు ఏడు ఆరో నంబర్ ప్లాట్ఫామ్పై ఉన్నది";

// Mocks the model fallback route and records what the page sends to it.
async function mockExtract(page: Page, reply: { status: number; json: unknown }) {
  const calls: unknown[] = [];
  await page.route("**/api/extract", async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: reply.status, json: reply.json });
  });
  return calls;
}

async function listen(page: Page) {
  await installFakeDeepgram(page);
  await page.goto("/");
  await page.getByLabel("Your train number").fill("12627");
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/Listening for train 12627/);
}

async function say(page: Page, text: string) {
  await page.evaluate((t) => {
    window.__say(t, true);
    window.__utteranceEnd();
  }, text);
}

const event = (fields: Record<string, unknown>) => ({
  event: { trainNumber: "12627", source: "llm", transcript: "", ...fields },
});

test("a Telugu announcement is read by the model and alerts with signs", async ({ page }) => {
  const calls = await mockExtract(page, { status: 200, json: event({ type: "on_platform", platform: 6 }) });
  await listen(page);
  await say(page, TELUGU);

  const alert = page.getByTestId("alert");
  await expect(alert.locator(".alert-event")).toHaveText("The train has arrived on platform 6");
  await expect(page.getByTestId("gloss")).toHaveText("train12627platform6arrive");
  expect(calls).toEqual([{ transcript: TELUGU, trainNumber: "12627" }]);
});

test("unclear wording for the train asks the model", async ({ page }) => {
  const calls = await mockExtract(page, { status: 200, json: event({ type: "arriving", platform: 4 }) });
  await listen(page);
  await say(page, "train 12627 shall be pulling into platform four shortly");

  await expect(page.getByTestId("alert").locator(".alert-event")).toHaveText("The train is arriving on platform 4");
  expect(calls).toHaveLength(1);
});

test("an English announcement for another train never asks the model", async ({ page }) => {
  const calls = await mockExtract(page, { status: 200, json: event({ type: "cancelled" }) });
  await listen(page);
  await say(page, "train number 12951 mumbai rajdhani has been cancelled");

  await page.waitForTimeout(500);
  expect(calls).toHaveLength(0);
  await expect(page.getByTestId("alert")).toHaveCount(0);
});

test("if the model fails, the alert shows what was heard and signs the train number", async ({ page }) => {
  await mockExtract(page, { status: 502, json: { error: "Extraction service unavailable." } });
  await listen(page);
  await say(page, "train 12627 shall be pulling into platform four shortly");

  const alert = page.getByTestId("alert");
  await expect(alert.locator(".alert-transcript")).toContainText("pulling into platform four");
  await expect(page.getByTestId("gloss")).toHaveText("train12627");
});

test("a Telugu announcement the model says is not about this train shows nothing", async ({ page }) => {
  await mockExtract(page, { status: 200, json: { event: null } });
  await listen(page);
  await say(page, TELUGU);

  await page.waitForTimeout(500);
  await expect(page.getByTestId("alert")).toHaveCount(0);
});
