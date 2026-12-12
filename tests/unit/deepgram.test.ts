import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectDeepgram, deepgramUrl, type StreamStatus } from "@/lib/audio/deepgram";

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(
    public url: string,
    public protocols: string[],
  ) {
    FakeSocket.instances.push(this);
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  serverOpen() {
    this.readyState = 1;
    this.onopen?.();
  }
  serverMessage(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

function setup() {
  const statuses: StreamStatus[] = [];
  const transcripts: [string, boolean][] = [];
  const onUtteranceEnd = vi.fn();
  let n = 0;
  const getToken = vi.fn(async () => `token-${++n}`);
  const stream = connectDeepgram({
    trainNumber: "12627",
    onStatus: (s) => statuses.push(s),
    onTranscript: (text, isFinal) => transcripts.push([text, isFinal]),
    onUtteranceEnd,
    getToken,
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
  });
  return { stream, statuses, transcripts, onUtteranceEnd, getToken };
}

const latest = () => FakeSocket.instances.at(-1)!;

beforeEach(() => {
  FakeSocket.instances = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("deepgram client", () => {
  it("builds the live URL with the train number as a keyterm", () => {
    const url = new URL(deepgramUrl("12627", "Karnataka Express"));
    expect(url.origin + url.pathname).toBe("wss://api.deepgram.com/v1/listen");
    expect(url.searchParams.get("model")).toBe("nova-3");
    expect(url.searchParams.get("language")).toBe("hi");
    expect(url.searchParams.get("sample_rate")).toBe("16000");
    expect(url.searchParams.get("utterance_end_ms")).toBe("1000");
    expect(url.searchParams.getAll("keyterm")).toEqual(["12627", "Karnataka Express"]);
  });

  it("connects with a bearer token and passes transcripts and utterance ends on", async () => {
    const { stream, statuses, transcripts, onUtteranceEnd } = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(latest().protocols).toEqual(["bearer", "token-1"]);

    stream.send(new Int16Array(800));
    expect(latest().sent).toHaveLength(0);
    latest().serverOpen();
    stream.send(new Int16Array(800));
    expect(latest().sent).toHaveLength(1);

    latest().serverMessage({ type: "Metadata" });
    latest().serverMessage({ type: "Results", is_final: false, channel: { alternatives: [{ transcript: "train" }] } });
    latest().serverMessage({ type: "Results", is_final: true, channel: { alternatives: [{ transcript: "" }] } });
    latest().serverMessage({ type: "UtteranceEnd" });
    expect(transcripts).toEqual([["train", false]]);
    expect(onUtteranceEnd).toHaveBeenCalledOnce();
    expect(statuses).toEqual(["connecting", "open"]);
  });

  it("T5.4 reconnects with a new token and backoff after a forced disconnect", async () => {
    const { statuses, getToken, onUtteranceEnd } = setup();
    await vi.advanceTimersByTimeAsync(0);
    latest().serverOpen();

    latest().close();
    expect(statuses.at(-1)).toBe("reconnecting");
    expect(onUtteranceEnd).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(latest().protocols).toEqual(["bearer", "token-2"]);

    // Fails again before opening: the wait doubles.
    latest().close();
    await vi.advanceTimersByTimeAsync(1999);
    expect(FakeSocket.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.instances).toHaveLength(3);

    // Once open again, the backoff resets.
    latest().serverOpen();
    expect(statuses.at(-1)).toBe("open");
    latest().close();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.instances).toHaveLength(4);
    expect(getToken).toHaveBeenCalledTimes(4);
  });

  it("retries when the token request fails", async () => {
    const { getToken, statuses } = setup();
    getToken.mockRejectedValueOnce(new Error("502"));
    await vi.advanceTimersByTimeAsync(0);
    // The first token was already fetched, so the failure hits the reconnect:
    // it waits 1 s, the token request fails, then it waits 2 s more.
    latest().close();
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses.at(-1)).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("does not reconnect after close()", async () => {
    const { stream, statuses } = setup();
    await vi.advanceTimersByTimeAsync(0);
    latest().serverOpen();
    stream.close();
    expect(latest().sent.at(-1)).toBe(JSON.stringify({ type: "CloseStream" }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe("closed");
  });
});
