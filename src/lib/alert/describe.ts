import type { AnnouncementEvent } from "@/lib/pipeline/types";

export type Words = { en: string; hi: string };

export const ANNOUNCED: Words = { en: "Your train was announced", hi: "आपकी ट्रेन की घोषणा हुई है" };
export const LISTENING: Words = {
  en: "Listening to the full announcement...",
  hi: "पूरी घोषणा सुनी जा रही है...",
};

export function duration(minutes: number): Words {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const en = [];
  const hi = [];
  if (h) {
    en.push(`${h} hour${h > 1 ? "s" : ""}`);
    hi.push(`${h} ${h > 1 ? "घंटे" : "घंटा"}`);
  }
  if (m) {
    en.push(`${m} minute${m > 1 ? "s" : ""}`);
    hi.push(`${m} मिनट`);
  }
  return { en: en.join(" "), hi: hi.join(" ") };
}

// The announcement as one sentence, in English and in Hindi.
export function describeEvent(event: AnnouncementEvent): Words {
  const p = event.platform;
  switch (event.type) {
    case "arriving":
      return p
        ? { en: `The train is arriving on platform ${p}`, hi: `ट्रेन प्लेटफॉर्म ${p} पर आ रही है` }
        : { en: "The train is arriving", hi: "ट्रेन आ रही है" };
    case "departing":
      return p
        ? { en: `The train is departing from platform ${p}`, hi: `ट्रेन प्लेटफॉर्म ${p} से रवाना हो रही है` }
        : { en: "The train is departing", hi: "ट्रेन रवाना हो रही है" };
    case "on_platform":
      return p
        ? { en: `The train has arrived on platform ${p}`, hi: `ट्रेन प्लेटफॉर्म ${p} पर आ चुकी है` }
        : { en: "The train has arrived", hi: "ट्रेन आ चुकी है" };
    case "platform_change":
      return p
        ? { en: `The platform has changed to ${p}`, hi: `प्लेटफॉर्म बदलकर ${p} हो गया है` }
        : { en: "The platform has changed", hi: "प्लेटफॉर्म बदल गया है" };
    case "delayed": {
      if (!event.delayMinutes) return { en: "The train is running late", hi: "ट्रेन देरी से चल रही है" };
      const d = duration(event.delayMinutes);
      return { en: `The train is running ${d.en} late`, hi: `ट्रेन ${d.hi} देरी से चल रही है` };
    }
    case "cancelled":
      return { en: "The train has been cancelled", hi: "ट्रेन रद्द कर दी गई है" };
  }
}
