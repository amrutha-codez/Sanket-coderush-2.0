// Service worker: keeps the app and the ISL clips on the device, so the signs
// play on a weak or missing network. Bump VERSION when the clips are rebuilt.
// The microphone still needs the network: Deepgram and /api/* are never cached.

const VERSION = "sanket-v3";

async function precache() {
  const cache = await caches.open(VERSION);
  const html = await (await fetch("/", { cache: "no-store" })).text();
  const assets = [...html.matchAll(/\/_next\/static\/[^"'\s)]+/g)].map((m) => m[0]);
  const clips = await (await fetch("/isl/isl-manifest.json", { cache: "no-store" })).json();
  await cache.addAll([
    "/",
    "/pcm-worklet.js",
    "/isl/isl-manifest.json",
    "/manifest.webmanifest",
    "/icon-192.png",
    ...new Set(assets),
    ...Object.values(clips.tokens).map((clip) => `/isl/${clip.file}`),
  ]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Media elements ask for byte ranges; Safari only plays video answered with 206.
async function withRange(request, response) {
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.get("range") || "");
  if (!range) return response;
  const body = await response.arrayBuffer();
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), body.byteLength - 1) : body.byteLength - 1;
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "video/mp4",
      "Content-Range": `bytes ${start}-${end}/${body.byteLength}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

async function cacheFirst(request) {
  const cached = await caches.match(request.url);
  if (cached) return request.headers.has("range") ? withRange(request, cached) : cached;
  const response = await fetch(request);
  if (response.status === 200) (await caches.open(VERSION)).put(request.url, response.clone());
  return response;
}

// Pages: the newest version when online, the saved one when offline.
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.status === 200) (await caches.open(VERSION)).put(request.url, response.clone());
    return response;
  } catch (error) {
    return (await caches.match(request.url)) || (await caches.match("/")) || Promise.reject(error);
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/isl/") || url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(event.request));
  } else {
    event.respondWith(networkFirst(event.request));
  }
});
