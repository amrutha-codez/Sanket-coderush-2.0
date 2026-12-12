import { describe, expect, it } from "vitest";
import { ANNOUNCEMENT_MS, createTracker } from "@/lib/pipeline/tracker";

describe("tracker", () => {
  it("matches on interim text once, then extracts from the joined finals", () => {
    const t = createTracker("12627");
    expect(t.update("kind attention please", true)).toBeNull();
    expect(t.update("train number 1 2 6 2 7", false)).toEqual({ by: "number", heard: "12627" });
    expect(t.update("train number 1 2 6 2 7 karnataka express", true)).toBeNull();
    expect(t.update("is arriving on platform number 6", true)).toBeNull();

    const result = t.end();
    expect(result?.transcript).toBe(
      "kind attention please train number 1 2 6 2 7 karnataka express is arriving on platform number 6",
    );
    expect(result?.match).toEqual({ by: "number", heard: "12627" });
    expect(result?.extraction.event).toMatchObject({ type: "arriving", platform: 6 });
    expect(result?.extraction.confident).toBe(true);
  });

  it("reports an utterance about another train without a rules reading, and resets", () => {
    const t = createTracker("12627");
    t.update("train number 12951 is cancelled", true);
    expect(t.end()).toEqual({
      transcript: "train number 12951 is cancelled",
      match: null,
      extraction: { confident: false, event: null },
      done: true,
    });

    expect(t.update("train number 12627 has been cancelled", true)).not.toBeNull();
    expect(t.end()?.extraction.event?.type).toBe("cancelled");
    expect(t.end()).toBeNull();
  });

  it("keeps listening after the train is heard: the event in a later utterance is joined on", () => {
    const t = createTracker("13413");
    t.update("कृपया ध्यान दीजिए गाड़ी संख्या 13413 farakka express मालदा town से चलकर", true);
    const first = t.end(0);
    expect(first).toMatchObject({ match: { heard: "13413" }, extraction: { confident: false }, done: false });

    t.update("लखनऊ होते हुए", true);
    expect(t.end(3000)).toMatchObject({ match: { heard: "13413" }, done: false });

    t.update("कुछ ही समय में platform क्रमांक नौ पर आ रही है", true);
    const third = t.end(6000);
    // The event is clear, but the announcement may go on (here: the English repeat).
    expect(third).toMatchObject({ done: false, extraction: { confident: true, event: { type: "arriving", platform: 9 } } });
    expect(third?.transcript).toContain("13413");
    expect(third?.transcript).toContain("लखनऊ");

    t.update("may i have your attention please train number 1 3 4 1 3 is arriving shortly", true);
    expect(t.end(9000)).toMatchObject({ done: false, extraction: { event: { type: "arriving", platform: 9 } } });

    // A quiet spell closes it: later speech is not joined on.
    expect(t.flush()?.done).toBe(true);
    t.update("platform number nine", true);
    expect(t.end(15000)?.match).toBeNull();
  });

  it("details said after the event are added to it", () => {
    const t = createTracker("12627");
    t.update("train number 1 2 6 2 7 is running late", true);
    expect(t.end(0)?.extraction.event).toMatchObject({ type: "delayed" });
    expect(t.end(0)).toBeNull();
    t.update("by one hour twenty minutes", true);
    expect(t.end(3000)?.extraction.event).toMatchObject({ type: "delayed", delayMinutes: 80 });
  });

  it("flush closes an announcement when no more speech comes", () => {
    const t = createTracker("12627");
    t.update("train number 1 2 6 2 7 karnataka express", true);
    expect(t.end(0)?.done).toBe(false);
    expect(t.flush()).toMatchObject({ done: true, transcript: "train number 1 2 6 2 7 karnataka express" });
    expect(t.flush()).toBeNull();
  });

  it("stops collecting after the announcement window", () => {
    const t = createTracker("12627");
    t.update("train number 1 2 6 2 7", true);
    t.end(0);
    t.update("from bangalore to new delhi", true);
    expect(t.end(ANNOUNCEMENT_MS)).toMatchObject({ done: true, extraction: { confident: false } });
  });

  it("another train's announcement closes the one being collected", () => {
    const t = createTracker("13413");
    t.update("train 13413 farakka express from malda town", true);
    t.end(0);
    t.update("train 12951 is arriving on platform 2", true);
    expect(t.end(2000)).toMatchObject({
      transcript: "train 13413 farakka express from malda town",
      match: { heard: "13413" },
      done: true,
    });
  });

  it("joins recent utterances in a script the rules cannot read", () => {
    const t = createTracker("12727");
    t.update("ప్రయాణికుల దృష్టికి", true);
    expect(t.end(0)?.transcript).toBe("ప్రయాణికుల దృష్టికి");
    t.update("గోదావరి ఎక్స్‌ప్రెస్ ప్లాట్‌ఫారం", true);
    expect(t.end(5000)?.transcript).toBe("ప్రయాణికుల దృష్టికి గోదావరి ఎక్స్‌ప్రెస్ ప్లాట్‌ఫారం");
    t.update("రెండు", true);
    expect(t.end(ANNOUNCEMENT_MS + 1000)?.transcript).toBe("గోదావరి ఎక్స్‌ప్రెస్ ప్లాట్‌ఫారం రెండు");
  });
});
