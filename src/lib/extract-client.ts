import type { AnnouncementEvent } from "@/lib/pipeline/types";

// Asks the server's model fallback to read an announcement. Null when the
// model says it is not about this train, or when the service fails: the alert
// then falls back to what the rules know.
export async function extractWithModel(
  transcript: string,
  trainNumber: string,
): Promise<AnnouncementEvent | null> {
  try {
    const res = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript, trainNumber }),
    });
    if (!res.ok) return null;
    return (await res.json()).event ?? null;
  } catch {
    return null;
  }
}
