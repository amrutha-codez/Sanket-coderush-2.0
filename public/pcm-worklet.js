// AudioWorklet: mono float audio at the context's sample rate -> 16 kHz
// linear16 PCM, posted to the main thread in 50 ms chunks.

export class PcmEncoder {
  constructor(inputRate, outputRate = 16000, chunkSize = 800) {
    this.ratio = inputRate / outputRate;
    this.chunk = new Int16Array(chunkSize);
    this.filled = 0;
    this.sum = 0;
    this.count = 0;
    this.acc = 0;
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
        const s = Math.max(-1, Math.min(1, this.sum / this.count));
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
    encoder = new PcmEncoder(sampleRate);

    process(inputs) {
      const channel = inputs[0][0];
      if (channel) {
        for (const chunk of this.encoder.push(channel)) {
          this.port.postMessage(chunk.buffer, [chunk.buffer]);
        }
      }
      return true;
    }
  }
  registerProcessor("pcm-encoder", PcmProcessor);
}
