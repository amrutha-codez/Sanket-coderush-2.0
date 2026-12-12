import { describe, expect, it } from "vitest";
import { PcmEncoder } from "../../public/pcm-worklet.js";

function encodeSine(inputRate: number, hz: number, seconds: number, amplitude = 0.5, maxGain = 1): Int16Array {
  const encoder = new PcmEncoder(inputRate, 16000, 800, maxGain);
  const input = Float32Array.from({ length: inputRate * seconds }, (_, i) =>
    amplitude * Math.sin((2 * Math.PI * hz * i) / inputRate),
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

  it("boosts quiet input up to the gain limit, and leaves normal speech alone", () => {
    const peak = (out: Int16Array) => Math.max(...Array.from(out.slice(-4000), Math.abs)) / 0x7fff;
    expect(peak(encodeSine(48000, 440, 2, 0.01, 20))).toBeCloseTo(0.2, 1); // 0.01 x 20
    expect(peak(encodeSine(48000, 440, 2, 0.05, 20))).toBeCloseTo(0.5, 1); // raised to the target
    expect(peak(encodeSine(48000, 440, 2, 0.8, 20))).toBeCloseTo(0.8, 1); // never turned down
    expect(peak(encodeSine(48000, 440, 2, 0.01))).toBeCloseTo(0.01, 2); // off by default
  });
});
