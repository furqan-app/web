"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRecitation } from "@contexts/RecitationContext";
import { useVersePages } from "@hooks/use-verse-pages";
import {
  clearTilawaModelCache,
  compareWordRef,
  createTilawaTrackerEngine,
  DEFAULT_MEMORIZATION_STRICTNESS,
  formatVerseKey,
  isAbortError,
  isTilawaModelCached,
  mapTilawaWordToFurqanRef,
  resolveConcreteModelTier,
  RevealGate,
} from "@/app/lib/recitation-tracker";
import type {
  ActiveMistake,
  ActivePageWordBounds,
  DownloadProgress,
  EngineStatus,
  GateEvent,
  MemorizationStrictness,
  ModelTierPreference,
  RecitationTrackerEngine,
  ResolvedModelTier,
  RevealStrategy,
  TrackerError,
  TrackerLockState,
  TrackerModelInfo,
  TrackerSessionHandle,
  TrackerSessionOptions,
  WordRef,
} from "@/app/lib/recitation-tracker";

export const DEFAULT_SILENCE_AUTO_STOP_MS = 20_000;
export const DEFAULT_PENDING_REVEAL_FLUSH_MS = 650;
const INITIAL_NOISE_FLOOR_DB = -60;
const SPEECH_MARGIN_DB = 12;
const MIN_SPEECH_DB = -48;
const SILENCE_POLL_MS = 1000;
const EXPECTED_MODEL_BYTES: Record<ResolvedModelTier, number> = {
  lite: 24_684_101,
  full: 67_805_289,
};
const EXPECTED_REFERENCE_BYTES = 8_517_218;
const MULTI_MB_PROGRESS_THRESHOLD = 1_000_000;

export type UseRecitationTrackerOptions = {
  engine?: RecitationTrackerEngine;
  defaultTier?: ModelTierPreference;
  hasWord?: (ref: WordRef) => boolean;
  getActiveWordBounds?: () => ActivePageWordBounds | null;
  confirmWordBeforeReveal?: boolean;
  revealStrategy?: RevealStrategy;
  strictness?: MemorizationStrictness;
  pendingRevealFlushMs?: number;
  silenceTimeoutMs?: number;
};

export type UseRecitationTrackerResult = {
  status: EngineStatus;
  trackerState: TrackerLockState | null;
  downloadProgress: DownloadProgress | null;
  trackedPage: number | null;
  prefetchPage: number | null;
  blockedError: ActiveMistake | null;
  error: TrackerError | null;
  modelInfo: TrackerModelInfo | null;
  isModelCached: boolean;
  activeTier: ModelTierPreference;
  start: (options?: Omit<TrackerSessionOptions, "signal">) => Promise<void>;
  prewarm: (tier?: ModelTierPreference) => Promise<void>;
  stop: () => Promise<void>;
  cancelDownload: () => void;
  revealHint: (fallbackNextRef?: WordRef) => void;
  clearCache: () => Promise<void>;
  subscribe: (listener: (event: GateEvent) => void) => () => void;
};

function isTrackerError(error: unknown): error is TrackerError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    typeof (error as TrackerError).code === "string"
  );
}

function isSameMistake(
  a: ActiveMistake | null,
  b: ActiveMistake | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.location === b.location &&
    a.errorClass === b.errorClass &&
    a.confidence === b.confidence
  );
}

/**
 * Manages the on-device recitation tracking session lifecycle, download state,
 * QDC playback mutual exclusion, edition-aware page tracking, and the
 * imperative `RevealGate` event channel (ADR 0021 / ADR 0080).
 */
export function useRecitationTracker(
  options: UseRecitationTrackerOptions = {},
): UseRecitationTrackerResult {
  const {
    status: recitationStatus,
    stop: stopRecitationPlayback,
  } = useRecitation();
  const prevRecitationStatusRef = useRef(recitationStatus);

  const [hasStarted, setHasStarted] = useState(false);
  const { data: versePages } = useVersePages(hasStarted);

  const initialTier = options.defaultTier ?? "auto";
  const [status, setStatus] = useState<EngineStatus>("idle");
  const [trackerState, setTrackerState] = useState<TrackerLockState | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<DownloadProgress | null>(null);
  const [trackedPage, setTrackedPage] = useState<number | null>(null);
  const [prefetchPage, setPrefetchPage] = useState<number | null>(null);
  const [blockedError, setBlockedError] = useState<ActiveMistake | null>(null);
  const [error, setError] = useState<TrackerError | null>(null);
  const [modelInfo, setModelInfo] = useState<TrackerModelInfo | null>(null);
  const [isModelCached, setIsModelCached] = useState(false);
  const [activeTier, setActiveTier] =
    useState<ModelTierPreference>(initialTier);

  const ownsEngine = options.engine === undefined;
  const engineRef = useRef<RecitationTrackerEngine | null>(
    options.engine ?? null,
  );
  if (options.engine && engineRef.current !== options.engine) {
    engineRef.current = options.engine;
  }

  const getEngine = useCallback((): RecitationTrackerEngine => {
    if (!engineRef.current) {
      engineRef.current = createTilawaTrackerEngine();
    }
    return engineRef.current;
  }, []);

  const gateRef = useRef<RevealGate | null>(null);
  const hasWordRef = useRef(options.hasWord);
  hasWordRef.current = options.hasWord;
  const getActiveWordBoundsRef = useRef(options.getActiveWordBounds);
  getActiveWordBoundsRef.current = options.getActiveWordBounds;
  const confirmWordBeforeReveal = options.confirmWordBeforeReveal ?? false;
  const revealStrategy = options.revealStrategy;
  const usesStagedReveal =
    confirmWordBeforeReveal ||
    revealStrategy === "quality-gated" ||
    revealStrategy === "confirm-all";
  const strictness = options.strictness ?? DEFAULT_MEMORIZATION_STRICTNESS;
  const strictnessRef = useRef(strictness);
  strictnessRef.current = strictness;
  const pendingRevealFlushMs =
    options.pendingRevealFlushMs ?? DEFAULT_PENDING_REVEAL_FLUSH_MS;
  const silenceTimeoutMs =
    options.silenceTimeoutMs ?? DEFAULT_SILENCE_AUTO_STOP_MS;

  const getGate = useCallback((): RevealGate => {
    if (!gateRef.current) {
      gateRef.current = new RevealGate({
        hasWord: (ref) => hasWordRef.current?.(ref) ?? false,
        getActiveWordBounds: () => getActiveWordBoundsRef.current?.() ?? null,
        confirmWordBeforeReveal,
        revealStrategy,
        strictness: strictnessRef.current,
      });
    }
    return gateRef.current;
  }, [confirmWordBeforeReveal, revealStrategy]);

  useEffect(() => {
    gateRef.current?.setStrictness(strictness);
  }, [strictness]);

  const listenersRef = useRef(new Set<(event: GateEvent) => void>());
  const handleRef = useRef<TrackerSessionHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const sessionTokenRef = useRef(0);
  const isStartingRef = useRef(false);
  const cacheStateCommittedRef = useRef(false);
  const lastProgressKeyRef = useRef("");
  const stageProgressRef = useRef<{
    model?: DownloadProgress;
    reference?: DownloadProgress;
  }>({});
  const maxDownloadFractionRef = useRef(0);
  const mountedRef = useRef(true);

  const noiseFloorDbRef = useRef(INITIAL_NOISE_FLOOR_DB);
  const lastActivityAtRef = useRef(0);
  const statusRef = useRef<EngineStatus>("idle");
  const trackerStateRef = useRef<TrackerLockState | null>(null);
  const trackedPageRef = useRef<number | null>(null);
  const prefetchPageRef = useRef<number | null>(null);
  const blockedErrorRef = useRef<ActiveMistake | null>(null);
  const latestTrackedVerseKeyRef = useRef<string | null>(null);
  const latestPrefetchVerseKeyRef = useRef<string | null>(null);
  const versePagesRef = useRef(versePages);
  versePagesRef.current = versePages;
  const lastCheckedTierRef = useRef<ModelTierPreference>(initialTier);

  useEffect(() => {
    if (
      options.defaultTier !== undefined &&
      options.defaultTier !== activeTier
    ) {
      setActiveTier(options.defaultTier);
    }
  }, [activeTier, options.defaultTier]);

  useEffect(() => {
    if (!versePages) return;
    if (latestTrackedVerseKeyRef.current) {
      const resolvedTracked = versePages[latestTrackedVerseKeyRef.current];
      if (
        resolvedTracked !== undefined &&
        resolvedTracked !== trackedPageRef.current
      ) {
        trackedPageRef.current = resolvedTracked;
        setTrackedPage(resolvedTracked);
      }
    }
    if (latestPrefetchVerseKeyRef.current) {
      const resolvedPrefetch = versePages[latestPrefetchVerseKeyRef.current];
      if (
        resolvedPrefetch !== undefined &&
        resolvedPrefetch !== prefetchPageRef.current
      ) {
        prefetchPageRef.current = resolvedPrefetch;
        setPrefetchPage(resolvedPrefetch);
      }
    }
  }, [versePages]);

  useEffect(() => {
    const tierChanged = lastCheckedTierRef.current !== activeTier;
    lastCheckedTierRef.current = activeTier;
    if (statusRef.current !== "idle") {
      return;
    }
    let active = true;
    if (tierChanged) {
      cacheStateCommittedRef.current = false;
    }
    const concreteTier = resolveConcreteModelTier(activeTier);
    void isTilawaModelCached(concreteTier).then((cached) => {
      if (active && !cacheStateCommittedRef.current) {
        setIsModelCached(cached);
      }
    });
    return () => {
      active = false;
    };
  }, [activeTier]);

  const emitGateEvents = useCallback(
    (events: GateEvent[]) => {
      if (events.length === 0) return;

      for (const event of events) {
        listenersRef.current.forEach((listener) => listener(event));

        if (event.type === "reveal") {
          latestTrackedVerseKeyRef.current = event.verseKey;
          latestPrefetchVerseKeyRef.current = event.verseKey;
          const rawPage = versePagesRef.current?.[event.verseKey];
          if (rawPage !== undefined) {
            const bounds = getActiveWordBoundsRef.current?.() ?? null;
            const page =
              bounds !== null &&
              compareWordRef(event.ref, bounds.last) > 0 &&
              event.ref.surah === bounds.last.surah &&
              event.ref.ayah === bounds.last.ayah
                ? Math.min(604, rawPage + 1)
                : rawPage;
            if (page !== trackedPageRef.current) {
              trackedPageRef.current = page;
              setTrackedPage(page);
            }
          }
        }
      }

      const nextBlocked = getGate().getSnapshot().blockedError;
      if (!isSameMistake(blockedErrorRef.current, nextBlocked)) {
        blockedErrorRef.current = nextBlocked;
        setBlockedError(nextBlocked);
      }
    },
    [getGate],
  );

  const clearPendingFlushTimer = useCallback(() => {
    if (pendingFlushTimerRef.current !== null) {
      clearTimeout(pendingFlushTimerRef.current);
      pendingFlushTimerRef.current = null;
    }
  }, []);

  const syncPendingFlushTimer = useCallback(
    (token: number) => {
      clearPendingFlushTimer();
      const gate = getGate();
      if (
        !usesStagedReveal ||
        pendingRevealFlushMs <= 0 ||
        (!gate.hasPendingReveal() && !gate.hasSuspectedErrors())
      ) {
        return;
      }
      pendingFlushTimerRef.current = setTimeout(() => {
        pendingFlushTimerRef.current = null;
        if (
          sessionTokenRef.current !== token ||
          !mountedRef.current ||
          statusRef.current !== "listening"
        ) {
          return;
        }
        const activeGate = getGate();
        const revealEvents = activeGate.flushPendingReveal();
        if (revealEvents.length > 0) {
          emitGateEvents(revealEvents);
        }
        if (activeGate.hasSuspectedErrors()) {
          emitGateEvents(activeGate.promoteSuspectedErrors());
        }
      }, pendingRevealFlushMs);
    },
    [
      clearPendingFlushTimer,
      emitGateEvents,
      getGate,
      pendingRevealFlushMs,
      usesStagedReveal,
    ],
  );

  const subscribe = useCallback(
    (listener: (event: GateEvent) => void): (() => void) => {
      listenersRef.current.add(listener);
      return () => {
        listenersRef.current.delete(listener);
      };
    },
    [],
  );

  const start = useCallback(
    async (sessionOptions: Omit<TrackerSessionOptions, "signal"> = {}) => {
      if (
        isStartingRef.current ||
        statusRef.current === "downloading" ||
        statusRef.current === "warming-up" ||
        statusRef.current === "listening"
      ) {
        return;
      }

      isStartingRef.current = true;
      try {
        if (handleRef.current) {
          handleRef.current.dispose();
          handleRef.current = null;
        }

        if (recitationStatus === "playing" || recitationStatus === "loading") {
          stopRecitationPlayback();
        }

        const {
          onProgress: callerOnProgress,
          onLevel: callerOnLevel,
          ...engineOptions
        } = sessionOptions;
        const tier = engineOptions.tier ?? activeTier;
        if (tier !== activeTier) {
          setActiveTier(tier);
        }

        setHasStarted(true);
        setError(null);
        setDownloadProgress(null);
        lastProgressKeyRef.current = "";
        stageProgressRef.current = {};
        maxDownloadFractionRef.current = 0;
        noiseFloorDbRef.current = INITIAL_NOISE_FLOOR_DB;
        lastActivityAtRef.current = Date.now();
        trackerStateRef.current = null;
        setTrackerState(null);
        trackedPageRef.current = null;
        prefetchPageRef.current = null;
        latestTrackedVerseKeyRef.current = null;
        latestPrefetchVerseKeyRef.current = null;
        setTrackedPage(null);
        setPrefetchPage(null);
        blockedErrorRef.current = null;
        setBlockedError(null);
        emitGateEvents(getGate().reset());

        const token = ++sessionTokenRef.current;
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const updateStatus = (next: EngineStatus) => {
          if (sessionTokenRef.current !== token || !mountedRef.current) return;
          if (next === "listening") {
            lastActivityAtRef.current = Date.now();
          }
          statusRef.current = next;
          setStatus(next);
        };

        try {
          const handle = await getEngine().start(
            {
              ...engineOptions,
              tier,
              signal: controller.signal,
              onLevel: (db) => {
                callerOnLevel?.(db);
                if (
                  sessionTokenRef.current !== token ||
                  statusRef.current !== "listening"
                ) {
                  return;
                }
                const floor = noiseFloorDbRef.current;
                const isSpeech =
                  db > floor + SPEECH_MARGIN_DB && db > MIN_SPEECH_DB;
                if (isSpeech) {
                  lastActivityAtRef.current = Date.now();
                  const activeGate = getGate();
                  if (
                    activeGate.hasPendingReveal() ||
                    activeGate.hasSuspectedErrors()
                  ) {
                    syncPendingFlushTimer(token);
                  }
                } else {
                  const rate = db < floor ? 0.2 : 0.01;
                  noiseFloorDbRef.current = floor + (db - floor) * rate;
                }
              },
            },
            {
              onStatus: updateStatus,
              onProgress: (progress) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                callerOnProgress?.(progress);
                if (progress.stage === "warmup") {
                  return;
                }

                stageProgressRef.current[progress.stage] = progress;
                let modelStage = stageProgressRef.current.model;
                let refStage = stageProgressRef.current.reference;

                if (progress.total >= MULTI_MB_PROGRESS_THRESHOLD) {
                  const concreteTier = resolveConcreteModelTier(tier);
                  if (modelStage && !refStage) {
                    refStage = {
                      stage: "reference",
                      loaded: 0,
                      total: EXPECTED_REFERENCE_BYTES,
                      fraction: 0,
                      fromCache: false,
                    };
                  } else if (refStage && !modelStage) {
                    modelStage = {
                      stage: "model",
                      loaded: 0,
                      total: EXPECTED_MODEL_BYTES[concreteTier],
                      fraction: 0,
                      fromCache: false,
                    };
                  }
                }

                const stages = [modelStage, refStage].filter(
                  (s): s is DownloadProgress => s !== undefined,
                );
                const networkStages = stages.filter((s) => !s.fromCache);
                const activeStages =
                  networkStages.length > 0 ? networkStages : stages;

                let total = 0;
                let loaded = 0;
                for (const s of activeStages) {
                  total += s.total;
                  loaded += Math.min(s.loaded, s.total);
                }

                const rawFraction =
                  total > 0 ? Math.min(1, loaded / total) : progress.fraction;
                const fraction = Math.max(
                  maxDownloadFractionRef.current,
                  rawFraction,
                );
                maxDownloadFractionRef.current = fraction;

                const allFromCache =
                  stages.length > 0 && stages.every((s) => s.fromCache);
                const key = `${Math.floor(fraction * 100)}:${allFromCache}`;
                if (key !== lastProgressKeyRef.current) {
                  lastProgressKeyRef.current = key;
                  setDownloadProgress({
                    stage: progress.stage,
                    loaded,
                    total,
                    fraction,
                    fromCache: allFromCache,
                  });
                }
              },
              onModelReady: (info) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                cacheStateCommittedRef.current = true;
                setModelInfo(info);
                setIsModelCached(true);
              },
              onPosition: (update) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                if (trackerStateRef.current !== update.state) {
                  trackerStateRef.current = update.state;
                  setTrackerState(update.state);
                }
                if (update.word) {
                  const mappedRef = mapTilawaWordToFurqanRef(update.word);
                  const verseKey = formatVerseKey(mappedRef);
                  latestPrefetchVerseKeyRef.current = verseKey;
                  const candidatePage = versePagesRef.current?.[verseKey];
                  if (
                    candidatePage !== undefined &&
                    candidatePage !== prefetchPageRef.current
                  ) {
                    prefetchPageRef.current = candidatePage;
                    setPrefetchPage(candidatePage);
                  }
                  if (
                    update.state === "locked" &&
                    trackedPageRef.current === null &&
                    getGate().getSnapshot().blockedError === null
                  ) {
                    const bounds = getActiveWordBoundsRef.current?.() ?? null;
                    const onVisiblePage =
                      bounds !== null &&
                      compareWordRef(mappedRef, bounds.first) >= 0 &&
                      compareWordRef(mappedRef, bounds.last) <= 0;
                    if (!onVisiblePage) {
                      latestTrackedVerseKeyRef.current = verseKey;
                      if (candidatePage !== undefined) {
                        trackedPageRef.current = candidatePage;
                        setTrackedPage(candidatePage);
                      }
                    }
                  }
                }
                const events = getGate().handlePosition(update);
                if (events.length > 0) {
                  lastActivityAtRef.current = Date.now();
                }
                emitGateEvents(events);
                syncPendingFlushTimer(token);
              },
              onChecker: (update) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                emitGateEvents(getGate().handleChecker(update));
                syncPendingFlushTimer(token);
              },
              onError: (trackerErr) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                clearPendingFlushTimer();
                const staleHandle = handleRef.current;
                handleRef.current = null;
                staleHandle?.dispose();
                statusRef.current = "error";
                setStatus("error");
                setError(trackerErr);
              },
              onSessionEnded: () => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                clearPendingFlushTimer();
                handleRef.current = null;
                if (statusRef.current !== "error") {
                  statusRef.current = "idle";
                  setStatus("idle");
                  trackerStateRef.current = null;
                  setTrackerState(null);
                  prefetchPageRef.current = null;
                  setPrefetchPage(null);
                }
              },
            },
          );

          if (sessionTokenRef.current !== token || !mountedRef.current) {
            handle.dispose();
            return;
          }

          handleRef.current = handle;
        } catch (err) {
          if (sessionTokenRef.current !== token || !mountedRef.current) {
            return;
          }
          if (isAbortError(err)) {
            statusRef.current = "idle";
            setStatus("idle");
            setDownloadProgress(null);
            return;
          }
          statusRef.current = "error";
          setStatus("error");
          setError(
            isTrackerError(err)
              ? err
              : {
                  code: "inference-failed",
                  message: err instanceof Error ? err.message : String(err),
                },
          );
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
        }
      } finally {
        isStartingRef.current = false;
      }
    },
    [
      activeTier,
      clearPendingFlushTimer,
      emitGateEvents,
      getEngine,
      getGate,
      recitationStatus,
      stopRecitationPlayback,
      syncPendingFlushTimer,
    ],
  );

  const stop = useCallback(async () => {
    clearPendingFlushTimer();
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    const handle = handleRef.current;
    handleRef.current = null;

    // Drain final session events emitted during mic.stop() before invalidating
    // sessionTokenRef and resetting hook/gate state.
    if (handle) {
      await handle.stop();
    }

    clearPendingFlushTimer();
    sessionTokenRef.current += 1;
    lastProgressKeyRef.current = "";
    stageProgressRef.current = {};
    maxDownloadFractionRef.current = 0;

    if (!mountedRef.current) return;

    statusRef.current = "idle";
    setStatus("idle");
    trackerStateRef.current = null;
    setTrackerState(null);
    setDownloadProgress(null);
    trackedPageRef.current = null;
    prefetchPageRef.current = null;
    latestTrackedVerseKeyRef.current = null;
    latestPrefetchVerseKeyRef.current = null;
    setTrackedPage(null);
    setPrefetchPage(null);
    blockedErrorRef.current = null;
    setBlockedError(null);
    emitGateEvents(getGate().reset());
  }, [clearPendingFlushTimer, emitGateEvents, getGate]);

  const cancelDownload = useCallback(() => {
    if (statusRef.current !== "downloading" && !abortControllerRef.current) {
      return;
    }
    clearPendingFlushTimer();
    sessionTokenRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastProgressKeyRef.current = "";
    stageProgressRef.current = {};
    maxDownloadFractionRef.current = 0;
    statusRef.current = "idle";
    setStatus("idle");
    setDownloadProgress(null);
  }, [clearPendingFlushTimer]);

  const revealHint = useCallback(
    (fallbackNextRef?: WordRef) => {
      clearPendingFlushTimer();
      if (statusRef.current === "listening") {
        lastActivityAtRef.current = Date.now();
      }
      emitGateEvents(getGate().revealHint(fallbackNextRef));
    },
    [clearPendingFlushTimer, emitGateEvents, getGate],
  );

  const prewarm = useCallback(
    async (tier?: ModelTierPreference) => {
      try {
        await getEngine().prewarm?.(tier ?? activeTier);
      } catch {
        // Background pre-warming is best-effort and must never surface an error.
      }
    },
    [activeTier, getEngine],
  );

  useEffect(() => {
    if (status !== "listening" || silenceTimeoutMs <= 0) {
      return;
    }
    const interval = setInterval(() => {
      if (Date.now() - lastActivityAtRef.current >= silenceTimeoutMs) {
        void stop();
      }
    }, SILENCE_POLL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [silenceTimeoutMs, status, stop]);

  // Bidirectional mutual exclusion: if QDC audio playback begins from any
  // surface (e.g., MarkModal "Play from here"), release the mic immediately.
  useEffect(() => {
    const prev = prevRecitationStatusRef.current;
    prevRecitationStatusRef.current = recitationStatus;
    const wasReciting = prev === "playing" || prev === "loading";
    const isReciting =
      recitationStatus === "playing" || recitationStatus === "loading";
    if (!wasReciting && isReciting && statusRef.current !== "idle") {
      void stop();
    }
  }, [recitationStatus, stop]);

  const clearCache = useCallback(async () => {
    await stop();
    if (ownsEngine && engineRef.current) {
      await engineRef.current.dispose();
    }
    await clearTilawaModelCache();
    cacheStateCommittedRef.current = true;
    if (mountedRef.current) {
      setModelInfo(null);
      setIsModelCached(false);
    }
  }, [ownsEngine, stop]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingFlushTimer();
      sessionTokenRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      handleRef.current?.dispose();
      handleRef.current = null;
      if (ownsEngine && engineRef.current) {
        void engineRef.current.dispose();
      }
    };
  }, [clearPendingFlushTimer, ownsEngine]);

  return {
    status,
    trackerState,
    downloadProgress,
    trackedPage,
    prefetchPage,
    blockedError,
    error,
    modelInfo,
    isModelCached,
    activeTier,
    start,
    prewarm,
    stop,
    cancelDownload,
    revealHint,
    clearCache,
    subscribe,
  };
}
