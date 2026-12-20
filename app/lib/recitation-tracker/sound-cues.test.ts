import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  playMemorizationCue,
  primeMemorizationCueAudio,
  resetMemorizationCueAudioForTest,
} from "./sound-cues";

describe("memorization sound-cues", () => {
  const originalAudioContext = globalThis.AudioContext;

  beforeEach(() => {
    resetMemorizationCueAudioForTest();
  });

  afterEach(() => {
    globalThis.AudioContext = originalAudioContext;
    resetMemorizationCueAudioForTest();
    vi.restoreAllMocks();
  });

  it("is a safe no-op when AudioContext is unavailable", () => {
    // @ts-expect-error simulating environment without Web Audio
    delete globalThis.AudioContext;

    expect(() => primeMemorizationCueAudio()).not.toThrow();
    expect(() => playMemorizationCue("start")).not.toThrow();
    expect(() => playMemorizationCue("stop")).not.toThrow();
  });

  it("primes and schedules two-tone sine chimes for start and stop without throwing", () => {
    const startCalls: number[] = [];
    const stopCalls: number[] = [];
    const freqValues: number[] = [];
    const resume = vi.fn().mockResolvedValue(undefined);

    class FakeAudioContext {
      state = "suspended";
      currentTime = 1.5;
      destination = {};
      resume = resume;
      createOscillator = vi.fn(() => ({
        type: "sine",
        frequency: {
          setValueAtTime: (freq: number) => freqValues.push(freq),
        },
        connect: vi.fn(),
        start: (t: number) => startCalls.push(t),
        stop: (t: number) => stopCalls.push(t),
      }));
      createGain = vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }));
    }

    globalThis.AudioContext =
      FakeAudioContext as unknown as typeof AudioContext;

    primeMemorizationCueAudio();
    expect(resume).toHaveBeenCalledTimes(1);

    // Once active, start and stop each schedule 2 clean sine tones.
    const ctx = new FakeAudioContext();
    ctx.state = "running";
    resetMemorizationCueAudioForTest();
    globalThis.AudioContext = class {
      constructor() {
        return ctx;
      }
    } as unknown as typeof AudioContext;

    playMemorizationCue("start");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
    expect(freqValues).toEqual([392, 523.25]);
    expect(startCalls).toHaveLength(2);
    expect(stopCalls).toHaveLength(2);

    playMemorizationCue("stop");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4);
    expect(freqValues.slice(2)).toEqual([493.88, 392]);
  });

  it("plays gentle mistake, corrected, and hint cues with cooldown debouncing", () => {
    vi.useFakeTimers();
    const peakGains: number[] = [];
    const freqValues: number[] = [];

    class FakeAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator = vi.fn(() => ({
        type: "sine",
        frequency: {
          setValueAtTime: (freq: number) => freqValues.push(freq),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      }));
      createGain = vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: (gain: number) => peakGains.push(gain),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }));
    }

    const ctx = new FakeAudioContext();
    globalThis.AudioContext = class {
      constructor() {
        return ctx;
      }
    } as unknown as typeof AudioContext;

    playMemorizationCue("mistake");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
    // Repeated mistake within cooldown window is suppressed.
    vi.advanceTimersByTime(400);
    playMemorizationCue("mistake");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
    // After cooldown expires, mistake plays again.
    vi.advanceTimersByTime(600);
    playMemorizationCue("mistake");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4);

    playMemorizationCue("corrected");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(6);

    playMemorizationCue("hint");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(7);

    // Every cue stays ultra-gentle (peak gain <= 0.1).
    expect(peakGains.every((g) => g > 0 && g <= 0.1)).toBe(true);
    expect(freqValues.slice(4)).toEqual([440, 587.33, 493.88]);

    vi.useRealTimers();
  });
});
