export type Mic = { stop: () => Promise<void>; sampleRate: number };

// What the worklet did to the chunk: the boost applied and the raw peak (0..1).
export type ChunkInfo = { gain: number; peak: number };

// Must be called from the "Start listening" tap: Safari only starts an
// AudioContext inside a user gesture, so it is created before any await.
export async function startMic(onChunk: (pcm: Int16Array, info: ChunkInfo) => void): Promise<Mic> {
  if (!window.isSecureContext) throw new DOMException("Not a secure context", "SecurityError");

  const context = new AudioContext();
  let stream: MediaStream;
  try {
    // Echo cancellation and noise suppression are tuned for a voice near the
    // phone and can remove a distant loudspeaker announcement.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
  } catch (error) {
    await context.close();
    throw error;
  }

  await context.audioWorklet.addModule("/pcm-worklet.js");
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, "pcm-encoder");
  node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer } & ChunkInfo>) =>
    onChunk(new Int16Array(e.data.pcm), { gain: e.data.gain, peak: e.data.peak });
  // The node outputs silence; connecting it to the destination keeps every
  // browser pulling audio through it.
  source.connect(node).connect(context.destination);
  await context.resume();

  return {
    sampleRate: context.sampleRate,
    stop: async () => {
      stream.getTracks().forEach((t) => t.stop());
      source.disconnect();
      node.disconnect();
      await context.close();
    },
  };
}

export function micErrorMessage(error: unknown): string {
  switch ((error as Error).name) {
    case "NotAllowedError":
      return "Microphone access is blocked. Allow the microphone for this site in your browser settings, then tap Start listening again.";
    case "SecurityError":
      return "The microphone only works on a secure (https) page. Open the app with its https address.";
    case "NotFoundError":
      return "No microphone was found on this device.";
    case "NotReadableError":
      return "The microphone is being used by another app. Close that app and try again.";
    default:
      return "The microphone could not be started. Reload the page and try again.";
  }
}

// 0..1, scaled so that normal speech fills most of the meter.
export function audioLevel(pcm: Int16Array): number {
  let sum = 0;
  for (const s of pcm) sum += s * s;
  const rms = Math.sqrt(sum / pcm.length) / 32768;
  return Math.min(1, rms * 4);
}
