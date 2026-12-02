"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRecitation } from "@contexts/RecitationContext";
import { useVersePages } from "@hooks/use-verse-pages";
import {
  clearTilawaModelCache,
  createTilawaTrackerEngine,
  isAbortError,
  isTilawaModelCached,
  RevealGate,
} from "@/app/lib/recitation-tracker";
import type {
  ActiveMistake,
  DownloadProgress,
  EngineStatus,
  GateEvent,
  ModelTierPreference,
  RecitationTrackerEngine,
  TrackerError,
  TrackerLockState,
  TrackerModelInfo,
  TrackerSessionHandle,
  TrackerSessionOptions,
} from "@/app/lib/recitation-tracker";

export type UseRecitationTrackerOptions = {
  engine?: RecitationTrackerEngine;
  defaultTier?: ModelTierPreference;
};

export type UseRecitationTrackerResult = {
  status: EngineStatus;
  trackerState: TrackerLockState | null;
  downloadProgress: DownloadProgress | null;
  trackedPage: number | null;
  blockedError: ActiveMistake | null;
  error: TrackerError | null;
  modelInfo: TrackerModelInfo | null;
  isModelCached: boolean;
  activeTier: ModelTierPreference;
  start: (options?: Omit<TrackerSessionOptions, "signal">) => Promise<void>;
  stop: () => Promise<void>;
  cancelDownload: () => void;
  revealHint: () => void;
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

  const [hasStarted, setHasStarted] = useState(false);
  const { data: versePages } = useVersePages(hasStarted);

  const initialTier = options.defaultTier ?? "auto";
  const [status, setStatus] = useState<EngineStatus>("idle");
  const [trackerState, setTrackerState] = useState<TrackerLockState | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<DownloadProgress | null>(null);
  const [trackedPage, setTrackedPage] = useState<number | null>(null);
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
  const getGate = useCallback((): RevealGate => {
    if (!gateRef.current) {
      gateRef.current = new RevealGate();
    }
    return gateRef.current;
  }, []);

  const listenersRef = useRef(new Set<(event: GateEvent) => void>());
  const handleRef = useRef<TrackerSessionHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sessionTokenRef = useRef(0);
  const isStartingRef = useRef(false);
  const cacheStateCommittedRef = useRef(false);
  const lastProgressKeyRef = useRef("");
  const mountedRef = useRef(true);

  const statusRef = useRef<EngineStatus>("idle");
  const trackerStateRef = useRef<TrackerLockState | null>(null);
  const trackedPageRef = useRef<number | null>(null);
  const blockedErrorRef = useRef<ActiveMistake | null>(null);
  const latestVerseKeyRef = useRef<string | null>(null);
  const versePagesRef = useRef(versePages);
  versePagesRef.current = versePages;

  useEffect(() => {
    if (!versePages || !latestVerseKeyRef.current) return;
    const resolved = versePages[latestVerseKeyRef.current];
    if (resolved !== undefined && resolved !== trackedPageRef.current) {
      trackedPageRef.current = resolved;
      setTrackedPage(resolved);
    }
  }, [versePages]);

  useEffect(() => {
    let active = true;
    void isTilawaModelCached(initialTier).then((cached) => {
      if (active && !cacheStateCommittedRef.current) {
        setIsModelCached(cached);
      }
    });
    return () => {
      active = false;
    };
  }, [initialTier]);

  const emitGateEvents = useCallback(
    (events: GateEvent[]) => {
      if (events.length === 0) return;

      for (const event of events) {
        listenersRef.current.forEach((listener) => listener(event));

        if (event.type === "reveal") {
          latestVerseKeyRef.current = event.verseKey;
          const page = versePagesRef.current?.[event.verseKey];
          if (page !== undefined && page !== trackedPageRef.current) {
            trackedPageRef.current = page;
            setTrackedPage(page);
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

        const { onProgress: callerOnProgress, ...engineOptions } =
          sessionOptions;
        const tier = engineOptions.tier ?? activeTier;
        if (tier !== activeTier) {
          setActiveTier(tier);
        }

        setHasStarted(true);
        setError(null);
        setDownloadProgress(null);
        lastProgressKeyRef.current = "";
        trackerStateRef.current = null;
        setTrackerState(null);
        trackedPageRef.current = null;
        latestVerseKeyRef.current = null;
        setTrackedPage(null);
        blockedErrorRef.current = null;
        setBlockedError(null);
        emitGateEvents(getGate().reset());

        const token = ++sessionTokenRef.current;
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const updateStatus = (next: EngineStatus) => {
          if (sessionTokenRef.current !== token || !mountedRef.current) return;
          statusRef.current = next;
          setStatus(next);
        };

        try {
          const handle = await getEngine().start(
            {
              ...engineOptions,
              tier,
              signal: controller.signal,
            },
            {
              onStatus: updateStatus,
              onProgress: (progress) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                callerOnProgress?.(progress);
                const key = `${progress.stage}:${progress.fromCache}:${Math.floor(progress.fraction * 100)}`;
                if (key !== lastProgressKeyRef.current) {
                  lastProgressKeyRef.current = key;
                  setDownloadProgress(progress);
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
                emitGateEvents(getGate().handlePosition(update));
              },
              onChecker: (update) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                emitGateEvents(getGate().handleChecker(update));
              },
              onError: (trackerErr) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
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
                handleRef.current = null;
                if (statusRef.current !== "error") {
                  statusRef.current = "idle";
                  setStatus("idle");
                  trackerStateRef.current = null;
                  setTrackerState(null);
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
      emitGateEvents,
      getEngine,
      getGate,
      recitationStatus,
      stopRecitationPlayback,
    ],
  );

  const stop = useCallback(async () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    const handle = handleRef.current;
    handleRef.current = null;

    // Drain final session events emitted during mic.stop() before invalidating
    // sessionTokenRef and resetting hook/gate state.
    if (handle) {
      await handle.stop();
    }

    sessionTokenRef.current += 1;
    lastProgressKeyRef.current = "";

    if (!mountedRef.current) return;

    statusRef.current = "idle";
    setStatus("idle");
    trackerStateRef.current = null;
    setTrackerState(null);
    setDownloadProgress(null);
    trackedPageRef.current = null;
    latestVerseKeyRef.current = null;
    setTrackedPage(null);
    blockedErrorRef.current = null;
    setBlockedError(null);
    emitGateEvents(getGate().reset());
  }, [emitGateEvents, getGate]);

  const cancelDownload = useCallback(() => {
    if (statusRef.current !== "downloading" && !abortControllerRef.current) {
      return;
    }
    sessionTokenRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastProgressKeyRef.current = "";
    statusRef.current = "idle";
    setStatus("idle");
    setDownloadProgress(null);
  }, []);

  const revealHint = useCallback(() => {
    emitGateEvents(getGate().revealHint());
  }, [emitGateEvents, getGate]);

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
      sessionTokenRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      handleRef.current?.dispose();
      handleRef.current = null;
      if (ownsEngine && engineRef.current) {
        void engineRef.current.dispose();
      }
    };
  }, [ownsEngine]);

  return {
    status,
    trackerState,
    downloadProgress,
    trackedPage,
    blockedError,
    error,
    modelInfo,
    isModelCached,
    activeTier,
    start,
    stop,
    cancelDownload,
    revealHint,
    clearCache,
    subscribe,
  };
}
