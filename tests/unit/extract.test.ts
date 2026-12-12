import { describe, expect, it } from "vitest";
import { extractEvent } from "@/lib/pipeline/extract";
import { matchTrain } from "@/lib/pipeline/match";
import type { EventType } from "@/lib/pipeline/types";
import fixtures from "../fixtures/transcripts.json";

function extract(transcript: string, train = "12627") {
  const { confident, event } = extractEvent(transcript, train);
  return { confident, type: event?.type, platform: event?.platform, delay: event?.delayMinutes };
}

describe("extractEvent", () => {
  it("T1.10 each event type from its English template", () => {
    const cases: [string, EventType][] = [
      ["Train number 12627 is arriving on platform number 6", "arriving"],
      ["Train number 12627 is ready to depart from platform number 6", "departing"],
      ["Train number 12627 is standing on platform number 6", "on_platform"],
      ["Train number 12627 will now arrive on platform number 6 instead of platform number 4", "platform_change"],
      ["Train number 12627 is running late by 20 minutes", "delayed"],
      ["Train number 12627 has been cancelled", "cancelled"],
    ];
    for (const [text, type] of cases) expect(extract(text).type, text).toBe(type);
  });

  it("T1.11 each event type from its Hindi template", () => {
    const cases: [string, EventType][] = [
      ["गाड़ी संख्या 12627 प्लेटफार्म संख्या 6 पर आ रही है", "arriving"],
      ["गाड़ी संख्या 12627 प्लेटफार्म संख्या 6 से जाने के लिए तैयार है", "departing"],
      ["गाड़ी संख्या 12627 प्लेटफार्म संख्या 6 पर खड़ी है", "on_platform"],
      ["गाड़ी संख्या 12627 अब प्लेटफार्म संख्या 4 के स्थान पर प्लेटफार्म संख्या 6 पर आएगी", "platform_change"],
      ["गाड़ी संख्या 12627 20 मिनट की देरी से चल रही है", "delayed"],
      ["गाड़ी संख्या 12627 रद्द कर दी गई है", "cancelled"],
    ];
    for (const [text, type] of cases) expect(extract(text).type, text).toBe(type);
  });

  it("everyday wordings for arriving", () => {
    expect(extract("Train 12627 will come on platform 6")).toMatchObject({ type: "arriving", platform: 6 });
    expect(extract("Train 12627 is reaching platform number 3")).toMatchObject({ type: "arriving", platform: 3 });
    expect(extract("गाड़ी 12627 प्लेटफार्म 2 पर पहुंचेगी")).toMatchObject({ type: "arriving", platform: 2 });
    expect(extract("Train 12627 ab platform 4 par pahunchegi")).toMatchObject({ type: "arriving", platform: 4 });
    // "has reached" style phrasing that means it is already there stays on_platform.
    expect(extract("गाड़ी 12627 प्लेटफार्म 2 पर पहुंच चुकी है").type).toBe("on_platform");
  });

  it("platform number said right after the train number, Hindi order", () => {
    expect(extract("गाड़ी संख्या 12627 छह नंबर प्लेटफार्म पर आ रही है")).toMatchObject({ type: "arriving", platform: 6 });
    expect(extract("गाड़ी संख्या एक दो छह दो सात दो नंबर प्लेटफार्म पर खड़ी है")).toMatchObject({ type: "on_platform", platform: 2 });
  });

  it("arrived is not arriving, in English and Hindi", () => {
    expect(extract("Train 12627 arrived on platform number 2")).toMatchObject({ type: "on_platform", platform: 2 });
    expect(extract("Train 12627 has reached platform 5")).toMatchObject({ type: "on_platform", platform: 5 });
    expect(extract("train number 12627 is now on platform 3")).toMatchObject({ type: "on_platform", platform: 3 });
    expect(extract("गाड़ी संख्या 12627 प्लेटफॉर्म क्रमांक दो पर आ गई है")).toMatchObject({ type: "on_platform", platform: 2 });
    expect(extract("गाड़ी संख्या 12627 प्लेटफॉर्म क्रमांक चार पर पहुँच गई है")).toMatchObject({ type: "on_platform", platform: 4 });
    expect(extract("Train 12627 will arrive on platform 2")).toMatchObject({ type: "arriving", platform: 2 });
    // A whole announcement, Hindi then English, read at once.
    expect(
      extract(
        "कृपया ध्यान दें गाड़ी संख्या 12627 कर्नाटक एक्सप्रेस प्लेटफॉर्म क्रमांक दो पर आ चुकी है may i have your attention please train number 12627 karnataka express has arrived on platform number 2",
      ),
    ).toMatchObject({ type: "on_platform", platform: 2 });
  });

  it("T1.12 platform number, including number words and the new platform on a change", () => {
    expect(extract("Train 12627 arriving on platform number six").platform).toBe(6);
    expect(extract("Train 12627 arriving on PF 3").platform).toBe(3);
    expect(extract("Train 12627 platform changed from platform 3 to platform 6").platform).toBe(6);
    expect(extract("गाड़ी 12627 प्लेटफार्म 3 से प्लेटफार्म 6 पर बदल दी गई है").platform).toBe(6);
  });

  it("T1.13 delay minutes", () => {
    expect(extract("Train 12627 is delayed by one hour twenty minutes").delay).toBe(80);
    expect(extract("Train 12627 is late by 1 hr 15 min").delay).toBe(75);
    expect(extract("Train 12627 is running late by half an hour").delay).toBe(30);
    expect(extract("गाड़ी 12627 डेढ़ घंटा देरी से चल रही है").delay).toBe(90);
    expect(extract("Train 12627 is running late").delay).toBeUndefined();
  });

  it("clock times are the announced time, not a delay (team recordings)", () => {
    // Hindi-English(Delay): 30 minutes late, expected at 8:00 on platform 7.
    const gomti = extractEvent(
      "कृपया ध्यान दीजिए गाड़ी संख्या एक दो चार एक नौ गोमती express लखनऊ से चलकर इटाला junction के रास्ते new दिल्ली को जाने वाली अपने निर्धारण समय से तीस minute की देरी से चल रही है इसके यहां आठ बजे पर platform प्रमाण सात पर पहुंचने की संभावना है may i have your train number 1 2 4 1 9 गोमती express is reported running late by 0 minutes it is expected to arrive here at 8 hours on platform number 7",
      "12419",
    ).event;
    expect(gomti).toMatchObject({ type: "delayed", delayMinutes: 30, platform: 7, time: "8:00" });
    // Hindi-English(Delayy): 10 hours late, expected at 18:00 on platform 2.
    const parasnath = extractEvent(
      "train number 1 2 9 4 2 superfast express from आसनसोल to भाव नगर via टुंटला is reported running late by 10 hours it is expected to arrive here at 18 hours on platform number 2",
      "12942",
    ).event;
    expect(parasnath).toMatchObject({ type: "delayed", delayMinutes: 600, platform: 2, time: "18:00" });
    expect(extract("Train 12627 is running 20 minutes late, expected at 18 hours 30 minutes on platform 3")).toMatchObject({
      delay: 20, platform: 3,
    });
    expect(extractEvent("गाड़ी संख्या 12627 दोपहर तीन बजकर बीस minute पर platform number तीन से रवाना होगी", "12627").event).toMatchObject({
      type: "departing", platform: 3, time: "3:20",
    });
    expect(extractEvent("Train 12627 is arriving on platform 6", "12627").event?.time).toBeUndefined();
  });

  it("more delay forms, and the platform of a late train", () => {
    expect(extract("गाड़ी 12627 डेढ़ घंटे देरी से चल रही है").delay).toBe(90);
    expect(extract("गाड़ी 12627 सवा घंटा देरी से चल रही है").delay).toBe(75);
    expect(extract("गाड़ी 12627 ढाई घंटे की देरी से चल रही है").delay).toBe(150);
    expect(extract("गाड़ी 12627 चालीस मिनिट देरी से चल रही है").delay).toBe(40);
    expect(extract("Train 12627 is running one and a half hours late").delay).toBe(90);
    expect(extract("Train 12627 is running about an hour late").delay).toBe(60);
    expect(extract("Train 12627 is running late by 30 minutes and will arrive on platform 5")).toMatchObject({
      type: "delayed", delay: 30, platform: 5,
    });
  });

  it("T1.14 unknown phrasing returns low confidence", () => {
    expect(extract("Train 12627 please keep your luggage with you")).toEqual({
      confident: false,
      type: undefined,
      platform: undefined,
      delay: undefined,
    });
    const noPlatform = extract("Train 12627 platform has been changed");
    expect(noPlatform.type).toBe("platform_change");
    expect(noPlatform.confident).toBe(false);
  });

  it("T1.15 accuracy across transcripts.json is at least 90%, with no false alerts", () => {
    const failures: string[] = [];
    for (const c of fixtures.cases) {
      const match = matchTrain(c.transcript, c.train, c.trainName);
      if (!c.expected) {
        if (match) failures.push(`${c.id}: false alert`);
        continue;
      }
      if (!match) {
        failures.push(`${c.id}: train not matched`);
        continue;
      }
      const got = extract(c.transcript, c.train);
      const want = c.expected as { type: string; platform?: number; delayMinutes?: number };
      if (
        !got.confident ||
        got.type !== want.type ||
        got.platform !== want.platform ||
        got.delay !== want.delayMinutes
      ) {
        failures.push(`${c.id}: got ${JSON.stringify(got)}`);
      }
    }
    const accuracy = 1 - failures.length / fixtures.cases.length;
    expect(fixtures.cases.length).toBeGreaterThanOrEqual(30);
    expect(failures.filter((f) => f.endsWith("false alert")), failures.join("\n")).toEqual([]);
    expect(accuracy, failures.join("\n")).toBeGreaterThanOrEqual(0.9);
  });
});
