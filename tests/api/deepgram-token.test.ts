import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

const { GET } = await import("@/app/api/deepgram-token/route");

const KEY = "test-deepgram-key";

beforeEach(() => {
  vi.stubEnv("DEEPGRAM_API_KEY", KEY);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/deepgram-token", () => {
  it("T3.1 returns a short-lived token from the grant endpoint", async () => {
    const fetchMock = vi.fn(async () => Response.json({ access_token: "jwt-123", expires_in: 60 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ token: "jwt-123", expiresIn: 60 });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.deepgram.com/v1/auth/grant");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`);
    expect(JSON.parse(init.body as string)).toEqual({ ttl_seconds: 60 });
  });

  it("returns 502 without leaking the key when Deepgram refuses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ err_code: "FORBIDDEN", err_msg: "Insufficient permissions." }, { status: 403 }),
      ),
    );
    const res = await GET();
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text)).toEqual({ error: "Speech service unavailable." });
  });

  it("returns 502 on a network error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const res = await GET();
    expect(res.status).toBe(502);
  });
});
