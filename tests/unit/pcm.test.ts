import { describe, expect, it } from "vitest";
import { PcmEncoder } from "../../public/pcm-worklet.js";

function encodeSine(inputRate: number, hz: number, seconds: number): Int16Array {
  const encoder = new PcmEncoder(inputRate);
  const input = Float32Array.from({ length: inputRate * seconds }, (_, i) =>
    0.5 * Math.sin((2 * Math.PI * hz * i) / inputRate),
  );
  const chunks: Int16Array[] = [];
  for (let i = 0; i < input.length; i += 128) chunks.push(...encoder.push(input.subarray(i, i + 128)));
  const out = new Int16Array(chunks.reduce((n, c) => n + c.length, 0));
  chunks.reduce((offset, c) => (out.set(c, offset), offset + c.length), 0);
  return out;
}

describe("PcmEncoder", () => {
  it("T4.1 converts 48 kHz float input to 16 kHz Int16", () => {
    const out = encodeSine(48000, 440, 1);
    expect(out).toBeInstanceOf(Int16Array);
    expect(out.length).toBe(16000);

    // Output k averages input samples 3k..3k+2, centred on input sample 3k+1.
    let maxError = 0;
    for (let k = 0; k < out.length; k++) {
      const expected = 0.5 * Math.sin((2 * Math.PI * 440 * (3 * k + 1)) / 48000) * 0x7fff;
      maxError = Math.max(maxError, Math.abs(out[k] - expected));
    }
    expect(maxError).toBeLessThan(0.01 * 0x7fff);
  });

  it("emits 50 ms chunks", () => {
    const encoder = new PcmEncoder(48000);
    expect(encoder.push(new Float32Array(2399))).toEqual([]);
    const chunks = encoder.push(new Float32Array(1));
    expect(chunks).toHaveLength(1);
    expect(chunks[0].length).toBe(800);
  });

  it("handles 44.1 kHz input", () => {
    expect(Math.abs(encodeSine(44100, 440, 2).length - 32000)).toBeLessThanOrEqual(800);
  });

  it("clamps out-of-range samples", () => {
    const encoder = new PcmEncoder(16000, 16000, 2);
    const [chunk] = encoder.push(Float32Array.from([2, -2]));
    expect(Array.from(chunk)).toEqual([32767, -32768]);
  });
});
