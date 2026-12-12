export type StreamStatus = "connecting" | "open" | "reconnecting" | "closed";

export type DeepgramOptions = {
  trainNumber: string;
  trainName?: string;
  onTranscript: (text: string, isFinal: boolean) => void;
  onUtteranceEnd: () => void;
  onStatus: (status: StreamStatus) => void;
  // Every message type Deepgram sends, for the diagnostics view.
  onMessage?: (type: string) => void;
  getToken?: () => Promise<string>;
  WebSocketImpl?: typeof WebSocket;
};

type DeepgramMessage =
  | { type: "Results"; is_final: boolean; channel: { alternatives: { transcript: string }[] } }
  | { type: "UtteranceEnd" }
  | { type: "Metadata" };

const MAX_BACKOFF_MS = 10_000;

export function deepgramUrl(trainNumber: string, trainName?: string): string {
  const params = new URLSearchParams({
    model: "nova-3",
    language: "hi",
    encoding: "linear16",
    sample_rate: "16000",
    channels: "1",
    numerals: "true",
    interim_results: "true",
    endpointing: "100",
    utterance_end_ms: "1000",
  });
  params.append("keyterm", trainNumber);
  if (trainName) params.append("keyterm", trainName);
  return `wss://api.deepgram.com/v1/listen?${params}`;
}

async function fetchToken(): Promise<string> {
  const res = await fetch("/api/deepgram-token", { cache: "no-store" });
  if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
  return (await res.json()).token;
}

// Live transcription with automatic reconnect. Each (re)connect fetches a new
// token, because a token is only valid for opening a connection.
export function connectDeepgram(options: DeepgramOptions) {
  const { getToken = fetchToken, WebSocketImpl = WebSocket } = options;
  const url = deepgramUrl(options.trainNumber, options.trainName);
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const retry = () => {
    if (stopped) return;
    options.onStatus("reconnecting");
    const delay = Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS);
    attempt++;
    retryTimer = setTimeout(open, delay);
  };

  async function open() {
    let token: string;
    try {
      token = await getToken();
    } catch {
      retry();
      return;
    }
    if (stopped) return;

    const ws = new WebSocketImpl(url, ["bearer", token]);
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      options.onStatus("open");
    };
    ws.onmessage = (event: MessageEvent<string>) => {
      const message: DeepgramMessage = JSON.parse(event.data);
      options.onMessage?.(message.type);
      if (message.type === "Results") {
        const text = message.channel.alternatives[0]?.transcript ?? "";
        if (text) options.onTranscript(text, message.is_final);
      } else if (message.type === "UtteranceEnd") {
        options.onUtteranceEnd();
      }
    };
    ws.onclose = () => {
      socket = null;
      // An announcement cut off by the disconnect is finished with what was heard.
      options.onUtteranceEnd();
      retry();
    };
  }

  options.onStatus("connecting");
  void open();

  return {
    send(pcm: Int16Array) {
      if (socket?.readyState === WebSocketImpl.OPEN) socket.send(pcm);
    },
    close() {
      stopped = true;
      clearTimeout(retryTimer);
      if (socket?.readyState === WebSocketImpl.OPEN) {
        socket.send(JSON.stringify({ type: "CloseStream" }));
      }
      socket?.close();
      socket = null;
      options.onStatus("closed");
    },
  };
}
