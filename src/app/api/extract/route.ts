import { z } from "zod";
import { buildPrompt, readModelAnswer } from "@/lib/pipeline/llm";

// Fallback extraction on Amazon Bedrock, used only when the rules cannot settle
// an announcement. Calls an OpenAI-compatible chat model on the bedrock-mantle
// endpoint with an Amazon Bedrock API key (AWS_BEARER_TOKEN_BEDROCK).

const MAX_TRANSCRIPT = 2000;
const TIMEOUT_MS = 4000;

const Body = z.object({
  transcript: z.string().trim().min(1).max(MAX_TRANSCRIPT),
  trainNumber: z.string().regex(/^\d{5}$/),
});

export async function POST(request: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await request.json());
  } catch {
    return Response.json({ error: "Send { transcript, trainNumber } (5 digits)." }, { status: 400 });
  }

  let text: string;
  try {
    const res = await fetch(
      `https://bedrock-mantle.${process.env.AWS_REGION}.api.aws/v1/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.AWS_BEARER_TOKEN_BEDROCK}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.BEDROCK_MODEL_ID,
          messages: [{ role: "user", content: buildPrompt(body.transcript) }],
          max_tokens: 400,
          // Same answer every time for the same announcement.
          temperature: 0,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      },
    );
    if (!res.ok) {
      console.error(`Bedrock extraction failed: ${res.status}`);
      return Response.json({ error: "Extraction service unavailable." }, { status: 502 });
    }
    text = (await res.json()).choices?.[0]?.message?.content ?? "";
  } catch (error) {
    console.error("Bedrock extraction failed:", error);
    return Response.json({ error: "Extraction service unavailable." }, { status: 502 });
  }

  const result = readModelAnswer(text, body.transcript, body.trainNumber);
  if (!result.ok) {
    console.error(`Model answer not used: ${result.reason}`);
    return Response.json({ error: result.reason }, { status: result.invalid ? 502 : 422 });
  }
  return Response.json({ event: result.event });
}
