import { describe, expect, it } from "vitest";
import {
  FastAudioResampler,
  TRACKER_SAMPLE_RATE,
} from "@/app/lib/recitation-tracker/resampler";

describe("FastAudioResampler", () => {
  it("passes 16 kHz audio through untouched with zero copying", () => {
    const resampler = new FastAudioResampler(16_000, TRACKER_SAMPLE_RATE);
    const input = new Float32Array([0.1, -0.2, 0.3, -0.4]);
    const out = resampler.push(input);
    expect(out).toBe(input);
    expect(resampler.flush().length).toBe(0);
  });

  it("downsamples 48 kHz (3:1 integer FIR) to 16 kHz preserving DC and 440 Hz sine phase/amplitude", () => {
    const resampler = new FastAudioResampler(48_000, TRACKER_SAMPLE_RATE);
    const totalIn = 48_000; // 1 second
    const input = new Float32Array(totalIn);
    for (let i = 0; i < totalIn; i++) {
      input[i] = 0.25 + 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48_000);
    }

    const parts: Float32Array[] = [];
    const chunkSize = 768; // ~16 ms at 48 kHz
    for (let off = 0; off < input.length; off += chunkSize) {
      const out = resampler.push(input.subarray(off, off + chunkSize));
      if (out.length > 0) parts.push(out);
    }
    const tail = resampler.flush();
    if (tail.length > 0) parts.push(tail);

    const totalOut = parts.reduce((sum, p) => sum + p.length, 0);
    expect(totalOut).toBeGreaterThanOrEqual(15_990);
    expect(totalOut).toBeLessThanOrEqual(16_010);

    // Sample interior away from filter edges and compare to ideal 16 kHz signal.
    const merged = new Float32Array(totalOut);
    let offset = 0;
    for (const p of parts) {
      merged.set(p, offset);
      offset += p.length;
    }

    let maxErr = 0;
    for (let i = 100; i < 15_900; i++) {
      const expected = 0.25 + 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000);
      const err = Math.abs(merged[i] - expected);
      if (err > maxErr) maxErr = err;
    }
    expect(maxErr).toBeLessThan(0.01);
  });

  it("downsamples 44.1 kHz (polyphase FIR) to 16 kHz with accurate output length and amplitude", () => {
    const resampler = new FastAudioResampler(44_100, TRACKER_SAMPLE_RATE);
    const totalIn = 44_100; // 1 second
    const input = new Float32Array(totalIn);
    for (let i = 0; i < totalIn; i++) {
      input[i] = 0.6 * Math.sin((2 * Math.PI * 300 * i) / 44_100);
    }

    const parts: Float32Array[] = [];
    const chunkSize = 706; // ~16 ms at 44.1 kHz
    for (let off = 0; off < input.length; off += chunkSize) {
      const out = resampler.push(input.subarray(off, off + chunkSize));
      if (out.length > 0) parts.push(out);
    }
    const tail = resampler.flush();
    if (tail.length > 0) parts.push(tail);

    const totalOut = parts.reduce((sum, p) => sum + p.length, 0);
    expect(totalOut).toBeGreaterThanOrEqual(15_980);
    expect(totalOut).toBeLessThanOrEqual(16_020);

    const merged = new Float32Array(totalOut);
    let offset = 0;
    for (const p of parts) {
      merged.set(p, offset);
      offset += p.length;
    }

    let maxErr = 0;
    for (let i = 100; i < 15_900; i++) {
      const expected = 0.6 * Math.sin((2 * Math.PI * 300 * i) / 16_000);
      const err = Math.abs(merged[i] - expected);
      if (err > maxErr) maxErr = err;
    }
    expect(maxErr).toBeLessThan(0.02);
  });
});
