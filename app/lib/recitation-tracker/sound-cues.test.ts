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
    expect(freqValues).toEqual([523.25, 659.25]);
    expect(startCalls).toHaveLength(2);
    expect(stopCalls).toHaveLength(2);

    playMemorizationCue("stop");
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4);
    expect(freqValues.slice(2)).toEqual([587.33, 440]);
  });
});
