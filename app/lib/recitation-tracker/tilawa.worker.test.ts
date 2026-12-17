import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  TilawaWorkerRequest,
  TilawaWorkerResponse,
} from "@/app/lib/recitation-tracker/tilawa-worker-protocol";

const mockCreateFastTilawa = vi.fn();
const mockIsTilawaModelCached = vi.fn();

vi.mock("@/app/lib/recitation-tracker/tilawa-fast-boot", () => ({
  createFastTilawa: (...args: unknown[]) => mockCreateFastTilawa(...args),
}));

vi.mock("@/app/lib/recitation-tracker/model-cache", () => ({
  isTilawaModelCached: (...args: unknown[]) => mockIsTilawaModelCached(...args),
}));

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("tilawa.worker", () => {
  let posted: TilawaWorkerResponse[];
  let workerSelf: {
    postMessage: (msg: TilawaWorkerResponse) => void;
    onmessage: ((ev: MessageEvent<TilawaWorkerRequest>) => void) | null;
    location: { origin: string };
  };

  beforeEach(async () => {
    vi.resetModules();
    mockCreateFastTilawa.mockReset();
    mockIsTilawaModelCached.mockReset();
    posted = [];
    workerSelf = {
      postMessage: (msg) => {
        posted.push(msg);
      },
      onmessage: null,
      location: { origin: "https://furqan.athar-group.com" },
    };
    vi.stubGlobal("self", workerSelf);
    await import("@/app/lib/recitation-tracker/tilawa.worker");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const send = (msg: TilawaWorkerRequest) => {
    workerSelf.onmessage?.({ data: msg } as MessageEvent<TilawaWorkerRequest>);
  };

  it("coalesces queued audio chunks while pushAudio is in flight and skips duplicate cache scan when req.cached is set", async () => {
    const firstPush = createDeferred<void>();
    const receivedBatches: Array<{ len: number; rate: number }> = [];
    let callCount = 0;

    const mockSession = {
      pushAudio: vi.fn(async (samples: Float32Array, rate: number) => {
        receivedBatches.push({ len: samples.length, rate });
        callCount += 1;
        if (callCount === 1) {
          await firstPush.promise;
        }
      }),
      subscribe: vi.fn(() => () => {}),
      onEnded: vi.fn(() => () => {}),
      end: vi.fn().mockResolvedValue(undefined),
      dispose: vi.fn(),
    };

    mockCreateFastTilawa.mockResolvedValue({
      model: { id: "tilawa-v2-lite", version: "2.0.1", tier: "lite", backend: "wasm" },
      startFreeRecitation: () => mockSession,
      startMemorization: () => mockSession,
      dispose: vi.fn().mockResolvedValue(undefined),
    });

    send({
      type: "start",
      reqId: 1,
      sessionId: 10,
      tier: "lite",
      mode: "free",
      cached: true,
    });

    await vi.waitFor(() => {
      expect(posted.some((m) => m.type === "ok" && m.reqId === 1)).toBe(true);
    });
    expect(mockIsTilawaModelCached).not.toHaveBeenCalled();

    // Send 3 chunks while the first pushAudio is blocked; chunks 2 and 3 should coalesce into one batch.
    send({ type: "audio", sessionId: 10, samples: new Float32Array(256).fill(0.1), sampleRate: 16_000 });
    send({ type: "audio", sessionId: 10, samples: new Float32Array(256).fill(0.2), sampleRate: 16_000 });
    send({ type: "audio", sessionId: 10, samples: new Float32Array(256).fill(0.3), sampleRate: 16_000 });

    expect(receivedBatches).toEqual([{ len: 256, rate: 16_000 }]);

    firstPush.resolve();
    await vi.waitFor(() => {
      expect(receivedBatches).toHaveLength(2);
    });
    expect(receivedBatches[1]).toEqual({ len: 512, rate: 16_000 });

    send({ type: "stop", reqId: 2, sessionId: 10 });
    await vi.waitFor(() => {
      expect(posted.some((m) => m.type === "ok" && m.reqId === 2)).toBe(true);
    });
    expect(mockSession.end).toHaveBeenCalledTimes(1);
    expect(mockSession.dispose).toHaveBeenCalledTimes(1);
  });

  it("drains a new session's queued audio immediately when an old session's in-flight drain finishes or errors", async () => {
    const oldPush = createDeferred<void>();
    const newSessionBatches: number[] = [];

    const oldSession = {
      pushAudio: vi.fn(async () => {
        await oldPush.promise;
        throw new Error("old session failed after replacement");
      }),
      subscribe: vi.fn(() => () => {}),
      onEnded: vi.fn(() => () => {}),
      end: vi.fn().mockResolvedValue(undefined),
      dispose: vi.fn(),
    };

    const newSession = {
      pushAudio: vi.fn(async (samples: Float32Array) => {
        newSessionBatches.push(samples.length);
      }),
      subscribe: vi.fn(() => () => {}),
      onEnded: vi.fn(() => () => {}),
      end: vi.fn().mockResolvedValue(undefined),
      dispose: vi.fn(),
    };

    let sessionIdx = 0;
    mockCreateFastTilawa.mockResolvedValue({
      model: { id: "tilawa-v2-lite", version: "2.0.1", tier: "lite", backend: "wasm" },
      startFreeRecitation: () => (sessionIdx++ === 0 ? oldSession : newSession),
      startMemorization: () => newSession,
      dispose: vi.fn().mockResolvedValue(undefined),
    });

    // Start session 1 and start an in-flight pushAudio that stays pending.
    send({ type: "start", reqId: 1, sessionId: 1, tier: "lite", mode: "free", cached: true });
    await vi.waitFor(() => {
      expect(posted.some((m) => m.type === "ok" && m.reqId === 1)).toBe(true);
    });
    send({ type: "audio", sessionId: 1, samples: new Float32Array(256), sampleRate: 16_000 });
    expect(oldSession.pushAudio).toHaveBeenCalledTimes(1);

    // Start session 2 while session 1's pushAudio is still in flight.
    send({ type: "start", reqId: 2, sessionId: 2, tier: "lite", mode: "free", cached: true });
    await vi.waitFor(() => {
      expect(posted.some((m) => m.type === "ok" && m.reqId === 2)).toBe(true);
    });

    // Enqueue audio for session 2 before oldPush settles.
    send({ type: "audio", sessionId: 2, samples: new Float32Array(320), sampleRate: 16_000 });
    expect(newSessionBatches).toEqual([]);

    // Resolve oldPush (which throws): old session must NOT wipe session 2's queue or emit error for session 2,
    // and finally must immediately kick off session 2's drain.
    oldPush.resolve();
    await vi.waitFor(() => {
      expect(newSessionBatches).toEqual([320]);
    });
    expect(posted.some((m) => m.type === "error")).toBe(false);
  });
});
