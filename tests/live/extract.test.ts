import { describe, expect, it } from "vitest";
import { extractEvent } from "@/lib/pipeline/extract";
import { matchTrain } from "@/lib/pipeline/match";

process.loadEnvFile(".env.local");
const { POST } = await import("@/app/api/extract/route");

// Announcements the rules cannot settle. The first three are Deepgram transcripts of
// recordings in train_announcement_audio/ (SCR Telugu, Kannada); expected values are
// the team's reading of them.
const CASES = [
  {
    name: "Telugu SCR recording, 12727",
    train: "12727",
    expected: { type: "on_platform", platform: 2 },
    transcript:
      "దయచేసి వినండి రైలు నంబర్ ఒకటి రెండు నీడు రెండు నీడు విశాఖపట్నం హైదరాబాద్ టెకన్ నాంపల్లి గోదావరి సూపర్ఫాస్ట్ ఎక్స్ప్రెస్ రెండో నంబర్ ప్లాట్ఫామ్పై ఉన్నది ట్రైన్ నంబర్ వన్ టూ సెవెన్ టూ సెవెన్ విశాఖపట్నం హైదరాబాద్ టెకండ్ నాంపల్లి గోదావరి సూపర్ఫాస్ట్ ఎక్స్ప్రెస్ ఈస్ ఆన్ ప్లాట్ఫామ్ నెంబర్ టూ గాడి సంఖ్య ఏక్ దో సాదో సాద్ విశాఖపట్నం हैदराबाद टेकन नाम पल्ली गोदावरी superfast express platform क्रमांक दो पर खड़ी है",
  },
  {
    name: "Telugu SCR recording, 20677",
    train: "20677",
    expected: { type: "on_platform", platform: 1 },
    transcript:
      "దయచేసి వినండి రైలు నంబర్ రెండు సున్నా ఆరు ఏడు ఏడు డాక్టర్ ఎంజీఆర్ చెన్నై సెంట్రల్ విజయవాడ వందే భారత్ వందే భారత్ ఒకటో నంబర్ ప్లాట్ఫామ్పై ఉన్నది ట్రైన్ నంబర్ టు జీరో సిక్స్ సెవెన్ సెవెన్ డాక్టర్ ఎంజీఆర్ చెన్నై సెంట్రల్ విజయవాడ వందే భారత్ వందే భారత్ ఈజ్ఆర్ ప్లాట్ఫామ్ నెంబర్ వన్ గాడి సంఖ్య దూ శూన్య చే సాత్ सात doctor एम जी आर चेन्नई central विजयवाड़ा वंदे भारत वंदे भारत platform क्रमांक एक पर खड़ी है",
  },
  {
    name: "Kannada recording, 12628 cancelled",
    train: "12628",
    expected: { type: "cancelled" },
    transcript: "ರೈಲು ಸಂಖ್ಯೆ ಒಂದು ಎರಡು ಆರು ಎರಡು ಎಂಟು ಅನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ",
  },
  {
    name: "English, unusual wording",
    train: "12627",
    expected: { type: "arriving", platform: 4 },
    transcript: "the karnataka express number 12627 shall be pulling into platform four in a few minutes",
  },
  {
    name: "English, delay without a delay word",
    train: "12951",
    expected: { type: "delayed", delayMinutes: 30 },
    transcript: "train number 12951 mumbai rajdhani will be held up for about half an hour",
  },
];

async function extract(transcript: string, trainNumber: string) {
  const res = await POST(
    new Request("http://localhost/api/extract", { method: "POST", body: JSON.stringify({ transcript, trainNumber }) }),
  );
  return { status: res.status, body: await res.json() };
}

describe("POST /api/extract (live Bedrock)", () => {
  for (const c of CASES) {
    it(`T2.5 ${c.name}`, async () => {
      // Only a real fallback case: the rules either cannot match or cannot settle it.
      const rulesSettle = matchTrain(c.transcript, c.train) && extractEvent(c.transcript, c.train).confident;
      expect(rulesSettle).toBeFalsy();

      const { status, body } = await extract(c.transcript, c.train);
      expect(status).toBe(200);
      expect(body.event).toMatchObject({ trainNumber: c.train, source: "llm", ...c.expected });
    });
  }

  // No false alerts: the same announcements asked about other trains. The model
  // is never told the passenger's train, so it cannot be talked into a "yes".
  for (const [i, other] of [[0, "12628"], [0, "20677"], [1, "12727"], [2, "12627"], [2, "22691"]] as const) {
    it(`no event for another train: ${CASES[i].name} asked about ${other}`, async () => {
      const { status, body } = await extract(CASES[i].transcript, other);
      expect(status).toBe(200);
      expect(body.event).toBeNull();
    });
  }
});
