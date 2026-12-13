import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreparedMicrophone } from "@tilawa/core/web";
import { startBatchedMicCapture } from "@/app/lib/recitation-tracker/mic-capture";

function createFakeAudioEnv(options?: { throwOnWorkletNode?: boolean }) {
  const stopTrack = vi.fn();
  const stream = {
    getTracks: () => [{ stop: stopTrack }],
  } as unknown as MediaStream;

  const sourceDisconnect = vi.fn();
  const muteDisconnect = vi.fn();
  const tapDisconnect = vi.fn();
  const postMessage = vi.fn();
  let portOnMessage: ((ev: MessageEvent<Float32Array>) => void) | null = null;

  const fakeCtx = {
    sampleRate: 16000,
    state: "running",
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined),
    },
    createMediaStreamSource: vi.fn(() => ({
      connect: vi.fn(),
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
});
