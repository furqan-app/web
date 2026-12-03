import type {
  CapabilityEvent,
  CheckerEvent,
  LoadProgress as TilawaLoadProgress,
  MemorizationPassage,
  Microphone,
  PositionEvent,
  SessionPolicy,
  Tilawa,
  TilawaOptions,
  TilawaSession,
} from "@tilawa/core";
import type { PreparedMicrophone } from "@tilawa/core/web";
import { isTilawaModelCached } from "@/app/lib/recitation-tracker/model-cache";
import type {
  ModelTierPreference,
  RawCheckerUpdate,
  RawPositionUpdate,
  RecitationTrackerEngine,
  TrackerEngineCallbacks,
  TrackerError,
  TrackerErrorCode,
  TrackerSessionHandle,
  TrackerSessionOptions,
} from "@/app/lib/recitation-tracker/types";

export type TilawaWebModule = {
  createTilawa: (options?: TilawaOptions) => Promise<Tilawa>;
  prepareMicrophone: () => PreparedMicrophone;
};

const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};

const DEFAULT_SESSION_POLICY: SessionPolicy = {
  confirm: { after: "next-word" },
  countSelfCorrections: false,
  // Floor matches `strict` strictness (0.42) so RevealGate filters events
  // live across all 3 strictness levels without restarting the mic.
  minConfidence: 0.42,
};

function createTrackedError(code: TrackerErrorCode, message: string): TrackerError {
  return { code, message };
}

function getErrorClassName(error: unknown): string {
  if (!(error instanceof Error)) return "";
  return error.constructor?.name ?? "";
}

/** Checks whether an error represents a user-triggered or signal-triggered abort. */
export function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError";
}

function isSessionEndedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "SessionEndedError" ||
    getErrorClassName(error) === "SessionEndedError"
  );
}

function mapUnknownError(error: unknown): TrackerError {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    typeof (error as TrackerError).code === "string" &&
    typeof (error as TrackerError).message === "string"
  ) {
    return error as TrackerError;
  }

  const errObj = error instanceof Error ? error : null;
  const name = errObj?.name ?? "";
  const ctorName = getErrorClassName(error);
  const message = errObj?.message ?? String(error);

  if (
    (name === "MicrophoneError" || ctorName === "MicrophoneError") &&
    "reason" in (errObj as object)
  ) {
    const reason = (errObj as { reason?: unknown }).reason;
    if (reason === "denied") return createTrackedError("mic-denied", message);
    if (reason === "insecure-context") {
      return createTrackedError("insecure-context", message);
    }
    return createTrackedError("mic-unavailable", message);
  }

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return createTrackedError("mic-denied", message);
  }

  if (name === "SecurityError") {
    const code: TrackerErrorCode =
      globalThis.isSecureContext === false ? "insecure-context" : "mic-denied";
    return createTrackedError(code, message);
  }

  if (
    name === "TilawaLoadError" ||
    ctorName === "TilawaLoadError" ||
    name === "ModelBudgetError" ||
    ctorName === "ModelBudgetError" ||
    name === "ModelIntegrityError" ||
    ctorName === "ModelIntegrityError"
  ) {
    const isOffline =
      typeof navigator !== "undefined" && navigator.onLine === false;
    return createTrackedError(
      isOffline ? "offline-model-missing" : "model-load-failed",
      message,
    );
  }

  return createTrackedError("inference-failed", message);
}

/**
 * Acquires AudioContext + getUserMedia synchronously inside the caller's tap
 * handler before any `await` (including dynamic `import("@tilawa/core/web")`),
 * preserving iOS Safari user-gesture activation on the very first download.
 */
function acquirePreparedMicrophoneSync(
  loadedModule: TilawaWebModule | null,
): PreparedMicrophone {
  if (loadedModule) {
    return loadedModule.prepareMicrophone();
  }

  const nav = globalThis.navigator;
  if (!nav?.mediaDevices?.getUserMedia) {
    if (globalThis.isSecureContext === false) {
      throw createTrackedError(
        "insecure-context",
        "Microphone capture requires a secure context (HTTPS or localhost).",
      );
    }
    throw createTrackedError(
      "mic-unavailable",
      "Microphone capture API is unavailable in this environment.",
    );
  }

  const AudioCtx = globalThis.AudioContext;
  if (!AudioCtx) {
    throw createTrackedError(
      "mic-unavailable",
      "AudioContext is unavailable in this environment.",
    );
  }

  const context = new AudioCtx();
  void context.resume().catch(() => {});
  const stream = nav.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
  stream.catch(() => {});

  let released = false;
  return {
    context,
    stream,
    release() {
      if (released) return;
      released = true;
      void stream.then(
        (s) => s.getTracks().forEach((t) => t.stop()),
        () => {},
      );
      void context.close().catch(() => {});
    },
  };
}

function toRawPositionUpdate(event: PositionEvent): RawPositionUpdate {
  const best = event.observed[0];
  return {
    state: event.state,
    word: best ? best.word : null,
    spanStart: best ? best.span.start : null,
    per: best?.per,
    cost: best?.cost,
    hold: event.hold === "start",
  };
}

function toRawCheckerUpdate(event: CheckerEvent): RawCheckerUpdate {
  return {
    id: event.id,
    state: event.state,
    errorClass: event.errorClass,
    location: event.location,
    expected: event.expected,
    observed: event.observed,
    confidence: event.confidence,
  };
}

export type CreateTilawaAdapterOptions = {
  loadModule?: () => Promise<TilawaWebModule>;
  checkModelCached?: (tier?: ModelTierPreference) => Promise<boolean>;
};

const defaultLoadModule = (): Promise<TilawaWebModule> =>
  import("@tilawa/core/web") as Promise<TilawaWebModule>;

/**
 * Creates a lazy-loaded, provider-agnostic `RecitationTrackerEngine` backed by
 * `@tilawa/core/web`. No WASM or model bytes are imported or fetched until `start()`.
 */
export function createTilawaTrackerEngine(
  adapterOptions: CreateTilawaAdapterOptions = {},
): RecitationTrackerEngine {
  const loadModule = adapterOptions.loadModule ?? defaultLoadModule;
  const checkModelCached =
    adapterOptions.checkModelCached ?? isTilawaModelCached;

  let loadedModule: TilawaWebModule | null = null;
  let tilawaInstance: Tilawa | null = null;
  let tilawaTier: ModelTierPreference | null = null;

  const dispose = async () => {
    const instance = tilawaInstance;
    tilawaInstance = null;
    tilawaTier = null;
    if (instance) {
      await instance.dispose();
    }
  };

  const loadTilawaForSession = async (
    tier: ModelTierPreference,
    cached: boolean,
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ): Promise<Tilawa> => {
    callbacks.onStatus?.(
      cached || tilawaInstance ? "warming-up" : "downloading",
    );

    if (!loadedModule) {
      loadedModule = await loadModule();
    }

    if (tilawaInstance && tilawaTier !== tier) {
      await dispose();
    }

    if (!tilawaInstance) {
      tilawaInstance = await loadedModule.createTilawa({
        tier,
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
      tilawaTier = tier;
    }

    return tilawaInstance;
  };

  const start = async (
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ): Promise<TrackerSessionHandle> => {
    if (options.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const tier: ModelTierPreference = options.tier ?? "auto";
    let prepared: PreparedMicrophone | null = null;

    try {
      prepared = acquirePreparedMicrophoneSync(loadedModule);

      const cached = await checkModelCached(tier);
      if (
        !cached &&
        !tilawaInstance &&
        typeof navigator !== "undefined" &&
        navigator.onLine === false
      ) {
        throw createTrackedError(
          "offline-model-missing",
          "Cannot download the speech model while offline.",
        );
      }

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

  return { start, dispose };
}
