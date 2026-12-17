import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreparedMicrophone } from "@tilawa/core/web";
import {
  acquirePreparedMicrophoneSync,
  startBatchedMicCapture,
  TRACKER_SAMPLE_RATE,
} from "@/app/lib/recitation-tracker/mic-capture";

function createFakeAudioEnv(options?: {
  throwOnWorkletNode?: boolean;
  sampleRate?: number;
}) {
  const stopTrack = vi.fn();
  const stream = {
    getTracks: () => [{ stop: stopTrack }],
  } as unknown as MediaStream;

  const sourceConnect = vi.fn();
  const sourceDisconnect = vi.fn();
  const muteDisconnect = vi.fn();
  const tapDisconnect = vi.fn();
  const postMessage = vi.fn();
  let portOnMessage: ((ev: MessageEvent<Float32Array>) => void) | null = null;

  const fakeCtx = {
    sampleRate: options?.sampleRate ?? 16000,
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined),
    },
    createMediaStreamSource: vi.fn(() => ({
      connect: sourceConnect,
      disconnect: sourceDisconnect,
    })),
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: muteDisconnect,
    })),
  } as unknown as AudioContext;

  const release = vi.fn();
  const prepared: PreparedMicrophone = {
    context: fakeCtx,
    stream: Promise.resolve(stream),
    release,
  };

  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:mock-worklet"),
    revokeObjectURL: vi.fn(),
  });
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port = {
        postMessage,
        set onmessage(fn: ((ev: MessageEvent<Float32Array>) => void) | null) {
          portOnMessage = fn;
        },
        get onmessage() {
          return portOnMessage;
        },
      };
      constructor() {
        if (options?.throwOnWorkletNode) {
          throw new Error("AudioWorkletNode failed");
        }
      }
      connect = vi.fn(() => ({ connect: vi.fn() }));
      disconnect = tapDisconnect;
    },
  );

  return {
    prepared,
    release,
    stopTrack,
    fakeCtx,
    postMessage,
    sourceConnect,
    sourceDisconnect,
    tapDisconnect,
    muteDisconnect,
    emitChunk: (data: Float32Array) =>
      portOnMessage?.({ data } as MessageEvent<Float32Array>),
  };
}

describe("startBatchedMicCapture", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("releases MediaStream and AudioContext if AudioWorkletNode construction throws after stream resolves", async () => {
    const env = createFakeAudioEnv({ throwOnWorkletNode: true });

    await expect(
      startBatchedMicCapture({
        prepared: env.prepared,
        onChunk: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: "inference-failed" });

    expect(env.release).toHaveBeenCalledTimes(1);
  });

  it("forwards worklet PCM chunks, computes dB level, and flushes/cleans up on stop()", async () => {
    const env = createFakeAudioEnv();
    const onChunk = vi.fn();
    const onLevel = vi.fn();

    const capture = await startBatchedMicCapture({
      prepared: env.prepared,
      onChunk,
      onLevel,
    });

    const pcm = new Float32Array(640).fill(0.5);
    env.emitChunk(pcm);

    expect(onChunk).toHaveBeenCalledWith(pcm, 16000);
    expect(onLevel).toHaveBeenCalledTimes(1);
    expect(onLevel.mock.calls[0][0]).toBeCloseTo(-6.02, 1);

    await capture.stop();
    expect(env.postMessage).toHaveBeenCalledWith("flush");
    expect(env.sourceDisconnect).toHaveBeenCalledTimes(1);
    expect(env.tapDisconnect).toHaveBeenCalledTimes(1);
    expect(env.muteDisconnect).toHaveBeenCalledTimes(1);
    expect(env.stopTrack).toHaveBeenCalledTimes(1);
    expect(env.fakeCtx.close).toHaveBeenCalledTimes(1);
  });

  it("downsamples 48 kHz hardware audio to 16 kHz once before emitting chunks, and gates chunks while paused", async () => {
    const env = createFakeAudioEnv({ sampleRate: 48_000 });
    const chunks: Array<{ len: number; rate: number }> = [];
    const onChunk = vi.fn((samples: Float32Array, rate: number) => {
      chunks.push({ len: samples.length, rate });
    });

    const capture = await startBatchedMicCapture({
      prepared: env.prepared,
      startPaused: true,
      onChunk,
    });
    expect(capture.sampleRate).toBe(TRACKER_SAMPLE_RATE);
    // Audio graph stays disconnected while paused so worklet process() does not steal startup CPU.
    expect(env.sourceConnect).not.toHaveBeenCalled();

    // Chunks emitted while paused are ignored (used during parallel Worker warmup).
    env.emitChunk(new Float32Array(768).fill(0.25));
    expect(onChunk).not.toHaveBeenCalled();

    capture.setPaused(false);
    expect(env.sourceConnect).toHaveBeenCalledTimes(1);
    env.emitChunk(new Float32Array(768).fill(0.25));
    env.emitChunk(new Float32Array(768).fill(0.25));

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const c of chunks) {
      expect(c.rate).toBe(16_000);
    }
    const totalBeforeStop = chunks.reduce((sum, c) => sum + c.len, 0);
    expect(totalBeforeStop).toBeGreaterThan(450);
    expect(totalBeforeStop).toBeLessThanOrEqual(512);

    await capture.stop();
    const totalAfterStop = chunks.reduce((sum, c) => sum + c.len, 0);
    expect(totalAfterStop).toBeGreaterThanOrEqual(505);
  });

  it("detach() disconnects worklet nodes without stopping tracks or closing AudioContext", async () => {
    const env = createFakeAudioEnv({ sampleRate: 16_000 });
    const onChunk = vi.fn();

    const capture = await startBatchedMicCapture({
      prepared: env.prepared,
      startPaused: true,
      onChunk,
    });
    capture.setPaused(false);

    capture.detach();
    env.emitChunk(new Float32Array(256).fill(0.5));
    expect(onChunk).not.toHaveBeenCalled();
    expect(env.sourceDisconnect).toHaveBeenCalledTimes(1);
    expect(env.tapDisconnect).toHaveBeenCalledTimes(1);
    expect(env.muteDisconnect).toHaveBeenCalledTimes(1);
    expect(env.stopTrack).not.toHaveBeenCalled();
    expect(env.fakeCtx.close).not.toHaveBeenCalled();
  });

  it("acquirePreparedMicrophoneSync requests 16 kHz interactive AudioContext and falls back when options throw", () => {
    const receivedOpts: unknown[] = [];
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [] }),
      },
    });
    vi.stubGlobal(
      "AudioContext",
      class {
        constructor(opts?: AudioContextOptions) {
          receivedOpts.push(opts);
          if (opts?.sampleRate === 16_000 && receivedOpts.length >= 2) {
            throw new DOMException("NotSupportedError");
          }
        }
        resume = vi.fn().mockResolvedValue(undefined);
        close = vi.fn().mockResolvedValue(undefined);
      },
    );

    acquirePreparedMicrophoneSync();
    expect(receivedOpts[0]).toEqual({
      sampleRate: 16_000,
      latencyHint: "interactive",
    });

    acquirePreparedMicrophoneSync();
    expect(receivedOpts[1]).toEqual({
      sampleRate: 16_000,
      latencyHint: "interactive",
    });
    expect(receivedOpts[2]).toEqual({ sampleRate: 16_000 });
    expect(receivedOpts[3]).toBeUndefined();
  });
});
