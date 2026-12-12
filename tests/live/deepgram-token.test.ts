import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
process.loadEnvFile(".env.local");

const { GET } = await import("@/app/api/deepgram-token/route");

const URL =
  "wss://api.deepgram.com/v1/listen?model=nova-3&language=hi&encoding=linear16&sample_rate=16000&channels=1";

function connect(token: string): Promise<WebSocket | null> {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL, ["bearer", token]);
    ws.onopen = () => resolve(ws);
    ws.onclose = () => resolve(null);
  });
}

describe("Deepgram token (live)", () => {
  it("T3.2 token opens a stream, the open stream outlives the token, the expired token is refused", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const { token, expiresIn } = await res.json();
    expect(expiresIn).toBe(60);

    const first = await connect(token);
    expect(first?.readyState).toBe(WebSocket.OPEN);
    const keepAlive = setInterval(() => first?.send(JSON.stringify({ type: "KeepAlive" })), 5000);

    await new Promise((r) => setTimeout(r, (expiresIn + 5) * 1000));
    expect(first?.readyState).toBe(WebSocket.OPEN);
    expect(await connect(token)).toBeNull();

    clearInterval(keepAlive);
    first?.close();
  });
});
