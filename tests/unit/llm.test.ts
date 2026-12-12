import { describe, expect, it } from "vitest";
import { buildPrompt, readModelAnswer } from "@/lib/pipeline/llm";
import { rulesCanRead } from "@/lib/pipeline/numbers";

type Train = { trainNumber: string | null; type: string | null; platform: number | null; delayMinutes: number | null };
const reply = (...trains: Partial<Train>[]) =>
  JSON.stringify({
    trains: trains.map((t) => ({ trainNumber: "12627", type: "arriving", platform: 6, delayMinutes: null, ...t })),
  });

const ENGLISH = "the 12627 karnataka express shall be pulling into platform six shortly";
const TELUGU = "రైలు నంబర్ ఒకటి రెండు ఆరు రెండు ఏడు ఆరో నంబర్ ప్లాట్ఫామ్పై వస్తుంది";

describe("rulesCanRead", () => {
  it("is true for English and Hindi, false for other scripts", () => {
    expect(rulesCanRead(ENGLISH)).toBe(true);
    expect(rulesCanRead("गाड़ी संख्या 12627 प्लेटफार्म 6 पर आ रही है।")).toBe(true);
    expect(rulesCanRead(TELUGU)).toBe(false);
    expect(rulesCanRead("ರೈಲು ಸಂಖ್ಯೆ ಒಂದು")).toBe(false);
  });
});

describe("readModelAnswer", () => {
  it("T2.1 a valid answer becomes an llm event for the passenger's train", () => {
    expect(readModelAnswer(reply({}), ENGLISH, "12627")).toEqual({
      ok: true,
      event: { trainNumber: "12627", type: "arriving", platform: 6, delayMinutes: undefined, source: "llm", transcript: ENGLISH },
    });
    // Code fences or text around the JSON are tolerated.
    expect(readModelAnswer("```json\n" + reply({}) + "\n```", ENGLISH, "12627").ok).toBe(true);
  });

  it("picks the passenger's train out of several", () => {
    const two = "train 12951 is cancelled and train 12627 will depart from platform 3";
    const result = readModelAnswer(
      reply({ trainNumber: "12951", type: "cancelled", platform: null }, { type: "departing", platform: 3 }),
      two,
      "12627",
    );
    expect(result).toMatchObject({ ok: true, event: { type: "departing", platform: 3 } });
  });

  it("another train, an unheard number or no event type: no event", () => {
    expect(readModelAnswer(reply({ trainNumber: "12951" }), TELUGU, "12627")).toEqual({ ok: true, event: null });
    expect(readModelAnswer(reply({ trainNumber: null }), TELUGU, "12627")).toEqual({ ok: true, event: null });
    expect(readModelAnswer(reply({ type: null }), ENGLISH, "12627")).toEqual({ ok: true, event: null });
    expect(readModelAnswer(JSON.stringify({ trains: [] }), ENGLISH, "12627")).toEqual({ ok: true, event: null });
  });

  it("one misheard digit still matches, as with the rules", () => {
    expect(readModelAnswer(reply({ trainNumber: "12687" }), TELUGU, "12627")).toMatchObject({ ok: true, event: { type: "arriving" } });
  });

  it("T2.2 malformed or wrongly shaped replies are invalid", () => {
    expect(readModelAnswer("I think it is arriving", ENGLISH, "12627")).toMatchObject({ ok: false, invalid: true });
    expect(readModelAnswer("{not json", ENGLISH, "12627")).toMatchObject({ ok: false, invalid: true });
    expect(readModelAnswer(reply({ type: "boarding" }), ENGLISH, "12627")).toMatchObject({ ok: false, invalid: true });
    expect(readModelAnswer(reply({ trainNumber: "1262" }), ENGLISH, "12627")).toMatchObject({ ok: false, invalid: true });
    expect(readModelAnswer(JSON.stringify({ aboutTrain: true }), ENGLISH, "12627")).toMatchObject({ ok: false, invalid: true });
  });

  it("T2.3 a train or platform not in a readable transcript is rejected", () => {
    // Garbled number, model invents the passenger's train: rules cannot find it.
    const garbled = "गाड़ी संख्या एक same चार एक same platform क्रमांक नौ पर आ रही है";
    expect(readModelAnswer(reply({ platform: 9 }), garbled, "12627")).toMatchObject({
      ok: false,
      reason: "Train number not in the transcript",
    });
    expect(readModelAnswer(reply({ platform: 9 }), ENGLISH, "12627")).toMatchObject({
      ok: false,
      reason: "Platform not in the transcript",
    });
  });

  it("a script the rules cannot read is trusted for train and platform", () => {
    expect(readModelAnswer(reply({}), TELUGU, "12627")).toMatchObject({ ok: true, event: { platform: 6 } });
  });

  it("delay is kept only for delayed events", () => {
    const late = "train 12627 is running 45 minutes behind";
    expect(readModelAnswer(reply({ type: "delayed", platform: null, delayMinutes: 45 }), late, "12627")).toMatchObject({
      event: { type: "delayed", delayMinutes: 45 },
    });
    expect(readModelAnswer(reply({ delayMinutes: 45 }), ENGLISH, "12627")).toMatchObject({ event: { delayMinutes: undefined } });
  });

  it("the prompt quotes the transcript and does not name the passenger's train", () => {
    const prompt = buildPrompt(ENGLISH);
    expect(prompt).toContain(`"""${ENGLISH}"""`);
    expect(prompt).not.toContain("passenger's train");
  });
});
