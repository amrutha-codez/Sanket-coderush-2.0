import { connection } from "next/server";

// The token is only checked when the WebSocket opens, so it can be short-lived.
const TTL_SECONDS = 60;

export async function GET() {
  // Never prerender: every request needs a fresh token.
  await connection();
  try {
    const res = await fetch("https://api.deepgram.com/v1/auth/grant", {
      method: "POST",
      headers: {
        Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl_seconds: TTL_SECONDS }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`Deepgram token grant failed: ${res.status}`);
      return Response.json({ error: "Speech service unavailable." }, { status: 502 });
    }
    const { access_token, expires_in } = await res.json();
    return Response.json(
      { token: access_token, expiresIn: expires_in },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Deepgram token grant failed:", error);
    return Response.json({ error: "Speech service unavailable." }, { status: 502 });
  }
}
