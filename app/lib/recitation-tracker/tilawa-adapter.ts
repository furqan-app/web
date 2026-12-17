import type {
  CapabilityEvent,
  CheckerEvent,
  LoadProgress as TilawaLoadProgress,
  MemorizationPassage,
  Microphone,
  PositionEvent,
  Tilawa,
  TilawaOptions,
  TilawaSession,
} from "@tilawa/core";
import type { PreparedMicrophone } from "@tilawa/core/web";
import {
  acquirePreparedMicrophoneSync,
  startBatchedMicCapture,
  type BatchedMicCapture,
} from "@/app/lib/recitation-tracker/mic-capture";
import {
  isTilawaModelCached,
  resolveConcreteModelTier,
} from "@/app/lib/recitation-tracker/model-cache";
import {
  createTilawaWithFallback,
  createTrackedError,
  DEFAULT_SESSION_POLICY,
  isAbortError,
  isSessionEndedError,
  mapUnknownError,
  toRawCheckerUpdate,
  toRawPositionUpdate,
} from "@/app/lib/recitation-tracker/tilawa-mappers";
import type {
  TilawaWorkerRequest,
  TilawaWorkerResponse,
} from "@/app/lib/recitation-tracker/tilawa-worker-protocol";
import type {
  ModelTierPreference,
  RecitationTrackerEngine,
  ResolvedModelTier,
  TrackerEngineCallbacks,
  TrackerSessionHandle,
  TrackerSessionOptions,
} from "@/app/lib/recitation-tracker/types";

export { isAbortError };

export type TilawaWebModule = {
  createTilawa: (options?: TilawaOptions) => Promise<Tilawa>;
  prepareMicrophone: () => PreparedMicrophone;
};

export type CreateTilawaAdapterOptions = {
  loadModule?: () => Promise<TilawaWebModule>;
  checkModelCached?: (tier?: ModelTierPreference) => Promise<boolean>;
  useWorker?: boolean;
  createWorker?: () => Worker;
  assetBase?: string;
};

const defaultLoadModule = (): Promise<TilawaWebModule> =>
  import("@tilawa/core/web") as Promise<TilawaWebModule>;

function defaultCreateWorker(): Worker {
  return new Worker(new URL("./tilawa.worker.ts", import.meta.url), {
    type: "module",
  });
}

/**
 * Creates a lazy-loaded, provider-agnostic `RecitationTrackerEngine` backed by
 * `@tilawa/core/web`. Prefers a dedicated Web Worker so WASM inference and
 * 8.2 MB reference indexing never block the main UI thread, falling back
 * transparently to the main thread when Workers are unavailable or overridden.
 */
export function createTilawaTrackerEngine(
  adapterOptions: CreateTilawaAdapterOptions = {},
): RecitationTrackerEngine {
  const loadModule = adapterOptions.loadModule ?? defaultLoadModule;
  const checkModelCached =
    adapterOptions.checkModelCached ?? isTilawaModelCached;
  const canTryWorker =
    adapterOptions.loadModule === undefined &&
    adapterOptions.useWorker !== false &&
    (adapterOptions.createWorker !== undefined ||
      typeof Worker !== "undefined");

  let loadedModule: TilawaWebModule | null = null;
  let tilawaInstance: Tilawa | null = null;
  let tilawaTier: ResolvedModelTier | null = null;
  let mainThreadLoadPromise: Promise<Tilawa> | null = null;
  let mainThreadLoadTier: ResolvedModelTier | null = null;
  let mainProgressHandler: ((progress: TilawaLoadProgress) => void) | null =
    null;

  let workerInstance: Worker | null = null;
  let workerBootFailed = false;
  let nextReqId = 1;
  let nextSessionId = 1;
  let workerPrewarmPromise: Promise<void> | null = null;
  let workerPrewarmTier: ResolvedModelTier | null = null;

  const pendingWorkerReqs = new Map<
    number,
    { resolve: () => void; reject: (err: unknown) => void }
  >();
  let activeWorkerSession: {
    sessionId: number;
    callbacks: TrackerEngineCallbacks;
    hasStartedListening: boolean;
    onEndedCleanup?: () => void;
  } | null = null;

  const rejectAllPendingReqs = (err: unknown) => {
    pendingWorkerReqs.forEach(({ reject }) => reject(err));
    pendingWorkerReqs.clear();
  };

  const terminateWorker = () => {
    if (workerInstance) {
      workerInstance.onmessage = null;
      workerInstance.onerror = null;
      workerInstance.terminate();
      workerInstance = null;
    }
    workerPrewarmPromise = null;
    workerPrewarmTier = null;
    activeWorkerSession = null;
    rejectAllPendingReqs(
      createTrackedError("inference-failed", "Recitation worker terminated."),
    );
  };

  const getOrCreateWorker = (): Worker | null => {
    if (!canTryWorker || workerBootFailed) return null;
    if (workerInstance) return workerInstance;

    try {
      const factory = adapterOptions.createWorker ?? defaultCreateWorker;
      const worker = factory();
      worker.onmessage = (event: MessageEvent<TilawaWorkerResponse>) => {
        const msg = event.data;
        switch (msg.type) {
          case "ok": {
            const pending = pendingWorkerReqs.get(msg.reqId);
            if (pending) {
              pendingWorkerReqs.delete(msg.reqId);
              pending.resolve();
            }
            return;
          }
          case "error": {
            if (msg.reqId !== undefined) {
              const pending = pendingWorkerReqs.get(msg.reqId);
              if (pending) {
                pendingWorkerReqs.delete(msg.reqId);
                pending.reject(msg.error);
                return;
              }
            }
            if (
              activeWorkerSession &&
              (msg.sessionId === undefined ||
                msg.sessionId === activeWorkerSession.sessionId)
            ) {
              activeWorkerSession.callbacks.onStatus?.("error");
              activeWorkerSession.callbacks.onError(msg.error);
            }
            return;
          }
          case "progress": {
            if (activeWorkerSession) {
              activeWorkerSession.callbacks.onProgress?.(msg.progress);
            }
            return;
          }
          case "status": {
            if (
              activeWorkerSession &&
              activeWorkerSession.sessionId === msg.sessionId
            ) {
              activeWorkerSession.callbacks.onStatus?.(msg.status);
            }
            return;
          }
          case "model-ready": {
            if (activeWorkerSession) {
              activeWorkerSession.callbacks.onModelReady?.(msg.info);
            }
            return;
          }
          case "position": {
            if (
              activeWorkerSession &&
              activeWorkerSession.sessionId === msg.sessionId
            ) {
              activeWorkerSession.callbacks.onPosition(msg.update);
            }
            return;
          }
          case "checker": {
            if (
              activeWorkerSession &&
              activeWorkerSession.sessionId === msg.sessionId
            ) {
              activeWorkerSession.callbacks.onChecker(msg.update);
            }
            return;
          }
          case "session-ended": {
            if (
              activeWorkerSession &&
              activeWorkerSession.sessionId === msg.sessionId
            ) {
              const ended = activeWorkerSession;
              activeWorkerSession = null;
              ended.onEndedCleanup?.();
              ended.callbacks.onSessionEnded?.();
            }
            return;
          }
        }
      };
      worker.onerror = (ev) => {
        const message =
          typeof ErrorEvent !== "undefined" &&
          ev instanceof ErrorEvent &&
          ev.message
            ? ev.message
            : "Recitation worker failed.";
        const err = createTrackedError("inference-failed", message);
        const session = activeWorkerSession;
        const failedBeforeListening = !session?.hasStartedListening;
        if (failedBeforeListening) {
          workerBootFailed = true;
        }
        if (session && !failedBeforeListening) {
          session.callbacks.onStatus?.("error");
          session.callbacks.onError(err);
        }
        terminateWorker();
      };
      workerInstance = worker;
      return worker;
    } catch {
      workerBootFailed = true;
      return null;
    }
  };

  const sendWorkerRequest = (
    worker: Worker,
    makeMessage: (reqId: number) => TilawaWorkerRequest,
    signal?: AbortSignal,
  ): Promise<void> => {
    const reqId = nextReqId++;
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      const onAbort = () => {
        pendingWorkerReqs.delete(reqId);
        reject(new DOMException("Aborted", "AbortError"));
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      pendingWorkerReqs.set(reqId, {
        resolve: () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      });

      worker.postMessage(makeMessage(reqId));
    });
  };

  const disposeMainThreadTilawa = async () => {
    const instance = tilawaInstance;
    tilawaInstance = null;
    tilawaTier = null;
    if (instance) {
      await instance.dispose();
    }
  };

  const ensureMainThreadTilawa = async (
    tier: ResolvedModelTier,
    options?: {
      signal?: AbortSignal;
      onProgress?: (progress: TilawaLoadProgress) => void;
    },
  ): Promise<Tilawa> => {
    if (tilawaInstance && tilawaTier === tier) {
      return tilawaInstance;
    }

    if (mainThreadLoadPromise && mainThreadLoadTier === tier) {
      if (options?.onProgress) {
        mainProgressHandler = options.onProgress;
      }
      return mainThreadLoadPromise;
    }

    if (mainThreadLoadPromise) {
      await mainThreadLoadPromise.catch(() => {});
    }

    if (tilawaInstance && tilawaTier !== tier) {
      await disposeMainThreadTilawa();
    }

    if (!loadedModule) {
      loadedModule = await loadModule();
    }

    mainProgressHandler = options?.onProgress ?? null;
    mainThreadLoadTier = tier;
    mainThreadLoadPromise = createTilawaWithFallback(
      (opts) => loadedModule!.createTilawa(opts),
      {
        tier,
        signal: options?.signal,
        onProgress: (progress: TilawaLoadProgress) => {
          mainProgressHandler?.(progress);
        },
      },
      adapterOptions.assetBase,
    )
      .then((instance) => {
        tilawaInstance = instance;
        tilawaTier = tier;
        return instance;
      })
      .finally(() => {
        mainThreadLoadPromise = null;
        mainThreadLoadTier = null;
        mainProgressHandler = null;
      });

    return mainThreadLoadPromise;
  };

  const loadTilawaForSession = async (
    tier: ResolvedModelTier,
    cached: boolean,
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ): Promise<Tilawa> => {
    callbacks.onStatus?.(
      cached || (tilawaInstance && tilawaTier === tier)
        ? "warming-up"
        : "downloading",
    );

    return ensureMainThreadTilawa(tier, {
      signal: options.signal,
      onProgress: (progress: TilawaLoadProgress) => {
        if (progress.stage === "warmup") {
          callbacks.onStatus?.("warming-up");
        }
        callbacks.onProgress?.({
          stage: progress.stage,
          loaded: progress.loaded,
          total: progress.total,
          fraction: progress.fraction,
          fromCache: progress.fromCache,
        });
      },
    });
  };

  const startMainThreadWithPrepared = async (
    tier: ResolvedModelTier,
    cached: boolean,
    initialPrepared: PreparedMicrophone,
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ): Promise<TrackerSessionHandle> => {
    let prepared: PreparedMicrophone | null = initialPrepared;

    try {
      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const instance = await loadTilawaForSession(
        tier,
        cached,
        options,
        callbacks,
      );

      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const info = instance.model;
      callbacks.onModelReady?.({
        id: info.id,
        version: info.version,
        tier: info.tier,
        backend: info.backend,
      });

      const session: TilawaSession =
        options.mode === "passage" && options.passage
          ? instance.startMemorization(
              options.passage as MemorizationPassage,
              DEFAULT_SESSION_POLICY,
            )
          : instance.startFreeRecitation(DEFAULT_SESSION_POLICY);

      const unsubscribe = session.subscribe(
        (event: PositionEvent | CheckerEvent | CapabilityEvent) => {
          if (event.type === "position") {
            callbacks.onPosition(toRawPositionUpdate(event));
          } else if (event.type === "checker") {
            callbacks.onChecker(toRawCheckerUpdate(event));
          }
        },
      );

      const handoffMic = prepared;
      prepared = null;

      let mic: Microphone;
      try {
        mic = await instance.listen(session, {
          prepared: handoffMic,
          onLevel: options.onLevel,
          onError: (err) => {
            if (isSessionEndedError(err)) return;
            callbacks.onError(mapUnknownError(err));
          },
        });
      } catch (listenErr) {
        handoffMic.release();
        unsubscribe();
        session.dispose();
        throw listenErr;
      }

      let stopped = false;
      let unsubEnded: () => void = () => {};

      const cleanupSessionAfterMic = () => {
        unsubscribe();
        unsubEnded();
        session.dispose();
      };

      if (typeof session.onEnded === "function") {
        unsubEnded = session.onEnded(() => {
          if (stopped) return;
          stopped = true;
          void mic
            .stop()
            .catch(() => {})
            .finally(() => {
              cleanupSessionAfterMic();
              callbacks.onSessionEnded?.();
            });
        });
      }

      callbacks.onStatus?.("listening");

      const stop = async () => {
        if (stopped) return;
        stopped = true;
        unsubEnded();
        try {
          await mic.stop();
        } finally {
          cleanupSessionAfterMic();
        }
      };

      const disposeHandle = () => {
        if (stopped) return;
        stopped = true;
        unsubEnded();
        void mic
          .stop()
          .catch(() => {})
          .finally(cleanupSessionAfterMic);
      };

      return { stop, dispose: disposeHandle };
    } catch (err) {
      prepared?.release();
      if (isAbortError(err)) {
        throw err;
      }
      const mapped = mapUnknownError(err);
      callbacks.onStatus?.("error");
      callbacks.onError(mapped);
      throw mapped;
    }
  };

  // Worker-only by design (ADR 0080 #833 Addendum): pre-warming is speculative,
  // so it must never load ONNX/WASM on the main thread where it would compete
  // with reader swipes. When the Worker is unavailable, start() still performs
  // the main-thread fallback on the user's explicit tap.
  const prewarm = async (tierPref: ModelTierPreference = "auto") => {
    const tier = resolveConcreteModelTier(tierPref);
    const worker = getOrCreateWorker();
    if (!worker) return;
    if (workerPrewarmPromise && workerPrewarmTier === tier) {
      return workerPrewarmPromise;
    }
    workerPrewarmTier = tier;
    workerPrewarmPromise = sendWorkerRequest(worker, (reqId) => ({
      type: "prewarm",
      reqId,
      tier,
    }))
      .catch((err) => {
        if (workerBootFailed) return;
        throw err;
      })
      .finally(() => {
        workerPrewarmPromise = null;
        workerPrewarmTier = null;
      });
    return workerPrewarmPromise;
  };

  const start = async (
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ): Promise<TrackerSessionHandle> => {
    if (options.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const tier = resolveConcreteModelTier(options.tier ?? "auto");
    let prepared: PreparedMicrophone | null = null;

    try {
      prepared = acquirePreparedMicrophoneSync(
        loadedModule ? () => loadedModule!.prepareMicrophone() : undefined,
      );

      // Overlap Worker script boot with the local Cache API check when online
      // so Worker compilation doesn't sit behind `cache.keys()`.
      const cachedPromise = checkModelCached(tier);
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      if (!isOffline) {
        getOrCreateWorker();
      }

      const cached = await cachedPromise;
      if (!cached && !tilawaInstance && isOffline) {
        throw createTrackedError(
          "offline-model-missing",
          "Cannot download the speech model while offline.",
        );
      }

      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const worker = getOrCreateWorker();
      if (!worker) {
        const handoff = prepared;
        prepared = null;
        return startMainThreadWithPrepared(
          tier,
          cached,
          handoff,
          options,
          callbacks,
        );
      }

      const sessionId = nextSessionId++;
      activeWorkerSession = {
        sessionId,
        callbacks,
        hasStartedListening: false,
      };
      callbacks.onStatus?.(cached ? "warming-up" : "downloading");

      let stopped = false;
      // Prepare AudioWorklet + MediaStream in parallel with Worker model warmup
      // while gating PCM forwarding until the Worker session is ready.
      type CaptureOutcome =
        | { ok: true; capture: BatchedMicCapture }
        | { ok: false; error: unknown };
      const canParallelMic =
        typeof AudioWorkletNode !== "undefined" &&
        Boolean(prepared.context?.audioWorklet);
      const parallelCapturePromise: Promise<CaptureOutcome> | null =
        canParallelMic
          ? startBatchedMicCapture({
              prepared,
              startPaused: true,
              onLevel: options.onLevel,
              onChunk: (samples, sampleRate) => {
                if (stopped || !workerInstance) return;
                workerInstance.postMessage(
                  { type: "audio", sessionId, samples, sampleRate },
                  [samples.buffer],
                );
              },
            }).then(
              (capture) => ({ ok: true as const, capture }),
              (error) => ({ ok: false as const, error }),
            )
          : null;

      const cleanupParallelCapture = async (
        preserveMic: boolean,
      ): Promise<CaptureOutcome | null> => {
        if (!parallelCapturePromise) return null;
        const outcome = await parallelCapturePromise;
        if (outcome.ok) {
          if (preserveMic) {
            outcome.capture.detach();
          } else {
            await outcome.capture.stop().catch(() => {});
          }
        }
        return outcome;
      };

      try {
        await sendWorkerRequest(
          worker,
          (reqId) => ({
            type: "start",
            reqId,
            sessionId,
            tier,
            mode: options.mode ?? "free",
            passage: options.passage,
            cached,
          }),
          options.signal,
        );
      } catch (workerErr) {
        if (isAbortError(workerErr)) {
          stopped = true;
          if (workerInstance) {
            workerInstance.postMessage({ type: "abort-load" });
            void sendWorkerRequest(workerInstance, (reqId) => ({
              type: "stop",
              reqId,
              sessionId,
            })).catch(() => {});
          }
          if (activeWorkerSession?.sessionId === sessionId) {
            activeWorkerSession = null;
          }
          if (parallelCapturePromise) {
            prepared = null;
            void cleanupParallelCapture(false);
          }
          throw workerErr;
        }
        if (workerBootFailed) {
          const captureOutcome = await cleanupParallelCapture(true);
          if (captureOutcome && !captureOutcome.ok) {
            // startBatchedMicCapture already released the prepared mic on failure;
            // surface the capture error instead of handing a closed context to main thread.
            stopped = true;
            if (activeWorkerSession?.sessionId === sessionId) {
              activeWorkerSession = null;
            }
            prepared = null;
            throw captureOutcome.error;
          }
          const handoff = prepared;
          prepared = null;
          return startMainThreadWithPrepared(
            tier,
            cached,
            handoff,
            options,
            callbacks,
          );
        }
        stopped = true;
        if (activeWorkerSession?.sessionId === sessionId) {
          activeWorkerSession = null;
        }
        if (parallelCapturePromise) {
          prepared = null;
          await cleanupParallelCapture(false);
        }
        throw workerErr;
      }

      if (options.signal?.aborted) {
        stopped = true;
        if (workerInstance) {
          void sendWorkerRequest(workerInstance, (reqId) => ({
            type: "stop",
            reqId,
            sessionId,
          })).catch(() => {});
        }
        if (activeWorkerSession?.sessionId === sessionId) {
          activeWorkerSession = null;
        }
        if (parallelCapturePromise) {
          prepared = null;
          void cleanupParallelCapture(false);
        }
        throw new DOMException("Aborted", "AbortError");
      }

      const handoffMic = prepared;
      prepared = null;

      let capture: BatchedMicCapture;
      try {
        if (parallelCapturePromise) {
          const outcome = await parallelCapturePromise;
          if (!outcome.ok) {
            throw outcome.error;
          }
          capture = outcome.capture;
          capture.setPaused(false);
        } else {
          capture = await startBatchedMicCapture({
            prepared: handoffMic,
            onLevel: options.onLevel,
            onChunk: (samples, sampleRate) => {
              if (stopped || !workerInstance) return;
              workerInstance.postMessage(
                { type: "audio", sessionId, samples, sampleRate },
                [samples.buffer],
              );
            },
          });
        }
      } catch (captureErr) {
        if (workerInstance) {
          void sendWorkerRequest(workerInstance, (reqId) => ({
            type: "stop",
            reqId,
            sessionId,
          })).catch(() => {});
        }
        if (activeWorkerSession?.sessionId === sessionId) {
          activeWorkerSession = null;
        }
        throw captureErr;
      }

      if (activeWorkerSession?.sessionId === sessionId) {
        activeWorkerSession.hasStartedListening = true;
        activeWorkerSession.onEndedCleanup = () => {
          stopped = true;
          void capture.stop().catch(() => {});
        };
      }

      callbacks.onStatus?.("listening");

      const stop = async () => {
        if (stopped) return;
        stopped = true;
        try {
          await capture.stop();
        } finally {
          if (activeWorkerSession?.sessionId === sessionId) {
            activeWorkerSession = null;
          }
          if (workerInstance) {
            await sendWorkerRequest(workerInstance, (reqId) => ({
              type: "stop",
              reqId,
              sessionId,
            })).catch(() => {});
          }
        }
      };

      const disposeHandle = () => {
        if (stopped) return;
        stopped = true;
        if (activeWorkerSession?.sessionId === sessionId) {
          activeWorkerSession = null;
        }
        void capture
          .stop()
          .catch(() => {})
          .finally(() => {
            if (workerInstance) {
              void sendWorkerRequest(workerInstance, (reqId) => ({
                type: "stop",
                reqId,
                sessionId,
              })).catch(() => {});
            }
          });
      };

      return { stop, dispose: disposeHandle };
    } catch (err) {
      prepared?.release();
      if (isAbortError(err)) {
        throw err;
      }
      const mapped = mapUnknownError(err);
      callbacks.onStatus?.("error");
      callbacks.onError(mapped);
      throw mapped;
    }
  };

  const dispose = async () => {
    if (workerInstance) {
      const w = workerInstance;
      await sendWorkerRequest(w, (reqId) => ({
        type: "dispose",
        reqId,
      })).catch(() => {});
      terminateWorker();
    }
    await disposeMainThreadTilawa();
  };

  return { start, prewarm, dispose };
}
