// AudioWorklet: mono float audio at the context's sample rate -> 16 kHz
// linear16 PCM, posted to the main thread in 50 ms chunks.

const TARGET_PEAK = 0.5;
// Peak envelope falls to about half in 1 s of quieter sound (at 16 kHz).
const DECAY = 0.99996;

export class PcmEncoder {
  // maxGain > 1 boosts quiet input: some Android phones deliver a very low
  // level once echo cancellation is off, too quiet for speech recognition.
  constructor(inputRate, outputRate = 16000, chunkSize = 800, maxGain = 1) {
    this.ratio = inputRate / outputRate;
    this.chunk = new Int16Array(chunkSize);
    this.filled = 0;
    this.sum = 0;
    this.count = 0;
    this.acc = 0;
    this.maxGain = maxGain;
    this.peak = 0;
    this.gain = 1;
  }

  // Averages the input samples that fall into each output sample (a simple
  // low-pass filter, so 48 kHz content above 8 kHz does not alias).
  push(input) {
    const chunks = [];
    for (let i = 0; i < input.length; i++) {
      this.sum += input[i];
      this.count++;
      this.acc++;
      if (this.acc >= this.ratio) {
        const raw = this.sum / this.count;
        this.peak = Math.max(Math.abs(raw), this.peak * DECAY);
        this.gain = Math.min(this.maxGain, Math.max(1, TARGET_PEAK / Math.max(this.peak, 1e-4)));
        const s = Math.max(-1, Math.min(1, raw * this.gain));
        this.chunk[this.filled++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        this.acc -= this.ratio;
        this.sum = 0;
        this.count = 0;
        if (this.filled === this.chunk.length) {
          chunks.push(this.chunk);
          this.chunk = new Int16Array(this.chunk.length);
          this.filled = 0;
        }
      }
    }
    return chunks;
  }
}

// Only inside the AudioWorklet scope; skipped when unit tests import the encoder.
if ("registerProcessor" in globalThis) {
  class PcmProcessor extends AudioWorkletProcessor {
    encoder = new PcmEncoder(sampleRate, 16000, 800, 20);

    process(inputs) {
      const channel = inputs[0][0];
      if (channel) {
        for (const chunk of this.encoder.push(channel)) {
          this.port.postMessage({ pcm: chunk.buffer, gain: this.encoder.gain, peak: this.encoder.peak }, [chunk.buffer]);
        }
      }
      return true;
    }
  }
  registerProcessor("pcm-encoder", PcmProcessor);
}
