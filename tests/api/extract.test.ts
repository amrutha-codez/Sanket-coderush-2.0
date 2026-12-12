import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/extract/route";

const KEY = "bedrock-api-key-test-secret";
const TRANSCRIPT = "the 12627 karnataka express shall be pulling into platform six shortly";

const post = (body: unknown) =>
  POST(new Request("http://localhost/api/extract", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

const modelReplies = (content: string, status = 200) =>
  vi.fn(async () => Response.json({ choices: [{ message: { content } }] }, { status }));

beforeEach(() => {
  vi.stubEnv("AWS_REGION", "ap-south-1");
  vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", KEY);
  vi.stubEnv("BEDROCK_MODEL_ID", "qwen.qwen3-coder-30b-a3b-instruct");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/extract", () => {
  it("T2.1 returns a schema-valid event from the model", async () => {
    const fetchMock = modelReplies('{"trains":[{"trainNumber":"12627","type":"arriving","platform":6,"delayMinutes":null}]}');
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ transcript: TRANSCRIPT, trainNumber: "12627" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      event: { trainNumber: "12627", type: "arriving", platform: 6, source: "llm", transcript: TRANSCRIPT },
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://bedrock-mantle.ap-south-1.api.aws/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("qwen.qwen3-coder-30b-a3b-instruct");
    expect(body.temperature).toBe(0);
    expect(body.messages[0].content).toContain(TRANSCRIPT);
  });

  it("returns event null when the model hears only another train", async () => {
    vi.stubGlobal("fetch", modelReplies('{"trains":[{"trainNumber":"12951","type":"cancelled","platform":null,"delayMinutes":null}]}'));
    const res = await post({ transcript: TRANSCRIPT, trainNumber: "12627" });
    expect(await res.json()).toEqual({ event: null });
  });

  it("T2.2 malformed model JSON returns 502 with an error body", async () => {
    vi.stubGlobal("fetch", modelReplies("Sure! The train is arriving."));
    const res = await post({ transcript: TRANSCRIPT, trainNumber: "12627" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Model reply is not JSON" });
  });

  it("T2.3 a platform the transcript does not contain is rejected with 422", async () => {
    vi.stubGlobal("fetch", modelReplies('{"trains":[{"trainNumber":"12627","type":"arriving","platform":9,"delayMinutes":null}]}'));
    const res = await post({ transcript: TRANSCRIPT, trainNumber: "12627" });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "Platform not in the transcript" });
  });

  it("T2.4 missing, malformed or oversized bodies return 400 without calling the model", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const body of [{}, { transcript: TRANSCRIPT }, { transcript: TRANSCRIPT, trainNumber: "126" }, { transcript: "x".repeat(2001), trainNumber: "12627" }, "{not json"]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Bedrock errors and network failures return 502 without leaking the key", async () => {
    vi.stubGlobal("fetch", modelReplies("", 403));
    let res = await post({ transcript: TRANSCRIPT, trainNumber: "12627" });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain(KEY);

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new DOMException("timed out", "TimeoutError"))));
    res = await post({ transcript: TRANSCRIPT, trainNumber: "12627" });
    expect(res.status).toBe(502);
  });
});
