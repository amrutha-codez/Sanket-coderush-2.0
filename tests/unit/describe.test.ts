import { describe, expect, it } from "vitest";
import { describeEvent } from "@/lib/alert/describe";
import type { AnnouncementEvent } from "@/lib/pipeline/types";

const base = { trainNumber: "12627", source: "rules", transcript: "" } as const;
const d = (e: Partial<AnnouncementEvent> & Pick<AnnouncementEvent, "type">) => describeEvent({ ...base, ...e });

describe("describeEvent", () => {
  it("describes every event type in English", () => {
    expect(d({ type: "arriving", platform: 6 }).en).toBe("The train is arriving on platform 6");
    expect(d({ type: "arriving" }).en).toBe("The train is arriving");
    expect(d({ type: "departing", platform: 3 }).en).toBe("The train is departing from platform 3");
    expect(d({ type: "on_platform", platform: 1 }).en).toBe("The train has arrived on platform 1");
    expect(d({ type: "platform_change", platform: 5 }).en).toBe("The platform has changed to 5");
    expect(d({ type: "delayed", delayMinutes: 80 }).en).toBe("The train is running 1 hour 20 minutes late");
    expect(d({ type: "delayed", delayMinutes: 120 }).en).toBe("The train is running 2 hours late");
    expect(d({ type: "delayed", delayMinutes: 1 }).en).toBe("The train is running 1 minute late");
    expect(d({ type: "delayed" }).en).toBe("The train is running late");
    expect(d({ type: "cancelled" }).en).toBe("The train has been cancelled");
  });

  it("gives the same announcement in Hindi", () => {
    expect(d({ type: "arriving", platform: 6 }).hi).toBe("ट्रेन प्लेटफॉर्म 6 पर आ रही है");
    expect(d({ type: "departing", platform: 3 }).hi).toBe("ट्रेन प्लेटफॉर्म 3 से रवाना हो रही है");
    expect(d({ type: "on_platform", platform: 1 }).hi).toBe("ट्रेन प्लेटफॉर्म 1 पर आ चुकी है");
    expect(d({ type: "platform_change", platform: 5 }).hi).toBe("प्लेटफॉर्म बदलकर 5 हो गया है");
    expect(d({ type: "delayed", delayMinutes: 80 }).hi).toBe("ट्रेन 1 घंटा 20 मिनट देरी से चल रही है");
    expect(d({ type: "delayed", delayMinutes: 120 }).hi).toBe("ट्रेन 2 घंटे देरी से चल रही है");
    expect(d({ type: "cancelled" }).hi).toBe("ट्रेन रद्द कर दी गई है");
    expect(d({ type: "delayed", delayMinutes: 30, platform: 5 })).toEqual({
      en: "The train is running 30 minutes late and will arrive on platform 5",
      hi: "ट्रेन 30 मिनट देरी से चल रही है और प्लेटफॉर्म 5 पर आएगी",
    });
    expect(d({ type: "delayed", delayMinutes: 600, platform: 2, time: "18:00" })).toEqual({
      en: "The train is running 10 hours late and will arrive on platform 2 at 18:00",
      hi: "ट्रेन 10 घंटे देरी से चल रही है और 18:00 बजे प्लेटफॉर्म 2 पर आएगी",
    });
    expect(d({ type: "departing", platform: 3, time: "3:20" })).toEqual({
      en: "The train will depart from platform 3 at 3:20",
      hi: "ट्रेन 3:20 बजे प्लेटफॉर्म 3 से रवाना होगी",
    });
  });
});
