import { expect, test } from "@playwright/test";
import manifest from "../../public/isl/isl-manifest.json";

test.use({ serviceWorkers: "allow" });

const CLIPS = Object.values(manifest.tokens).map((t) => `/isl/${t.file}`);

async function installed(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The first visit is not controlled by the worker until it claims the page.
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test("T8.1 the service worker caches every clip on first load", async ({ page }) => {
  await installed(page);
  const cached = await page.evaluate(async () => {
    const keys = await (await caches.open("sanket-v3")).keys();
    return keys.map((r) => new URL(r.url).pathname);
  });
  expect(CLIPS.length).toBe(40);
  expect(CLIPS.filter((c) => !cached.includes(c))).toEqual([]);
  expect(cached).toContain("/");
  expect(cached).toContain("/pcm-worklet.js");
  expect(cached.some((p) => p.startsWith("/_next/static/"))).toBe(true);
});

test("T8.2 offline: the app opens and clips play from the cache", async ({ page, context }) => {
  await installed(page);
  await context.setOffline(true);

  await page.reload();
  await expect(page.getByRole("heading", { name: "SANKET" })).toBeVisible();
  // The page's JavaScript runs offline too: the input keeps digits only.
  await page.getByLabel("Your train number").fill("12a34");
  await expect(page.getByLabel("Your train number")).toHaveValue("1234");

  const statuses = await page.evaluate(async (clips) => {
    return Promise.all(clips.map(async (c) => (await fetch(c)).status));
  }, CLIPS);
  expect(statuses.every((s) => s === 200)).toBe(true);

  // A real video element, which asks for byte ranges, plays a clip to the end.
  const played = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const video = document.createElement("video");
        video.muted = true;
        video.onended = () => resolve("ended");
        video.onerror = () => resolve(`error ${video.error?.code}`);
        video.src = "/isl/PLATFORM.mp4";
        document.body.append(video);
        void video.play();
      }),
  );
  expect(played).toBe("ended");
});

test("byte-range requests get a 206 partial response", async ({ page }) => {
  await installed(page);
  const result = await page.evaluate(async () => {
    const res = await fetch("/isl/TRAIN.mp4", { headers: { Range: "bytes=0-99" } });
    return { status: res.status, range: res.headers.get("Content-Range"), size: (await res.arrayBuffer()).byteLength };
  });
  expect(result.status).toBe(206);
  expect(result.range).toMatch(/^bytes 0-99\/\d+$/);
  expect(result.size).toBe(100);
});

test("T8.3 the web app manifest makes the app installable", async ({ page, request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const app = await res.json();
  expect(app).toMatchObject({ name: "SANKET", start_url: "/", display: "standalone" });
  for (const icon of app.icons) {
    const img = await request.get(icon.src);
    expect(img.headers()["content-type"]).toBe("image/png");
  }
  expect(app.icons.map((i: { sizes: string }) => i.sizes)).toEqual(["192x192", "512x512"]);

  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]')).not.toHaveCount(0);

  const sw = await request.get("/sw.js");
  expect(sw.headers()["cache-control"]).toContain("no-cache");
});
