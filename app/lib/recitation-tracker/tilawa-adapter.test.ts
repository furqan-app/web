import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  EngineEvent,
  Microphone,
  Tilawa,
  TilawaSession,
} from "@tilawa/core";
import type { PreparedMicrophone } from "@tilawa/core/web";
import { createTilawaTrackerEngine, type TilawaWebModule } from "./tilawa-adapter";
import type { TrackerEngineCallbacks } from "./types";

const tilawaWebMock = vi.hoisted(() => ({
  createTilawa: vi.fn(),
  prepareMicrophone: vi.fn(),
}));
vi.mock("@tilawa/core/web", () => tilawaWebMock);

function createMockPreparedMic(): PreparedMicrophone & { released: boolean } {
  const mic = {
    context: {} as AudioContext,
    stream: Promise.resolve({} as MediaStream),
    released: false,
    release() {
      mic.released = true;
    },
  };
  return mic;
}

function createMockSession() {
  const subscribers = new Set<(event: EngineEvent) => void>();
  const endSubscribers = new Set<() => void>();
  const dispose = vi.fn();
  const session: Partial<TilawaSession> = {
    subscribe: vi.fn((fn: (event: EngineEvent) => void) => {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    }),
    onEnded: vi.fn((fn: () => void) => {
      endSubscribers.add(fn);
      return () => {
        endSubscribers.delete(fn);
      };
    }),
    dispose,
  };
  return {
    session: session as TilawaSession,
    emit(event: EngineEvent) {
      subscribers.forEach((fn) => fn(event));
    },
    triggerEnded() {
      endSubscribers.forEach((fn) => fn());
    },
    dispose,
  };
}

function createCallbacks(): TrackerEngineCallbacks {
  return {
    onStatus: vi.fn(),
    onProgress: vi.fn(),
    onModelReady: vi.fn(),
    onPosition: vi.fn(),
    onChecker: vi.fn(),
    onError: vi.fn(),
    onSessionEnded: vi.fn(),
  };
}

describe("createTilawaTrackerEngine", () => {
  let trackStop: ReturnType<typeof vi.fn<() => void>>;
  let audioClose: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let getUserMediaMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    trackStop = vi.fn<() => void>();
    audioClose = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    getUserMediaMock = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: trackStop }],
    });

    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal(
      "AudioContext",
      class {
        resume() {
          return Promise.resolve();
        }
        close() {
          return audioClose();
        }
      },
    );
    vi.stubGlobal("navigator", {
      onLine: true,
      mediaDevices: {
        getUserMedia: getUserMediaMock,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads lazily on first start, configures next-word policy, forwards position & checker, and stops mic on natural session end", async () => {
    const {
      session,
      emit,
      triggerEnded,
      dispose: sessionDispose,
    } = createMockSession();
    const micStop = vi.fn().mockResolvedValue([]);
    const startFreeRecitation = vi.fn().mockReturnValue(session);
    const startMemorization = vi.fn().mockReturnValue(session);
    const listen = vi.fn().mockResolvedValue({
      sampleRate: 16000,
      speaking: true,
      stop: micStop,
    } satisfies Microphone);
    const tilawaDispose = vi.fn().mockResolvedValue(undefined);

    const tilawa: Partial<Tilawa> = {
      model: {
        id: "tilawa-v2-lite-c16-l128-int8",
        version: "1",
        sha256: "abc",
        tier: "lite",
        backend: "onnxruntime-web/wasm",
        fallbacks: [],
      },
      startFreeRecitation,
      startMemorization,
      listen,
      dispose: tilawaDispose,
    };

    const webModule: TilawaWebModule = {
      prepareMicrophone: vi.fn(() => createMockPreparedMic()),
      createTilawa: vi.fn(async (opts) => {
        opts?.onProgress?.({
          stage: "model",
          loaded: 50,
          total: 100,
          fraction: 0.5,
          fromCache: false,
        });
        opts?.onProgress?.({
          stage: "warmup",
          loaded: 1,
          total: 1,
          fraction: 1,
          fromCache: false,
        });
        return tilawa as Tilawa;
      }),
    };

    const loadModule = vi.fn().mockResolvedValue(webModule);
    const engine = createTilawaTrackerEngine({
      loadModule,
      checkModelCached: vi.fn().mockResolvedValue(false),
    });

    expect(loadModule).not.toHaveBeenCalled();

    const callbacks = createCallbacks();
    const optionsOnProgress = vi.fn();
    const onLevel = vi.fn();
    await engine.start({ onProgress: optionsOnProgress, onLevel }, callbacks);

    expect(loadModule).toHaveBeenCalledTimes(1);
    expect(callbacks.onStatus).toHaveBeenCalledWith("downloading");
    expect(callbacks.onStatus).toHaveBeenCalledWith("warming-up");
    expect(callbacks.onStatus).toHaveBeenCalledWith("listening");
    expect(callbacks.onProgress).toHaveBeenCalledTimes(2);
    // Adapter delegates progress strictly through callbacks.onProgress (no duplicate).
    expect(optionsOnProgress).not.toHaveBeenCalled();
    expect(startFreeRecitation).toHaveBeenCalledWith({
      confirm: { after: "next-word" },
      countSelfCorrections: false,
      minConfidence: 0.42,
    });
    expect(listen).toHaveBeenCalledWith(
      session,
      expect.objectContaining({
        onLevel,
        prepared: expect.objectContaining({
          context: expect.anything(),
          stream: expect.any(Promise),
          release: expect.any(Function),
        }),
      }),
    );

    emit({
      type: "position",
      v: 1,
      timeMs: 120,
      referenceVersion: "ref-v3",
      expected: null,
      state: "locked",
      observed: [
        {
          word: { surah: 2, ayah: 2, word: 3 },
          span: {
            start: { surah: 2, ayah: 2, word: 1 },
            end: { surah: 2, ayah: 2, word: 3 },
          },
          confidence: 0.95,
          cost: 0.01,
          per: 0,
        },
      ],
    });
    expect(callbacks.onPosition).toHaveBeenCalledWith({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0,
      cost: 0.01,
      hold: false,
    });

    emit({
      type: "checker",
      v: 1,
      id: "err-1",
      timeMs: 250,
      state: "confirmed",
      errorClass: "omitted_word",
      location: { surah: 2, ayah: 2, word: 4 },
      expected: "رَيْبَ",
      confidence: 0.91,
    });
    expect(callbacks.onChecker).toHaveBeenCalledWith({
      id: "err-1",
      state: "confirmed",
      errorClass: "omitted_word",
      location: { surah: 2, ayah: 2, word: 4 },
      expected: "رَيْبَ",
      observed: undefined,
      confidence: 0.91,
    });

    // Natural session end must stop the mic and notify callbacks.onSessionEnded.
    triggerEnded();
    await vi.waitFor(() => {
      expect(micStop).toHaveBeenCalledTimes(1);
      expect(sessionDispose).toHaveBeenCalledTimes(1);
      expect(callbacks.onSessionEnded).toHaveBeenCalledTimes(1);
    });

    await engine.dispose();
    expect(tilawaDispose).toHaveBeenCalledTimes(1);
  });

  it("supports passage mode and disposes previous instance on tier switch", async () => {
    const firstDispose = vi.fn().mockResolvedValue(undefined);
    const secondDispose = vi.fn().mockResolvedValue(undefined);
    const s1 = createMockSession();
    const s2 = createMockSession();
    const startMemorization = vi.fn().mockReturnValue(s1.session);
    const startFreeRecitation = vi.fn().mockReturnValue(s2.session);

    const createTilawa = vi
      .fn()
      .mockResolvedValueOnce({
        model: {
          id: "lite",
          version: "1",
          sha256: null,
          tier: "lite",
          backend: "wasm",
          fallbacks: [],
        },
        startFreeRecitation: vi.fn(),
        startMemorization,
        listen: vi.fn().mockResolvedValue({
          sampleRate: 16000,
          speaking: true,
          stop: vi.fn().mockResolvedValue([]),
        }),
        dispose: firstDispose,
      })
      .mockResolvedValueOnce({
        model: {
          id: "full",
          version: "1",
          sha256: null,
          tier: "full",
          backend: "wasm",
          fallbacks: [],
        },
        startFreeRecitation,
        startMemorization: vi.fn(),
        listen: vi.fn().mockResolvedValue({
          sampleRate: 16000,
          speaking: true,
          stop: vi.fn().mockResolvedValue([]),
        }),
        dispose: secondDispose,
      });

    const engine = createTilawaTrackerEngine({
      loadModule: vi.fn().mockResolvedValue({
        prepareMicrophone: () => createMockPreparedMic(),
        createTilawa,
      } satisfies TilawaWebModule),
      checkModelCached: vi.fn().mockResolvedValue(true),
    });

    const h1 = await engine.start(
      { mode: "passage", passage: { surah: 67, fromAyah: 1, toAyah: 5 }, tier: "lite" },
      createCallbacks(),
    );
    expect(startMemorization).toHaveBeenCalledWith(
      { surah: 67, fromAyah: 1, toAyah: 5 },
      {
        confirm: { after: "next-word" },
        countSelfCorrections: false,
        minConfidence: 0.42,
      },
    );
    await h1.stop();

    const h2 = await engine.start({ tier: "full" }, createCallbacks());
    expect(firstDispose).toHaveBeenCalledTimes(1);
    expect(startFreeRecitation).toHaveBeenCalledTimes(1);
    await h2.stop();

    await engine.dispose();
    expect(secondDispose).toHaveBeenCalledTimes(1);
  });

  it("maps offline missing model cleanly and releases prepared mic tracks + AudioContext", async () => {
    const loadModule = vi.fn();
    const checkModelCached = vi.fn().mockResolvedValue(false);
    const engine = createTilawaTrackerEngine({ loadModule, checkModelCached });

    vi.stubGlobal("navigator", {
      onLine: false,
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    const callbacks = createCallbacks();
    await expect(engine.start({ tier: "full" }, callbacks)).rejects.toMatchObject({
      code: "offline-model-missing",
    });

    expect(checkModelCached).toHaveBeenCalledWith("full");
    expect(callbacks.onStatus).toHaveBeenCalledWith("error");
    expect(callbacks.onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: "offline-model-missing" }),
    );
    expect(loadModule).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(audioClose).toHaveBeenCalledTimes(1);
    });
  });

  it("checks abort before opening microphone and maps error classes accurately", async () => {
    const controller = new AbortController();
    controller.abort();

    const enginePreAborted = createTilawaTrackerEngine({
      loadModule: vi.fn(),
      checkModelCached: vi.fn(),
    });
    const cbPreAborted = createCallbacks();
    await expect(
      enginePreAborted.start({ signal: controller.signal }, cbPreAborted),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(getUserMediaMock).not.toHaveBeenCalled();
    expect(cbPreAborted.onError).not.toHaveBeenCalled();

    // ModelBudgetError without overridden .name maps via constructor name to model-load-failed.
    class ModelBudgetError extends Error {}
    const budgetEngine = createTilawaTrackerEngine({
      loadModule: vi.fn().mockResolvedValue({
        prepareMicrophone: () => createMockPreparedMic(),
        createTilawa: vi
          .fn()
          .mockRejectedValue(new ModelBudgetError("over 200MB budget")),
      }),
      checkModelCached: vi.fn().mockResolvedValue(false),
    });
    const cbBudget = createCallbacks();
    await expect(budgetEngine.start({}, cbBudget)).rejects.toMatchObject({
      code: "model-load-failed",
    });

    // SecurityError in insecure context -> insecure-context; missing mediaDevices -> mic-unavailable.
    vi.stubGlobal("isSecureContext", false);
    vi.stubGlobal("navigator", { onLine: true });
    await expect(
      createTilawaTrackerEngine({ loadModule: vi.fn() }).start({}, createCallbacks()),
    ).rejects.toMatchObject({ code: "insecure-context" });

    vi.stubGlobal("isSecureContext", true);
    await expect(
      createTilawaTrackerEngine({ loadModule: vi.fn() }).start({}, createCallbacks()),
    ).rejects.toMatchObject({ code: "mic-unavailable" });
  });

  it("ignores SessionEndedError in listen onError while forwarding real inference failures, and releases mic on listen rejection", async () => {
    const prepared = createMockPreparedMic();
    let capturedOnError: ((e: unknown) => void) | undefined;

    class SessionEndedError extends Error {
      name = "SessionEndedError";
    }

    const listen = vi
      .fn()
      .mockImplementationOnce(async (_s, opts) => {
        capturedOnError = opts?.onError;
        return {
          sampleRate: 16000,
          speaking: true,
          stop: vi.fn().mockResolvedValue([]),
        } satisfies Microphone;
      })
      .mockRejectedValueOnce(new Error("AudioWorklet failed"));

    const webModule: TilawaWebModule = {
      prepareMicrophone: () => prepared,
      createTilawa: vi.fn().mockResolvedValue({
        model: {
          id: "m",
          version: "1",
          sha256: null,
          tier: "lite",
          backend: "wasm",
          fallbacks: [],
        },
        startFreeRecitation: () => createMockSession().session,
        startMemorization: () => createMockSession().session,
        listen,
        dispose: vi.fn(),
      } as unknown as Tilawa),
    };

    const engine = createTilawaTrackerEngine({
      loadModule: vi.fn().mockResolvedValue(webModule),
      checkModelCached: vi.fn().mockResolvedValue(true),
    });

    const cb = createCallbacks();
    const handle = await engine.start({}, cb);

    capturedOnError?.(new SessionEndedError("ended"));
    expect(cb.onError).not.toHaveBeenCalled();

    capturedOnError?.(new Error("ort runtime crash"));
    expect(cb.onError).toHaveBeenCalledWith({
      code: "inference-failed",
      message: "ort runtime crash",
    });
    await handle.stop();

    const cbFail = createCallbacks();
    await expect(engine.start({}, cbFail)).rejects.toMatchObject({
      code: "inference-failed",
    });
    expect(prepared.released).toBe(true);
  });

  it("never pre-warms on the main thread when the Worker cannot boot", async () => {
    // No loadModule override, so the real Worker path runs; any main-thread
    // fallback would import @tilawa/core/web and call createTilawa.
    const throwingEngine = createTilawaTrackerEngine({
      checkModelCached: vi.fn().mockResolvedValue(true),
      createWorker: () => {
        throw new Error("Worker CSP blocked");
      },
    });
    await throwingEngine.prewarm?.("lite");
    await throwingEngine.dispose();

    vi.stubGlobal("ErrorEvent", class extends Event {});
    const bootFailingWorker = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
      postMessage: vi.fn(() => {
        setTimeout(() => bootFailingWorker.onerror?.(new Event("error")), 0);
      }),
      terminate: vi.fn(),
    };
    const bootFailingEngine = createTilawaTrackerEngine({
      checkModelCached: vi.fn().mockResolvedValue(true),
      createWorker: () => bootFailingWorker as unknown as Worker,
    });
    await bootFailingEngine.prewarm?.("lite");
    expect(bootFailingWorker.postMessage).toHaveBeenCalled();
    await bootFailingEngine.dispose();

    expect(tilawaWebMock.createTilawa).not.toHaveBeenCalled();
  });

  it("supports Worker mode with prewarm deduplication and falls back to main thread if Worker init throws", async () => {
    const posted: unknown[] = [];
    const terminate = vi.fn();
    const fakeWorker = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
      postMessage: vi.fn((msg: { type: string; reqId?: number }) => {
        posted.push(msg);
        if (msg.type === "prewarm" || msg.type === "dispose") {
          setTimeout(() => {
            fakeWorker.onmessage?.({
              data: { type: "ok", reqId: msg.reqId },
            } as MessageEvent);
          }, 0);
        }
      }),
      terminate,
    } as unknown as Worker;

    const createWorker = vi.fn().mockReturnValue(fakeWorker);
    const engine = createTilawaTrackerEngine({
      createWorker,
      checkModelCached: vi.fn().mockResolvedValue(true),
    });

    await Promise.all([engine.prewarm?.("full"), engine.prewarm?.("full")]);
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(
      posted.filter((m) => (m as { type: string }).type === "prewarm"),
    ).toHaveLength(1);

    await engine.dispose();
    expect(terminate).toHaveBeenCalledTimes(1);

    // Fallback when Worker constructor throws: start() transparently uses main-thread createTilawa + listen.
    const prepared = createMockPreparedMic();
    const { session } = createMockSession();
    const listen = vi.fn().mockResolvedValue({ stop: vi.fn().mockResolvedValue(undefined) });
    const createTilawa = vi.fn().mockResolvedValue({
      model: { id: "tilawa-v2-lite", version: "2.0.1", tier: "lite", backend: "wasm" },
      startFreeRecitation: vi.fn().mockReturnValue(session),
      startMemorization: vi.fn().mockReturnValue(session),
      listen,
      dispose: vi.fn().mockResolvedValue(undefined),
    });
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("Worker CSP blocked");
        }
      },
    );
    const fallbackEngine = createTilawaTrackerEngine({
      loadModule: async () =>
        ({
          createTilawa,
          prepareMicrophone: () => prepared,
        }) as unknown as TilawaWebModule,
      checkModelCached: vi.fn().mockResolvedValue(true),
      useWorker: true,
      createWorker: () => {
        throw new Error("Worker unavailable");
      },
    });
    const cb = createCallbacks();
    const handle = await fallbackEngine.start({}, cb);
    expect(createTilawa).toHaveBeenCalledTimes(1);
    expect(listen).toHaveBeenCalledTimes(1);
    expect(cb.onStatus).toHaveBeenCalledWith("listening");
    await handle.stop();
    expect(prepared.released).toBe(false);
    await fallbackEngine.dispose();
  });

  it("posts abort-load to Worker when start() is aborted mid-download", async () => {
    const posted: Array<{ type: string; reqId?: number }> = [];
    const fakeWorker = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
      postMessage: vi.fn((msg: { type: string; reqId?: number }) => {
        posted.push(msg);
      }),
      terminate: vi.fn(),
    } as unknown as Worker;

    const engine = createTilawaTrackerEngine({
      createWorker: () => fakeWorker,
      checkModelCached: vi.fn().mockResolvedValue(false),
    });

    const controller = new AbortController();
    const cb = createCallbacks();
    const startPromise = engine.start(
      { tier: "full", signal: controller.signal },
      cb,
    );

    await Promise.resolve();
    await Promise.resolve();
    controller.abort();

    await expect(startPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(posted.some((m) => m.type === "abort-load")).toBe(true);
    expect(posted.some((m) => m.type === "stop")).toBe(true);
  });

  it("tries configured mirror assetBase first and falls back to tilawa.dev on non-abort failure", async () => {
    const { session } = createMockSession();
    const listen = vi.fn().mockResolvedValue({
      sampleRate: 16000,
      speaking: true,
      stop: vi.fn().mockResolvedValue([]),
    } satisfies Microphone);

    const createTilawa = vi
      .fn()
      .mockRejectedValueOnce(new Error("Mirror 503"))
      .mockResolvedValueOnce({
        model: {
          id: "m",
          version: "1",
          sha256: null,
          tier: "lite",
          backend: "wasm",
          fallbacks: [],
        },
        startFreeRecitation: () => session,
        startMemorization: () => session,
        listen,
        dispose: vi.fn(),
      } as unknown as Tilawa);

    const engine = createTilawaTrackerEngine({
      loadModule: vi.fn().mockResolvedValue({
        prepareMicrophone: createMockPreparedMic,
        createTilawa,
      }),
      checkModelCached: vi.fn().mockResolvedValue(false),
      assetBase: "https://huggingface.co/furqan/tilawa-v2/resolve/main/v2",
    });

    const handle = await engine.start({ tier: "lite" }, createCallbacks());
    expect(createTilawa).toHaveBeenCalledTimes(2);
    expect(createTilawa.mock.calls[0][0]).toMatchObject({
      assetBase: "https://huggingface.co/furqan/tilawa-v2/resolve/main/v2/",
    });
    expect(createTilawa.mock.calls[1][0]).toMatchObject({
      assetBase: "https://tilawa.dev/v2/",
    });
    await handle.stop();

    // Must NOT fall back on AbortError.
    const abortErr = new DOMException("Aborted", "AbortError");
    const createTilawaAbort = vi.fn().mockRejectedValueOnce(abortErr);
    const abortEngine = createTilawaTrackerEngine({
      loadModule: vi.fn().mockResolvedValue({
        prepareMicrophone: createMockPreparedMic,
        createTilawa: createTilawaAbort,
      }),
      checkModelCached: vi.fn().mockResolvedValue(false),
      assetBase: "https://huggingface.co/furqan/tilawa-v2/resolve/main/v2/",
    });
    await expect(
      abortEngine.start({ tier: "lite" }, createCallbacks()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(createTilawaAbort).toHaveBeenCalledTimes(1);
  });
});
