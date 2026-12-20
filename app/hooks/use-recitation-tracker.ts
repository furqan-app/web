"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRecitation } from "@contexts/RecitationContext";
import { useVersePages } from "@hooks/use-verse-pages";
import {
  clearTilawaModelCache,
  compareWordRef,
  createTajweedFormerTrackerEngine,
  createTilawaTrackerEngine,
  DEFAULT_MEMORIZATION_STRICTNESS,
  formatVerseKey,
  formatWordLocation,
  isAbortError,
  isTilawaModelCached,
  isTilawaOrtRuntimeCached,
  mapTilawaWordToFurqanRef,
  resetTajweedFormerModelCache,
  resolveConcreteModelTier,
  RevealGate,
} from "@/app/lib/recitation-tracker";
import type { TajweedFormerSharingLike } from "@/app/lib/recitation-tracker/tajweedformer-adapter";
import { recordDevTraceEvent } from "@/app/lib/recitation-tracker/tajweedformer-dev-trace";
import type {
  ActiveMistake,
  ActivePageWordBounds,
  DownloadProgress,
  EngineStatus,
  GateEvent,
  GateResolveReason,
  MemorizationEngineId,
  MemorizationStrictness,
  ModelTierPreference,
  SessionSummaryData,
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
export const QURANLAB_SHARING_ASK_SETTLE_MS = 3_000;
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

export type MistakeCounts = { major: number; tajweed: number };
export type SharingAvailability =
  | "unknown"
  | "available"
  | "unavailable"
  | "error";

export type UseRecitationTrackerOptions = {
  engine?: RecitationTrackerEngine;
  engineId?: MemorizationEngineId;
  defaultTier?: ModelTierPreference;
  hasWord?: (ref: WordRef) => boolean;
  getActiveWordBounds?: () => ActivePageWordBounds | null;
  getActivePageWordBounds?: (
    reference?: WordRef | null,
  ) => ActivePageWordBounds | null;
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
  mistakeCounts: MistakeCounts;
  latestMistake: ActiveMistake | null;
  getMistakeAtLocation?: (location: string) => ActiveMistake | null;
  sessionSummary: SessionSummaryData | null;
  openSessionSummary?: () => void;
  dismissSessionSummary: () => void;
  fallbackAvailable: boolean;
  fallbackTier?: ResolvedModelTier | null;
  sharingAvailable: boolean;
  sharingAvailability: SharingAvailability;
  sharingOn: boolean;
  refreshSharing?: () => Promise<void>;
  setSharing: (on: boolean) => Promise<void>;
  deleteSharedRecordings: () => Promise<void>;
  start: (options?: Omit<TrackerSessionOptions, "signal">) => Promise<void>;
  prewarm: (tier?: ModelTierPreference) => Promise<void>;
  stop: () => Promise<void>;
  cancelDownload: () => void;
  revealHint: (fallbackNextRef?: WordRef) => void;
  clearCache: () => Promise<void>;
  subscribe: (listener: (event: GateEvent) => void) => () => void;
  subscribeAudioLevel?: (listener: (level: number) => void) => () => void;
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

function isTajweedSeverity(mistake: Pick<ActiveMistake, "severity" | "errorClass">): boolean {
  return (
    mistake.severity === "tajweed" ||
    mistake.errorClass.startsWith("tajweed_") ||
    mistake.errorClass === "madd_short" ||
    mistake.errorClass === "madd_long"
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
  const [mistakeCounts, setMistakeCounts] = useState<MistakeCounts>({
    major: 0,
    tajweed: 0,
  });
  const [latestMistake, setLatestMistake] = useState<ActiveMistake | null>(null);
  const [sessionSummary, setSessionSummary] =
    useState<SessionSummaryData | null>(null);
  const [fallbackAvailable, setFallbackAvailable] = useState(false);
  const [fallbackTier, setFallbackTier] = useState<ResolvedModelTier | null>(
    null,
  );
  const [sharingAvailable, setSharingAvailable] = useState(false);
  const [sharingAvailability, setSharingAvailability] =
    useState<SharingAvailability>("unknown");
  const [sharingOn, setSharingOn] = useState(false);

  const ownsEngine = options.engine === undefined;
  const engineId: MemorizationEngineId = options.engineId ?? "tilawa";
  const engineIdRef = useRef<MemorizationEngineId>(engineId);
  engineIdRef.current = engineId;
  const engineRef = useRef<RecitationTrackerEngine | null>(
    options.engine ?? null,
  );
  if (options.engine && engineRef.current !== options.engine) {
    engineRef.current = options.engine;
  }
  const getActiveWordBoundsRefForEngine = useRef(options.getActiveWordBounds);
  getActiveWordBoundsRefForEngine.current = options.getActiveWordBounds;
  const getActivePageWordBoundsRefForEngine = useRef(
    options.getActivePageWordBounds,
  );
  getActivePageWordBoundsRefForEngine.current = options.getActivePageWordBounds;

  const getEngine = useCallback((): RecitationTrackerEngine => {
    if (!engineRef.current) {
      engineRef.current =
        engineIdRef.current === "tajweedformer"
          ? createTajweedFormerTrackerEngine({
              getActiveWordBounds: () =>
                getActiveWordBoundsRefForEngine.current?.() ?? null,
              getActivePageWordBounds: (reference) =>
                getActivePageWordBoundsRefForEngine.current?.(reference) ??
                null,
            })
          : createTilawaTrackerEngine();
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
        wordMapper:
          engineIdRef.current === "tajweedformer"
            ? (ref) => ref
            : mapTilawaWordToFurqanRef,
        maxRewindAyahs: engineIdRef.current === "tajweedformer" ? 2 : 1,
      });
    }
    return gateRef.current;
  }, [confirmWordBeforeReveal, revealStrategy]);

  useEffect(() => {
    gateRef.current?.setStrictness(strictness);
    engineRef.current?.setStrictness?.(strictness);
  }, [strictness]);

  const listenersRef = useRef(new Set<(event: GateEvent) => void>());
  const audioLevelListenersRef = useRef(new Set<(level: number) => void>());
  const handleRef = useRef<TrackerSessionHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const sharingAskTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const mistakeLedgerRef = useRef(new Map<string, ActiveMistake>());
  const resolvedMistakeLedgerRef = useRef(new Map<string, ActiveMistake>());
  const recitedWordsRef = useRef(new Set<string>());
  const summaryBuiltRef = useRef(false);
  const sharingClientRef = useRef<{ sharing?: TajweedFormerSharingLike } | null>(
    null,
  );
  const engineIdRefForSummary = useRef<MemorizationEngineId>(engineId);
  engineIdRefForSummary.current = engineId;

  const syncMistakeCounts = useCallback(() => {
    let major = 0;
    let tajweed = 0;
    mistakeLedgerRef.current.forEach((mistake) => {
      if (isTajweedSeverity(mistake)) tajweed += 1;
      else major += 1;
    });
    setMistakeCounts((prev) =>
      prev.major === major && prev.tajweed === tajweed
        ? prev
        : { major, tajweed },
    );
  }, []);

  const matchesMistakeBucket = useCallback(
    (a: ActiveMistake, b: ActiveMistake): boolean => {
      if (a.location !== b.location) return false;
      const aTajweed = isTajweedSeverity(a);
      const bTajweed = isTajweedSeverity(b);
      if (!aTajweed && !bTajweed) return true;
      return aTajweed && bTajweed && a.errorClass === b.errorClass;
    },
    [],
  );

  const upsertLedgerMistake = useCallback(
    (rawMistake: ActiveMistake, announce: boolean) => {
      let mistake = rawMistake;
      if (
        (!mistake.expected || mistake.pageNumber === undefined) &&
        typeof document !== "undefined"
      ) {
        const el = document.querySelector<HTMLElement>(
          `.fq-qword[data-fq-word="${mistake.location}"]`,
        );
        if (!mistake.expected) {
          const text =
            el?.getAttribute("data-fq-word-text")?.trim() ||
            el?.textContent?.trim();
          if (text) mistake = { ...mistake, expected: text };
        }
        if (mistake.pageNumber === undefined) {
          const parsedPage = Number(el?.getAttribute("data-fq-word-page"));
          if (Number.isFinite(parsedPage) && parsedPage > 0) {
            mistake = { ...mistake, pageNumber: parsedPage };
          }
        }
      }
      // Deduplicate per word location: at most one active major mistake per
      // word, and at most one Tajweed remark per (location, errorClass), while
      // keeping major and Tajweed mistakes independent on the same word.
      mistakeLedgerRef.current.forEach((existing, key) => {
        if (key !== mistake.id && matchesMistakeBucket(existing, mistake)) {
          mistakeLedgerRef.current.delete(key);
        }
      });
      // A fresh occurrence supersedes any archived resolved entry in the same bucket.
      resolvedMistakeLedgerRef.current.forEach((existing, key) => {
        if (key === mistake.id || matchesMistakeBucket(existing, mistake)) {
          resolvedMistakeLedgerRef.current.delete(key);
        }
      });
      mistakeLedgerRef.current.set(mistake.id, mistake);
      syncMistakeCounts();
      if (announce) setLatestMistake({ ...mistake });
    },
    [matchesMistakeBucket, syncMistakeCounts],
  );

  const archiveResolvedMistake = useCallback(
    (mistake: ActiveMistake, reason: GateResolveReason) => {
      resolvedMistakeLedgerRef.current.forEach((existing, key) => {
        if (key === mistake.id || matchesMistakeBucket(existing, mistake)) {
          resolvedMistakeLedgerRef.current.delete(key);
        }
      });
      resolvedMistakeLedgerRef.current.set(mistake.id, {
        ...mistake,
        resolved: true,
        resolvedReason: reason,
      });
    },
    [matchesMistakeBucket],
  );

  const removeLedgerMistake = useCallback(
    (id?: string, location?: string, reason?: GateResolveReason) => {
      const shouldArchive =
        reason === "self-corrected" || reason === "retry";
      let changed = false;
      if (id) {
        const existing = mistakeLedgerRef.current.get(id);
        if (existing) {
          if (shouldArchive) archiveResolvedMistake(existing, reason);
          changed = mistakeLedgerRef.current.delete(id) || changed;
        }
      } else if (location) {
        mistakeLedgerRef.current.forEach((mistake, key) => {
          if (mistake.location === location) {
            if (shouldArchive) archiveResolvedMistake(mistake, reason);
            mistakeLedgerRef.current.delete(key);
            changed = true;
          }
        });
      }
      if (changed) syncMistakeCounts();
    },
    [archiveResolvedMistake, syncMistakeCounts],
  );

  const clearLedger = useCallback(() => {
    mistakeLedgerRef.current.clear();
    resolvedMistakeLedgerRef.current.clear();
    setMistakeCounts((prev) =>
      prev.major === 0 && prev.tajweed === 0 ? prev : { major: 0, tajweed: 0 },
    );
  }, []);

  const buildSessionSummary = useCallback(
    (allowZeroWords = false): SessionSummaryData | null => {
      const recitedWordCount = recitedWordsRef.current.size;
      const activeMistakes = Array.from(mistakeLedgerRef.current.values());
      const archivedMistakes = Array.from(
        resolvedMistakeLedgerRef.current.values(),
      ).filter(
        (resolved) =>
          !activeMistakes.some((active) =>
            matchesMistakeBucket(active, resolved),
          ),
      );
      const mistakes = [...activeMistakes, ...archivedMistakes];
      if (!allowZeroWords && recitedWordCount <= 0 && mistakes.length === 0) {
        return null;
      }
      const memorizationMistakes = mistakes.filter(
        (m) => !isTajweedSeverity(m),
      );
      const tajweedMistakes = mistakes.filter((m) => isTajweedSeverity(m));
      return {
        recitedWordCount,
        memorizationMistakes,
        tajweedMistakes,
        totalMistakes: mistakes.length,
        engine: engineIdRefForSummary.current,
        endedAt: Date.now(),
      };
    },
    [matchesMistakeBucket],
  );

  const summaryOpenRef = useRef(false);

  const openSessionSummary = useCallback(() => {
    summaryOpenRef.current = true;
    const snapshot = buildSessionSummary(true);
    if (snapshot) setSessionSummary(snapshot);
  }, [buildSessionSummary]);

  const refreshLiveSummary = useCallback(() => {
    if (
      !summaryOpenRef.current ||
      statusRef.current !== "listening" ||
      !mountedRef.current
    ) {
      return;
    }
    const snapshot = buildSessionSummary(true);
    if (snapshot) setSessionSummary(snapshot);
  }, [buildSessionSummary]);

  const resolveCachedTilawaFallbackTier = useCallback(
    async (preferred: ResolvedModelTier): Promise<ResolvedModelTier | null> => {
      const candidates: ResolvedModelTier[] = [
        preferred,
        preferred === "lite" ? "full" : "lite",
      ];
      for (const candidate of candidates) {
        if (await isTilawaModelCached(candidate)) {
          return (await isTilawaOrtRuntimeCached()) ? candidate : null;
        }
      }
      return null;
    },
    [],
  );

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
    if (engineId === "tajweedformer") {
      let cached = false;
      try {
        cached =
          window.localStorage.getItem("furqan:tajweedformer-model-cached") ===
          "1";
      } catch {
        cached = false;
      }
      setIsModelCached(cached);
      return;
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
  }, [activeTier, engineId]);

  const emitGateEvents = useCallback(
    (events: GateEvent[]) => {
      if (events.length === 0) return;

      for (const event of events) {
        listenersRef.current.forEach((listener) => listener(event));

        if (event.type === "error") {
          upsertLedgerMistake(event.mistake, true);
          refreshLiveSummary();
          recordDevTraceEvent("gate", {
            type: "error",
            id: event.mistake.id,
            location: event.mistake.location,
            errorClass: event.mistake.errorClass,
            severity: event.mistake.severity ?? "major",
          });
        } else if (event.type === "resolve") {
          removeLedgerMistake(event.id, event.location, event.reason);
          refreshLiveSummary();
          recordDevTraceEvent("gate", {
            type: "resolve",
            id: event.id,
            location: event.location,
            reason: event.reason,
          });
        } else if (event.type === "reset") {
          clearLedger();
        }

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
    [
      clearLedger,
      getGate,
      refreshLiveSummary,
      removeLedgerMistake,
      upsertLedgerMistake,
    ],
  );

  const clearPendingFlushTimer = useCallback(() => {
    if (pendingFlushTimerRef.current !== null) {
      clearTimeout(pendingFlushTimerRef.current);
      pendingFlushTimerRef.current = null;
    }
  }, []);

  const clearSharingAskTimer = useCallback(() => {
    if (sharingAskTimerRef.current !== null) {
      clearTimeout(sharingAskTimerRef.current);
      sharingAskTimerRef.current = null;
    }
  }, []);

  const attachSharing = useCallback(
    (sharing: TajweedFormerSharingLike | null): TajweedFormerSharingLike | null => {
      sharingClientRef.current = sharing ? { sharing } : null;
      if (!sharing) {
        setSharingAvailable(false);
        setSharingAvailability("unavailable");
        setSharingOn(false);
        return null;
      }
      const available = sharing.isAvailable === true;
      setSharingAvailable(available);
      setSharingAvailability(available ? "available" : "unavailable");
      setSharingOn(sharing.isOn === true);
      return sharing;
    },
    [],
  );

  const ensureSharing = useCallback(async (): Promise<TajweedFormerSharingLike> => {
    const existing = sharingClientRef.current?.sharing;
    if (existing) {
      attachSharing(existing);
      return existing;
    }
    if (engineIdRef.current !== "tajweedformer") {
      setSharingAvailability("unavailable");
      throw new Error("Quran Lab sharing is available only with TajweedFormer.");
    }
    try {
      const sharing = (await getEngine().getSharing?.()) as
        | TajweedFormerSharingLike
        | null
        | undefined;
      if (!sharing) {
        attachSharing(null);
        throw new Error("Quran Lab sharing is unavailable.");
      }
      return attachSharing(sharing)!;
    } catch (error) {
      setSharingAvailable(false);
      setSharingAvailability("error");
      throw error;
    }
  }, [attachSharing, getEngine]);

  const scheduleSharingAsk = useCallback(() => {
    clearSharingAskTimer();
    const sharing = sharingClientRef.current?.sharing;
    if (
      engineIdRef.current !== "tajweedformer" ||
      recitedWordsRef.current.size <= 0 ||
      !sharing ||
      sharing.isAvailable !== true ||
      sharing.isOn === true
    ) {
      return;
    }
    sharingAskTimerRef.current = setTimeout(() => {
      sharingAskTimerRef.current = null;
      if (
        !mountedRef.current ||
        statusRef.current !== "idle" ||
        sharingClientRef.current?.sharing !== sharing ||
        sharing.isAvailable !== true ||
        sharing.isOn === true
      ) {
        return;
      }
      void sharing
        .ask()
        .then(() => {
          if (!mountedRef.current) return;
          attachSharing(sharing);
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setSharingAvailability("error");
        });
    }, QURANLAB_SHARING_ASK_SETTLE_MS);
  }, [attachSharing, clearSharingAskTimer]);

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

  const subscribeAudioLevel = useCallback(
    (listener: (level: number) => void): (() => void) => {
      audioLevelListenersRef.current.add(listener);
      return () => {
        audioLevelListenersRef.current.delete(listener);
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
        clearSharingAskTimer();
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
        clearLedger();
        setLatestMistake(null);
        setFallbackAvailable(false);
        setFallbackTier(null);
        summaryOpenRef.current = false;
        setSessionSummary(null);
        summaryBuiltRef.current = false;
        recitedWordsRef.current = new Set();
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

        // Transition immediately to loading feedback on tap while SDK/client/model initialize.
        updateStatus("warming-up");

        try {
          const activeEngine = getEngine();
          activeEngine.setStrictness?.(strictnessRef.current);
          const handle = await activeEngine.start(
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
                const normalized = Math.max(0, Math.min(1, (db + 58) / 36));
                audioLevelListenersRef.current.forEach((listener) =>
                  listener(normalized),
                );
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
                if (engineIdRefForSummary.current === "tajweedformer") {
                  try {
                    window.localStorage.setItem(
                      "furqan:tajweedformer-model-cached",
                      "1",
                    );
                  } catch {
                    // ignore storage restrictions
                  }
                }
              },
              onSharingAvailable: (client) => {
                if (sessionTokenRef.current !== token || !mountedRef.current) {
                  return;
                }
                const sharing = (client as { sharing?: TajweedFormerSharingLike })
                  ?.sharing;
                attachSharing(sharing ?? null);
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
                  const mappedRef =
                    engineIdRefForSummary.current === "tajweedformer"
                      ? update.word
                      : mapTilawaWordToFurqanRef(update.word);
                  if (update.state === "locked") {
                    const loc = formatWordLocation(mappedRef);
                    if (!recitedWordsRef.current.has(loc)) {
                      recitedWordsRef.current.add(loc);
                      refreshLiveSummary();
                    }
                  }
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
                if (
                  trackerErr.code === "needs-connection" ||
                  trackerErr.code === "lease-expired" ||
                  trackerErr.code === "model-load-failed"
                ) {
                  void resolveCachedTilawaFallbackTier(
                    resolveConcreteModelTier(tier),
                  )
                    .then((cachedTier) => {
                      if (
                        sessionTokenRef.current === token &&
                        mountedRef.current
                      ) {
                        setFallbackTier(cachedTier);
                        setFallbackAvailable(cachedTier !== null);
                      }
                    })
                    .catch(() => {});
                }
              },
              onSessionEnded: (result) => {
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
                  if (!summaryBuiltRef.current) {
                    const summary = buildSessionSummary();
                    if (summary) {
                      summaryBuiltRef.current = true;
                      setSessionSummary(summary);
                    }
                  }
                  if (result?.completed === true) {
                    scheduleSharingAsk();
                  }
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
          const mappedErr: TrackerError = isTrackerError(err)
            ? err
            : {
                code: "inference-failed",
                message: err instanceof Error ? err.message : String(err),
              };
          statusRef.current = "error";
          setStatus("error");
          setError(mappedErr);
          if (
            mappedErr.code === "needs-connection" ||
            mappedErr.code === "lease-expired" ||
            mappedErr.code === "model-load-failed"
          ) {
            void resolveCachedTilawaFallbackTier(
              resolveConcreteModelTier(tier),
            )
              .then((cachedTier) => {
                if (sessionTokenRef.current === token && mountedRef.current) {
                  setFallbackTier(cachedTier);
                  setFallbackAvailable(cachedTier !== null);
                }
              })
              .catch(() => {});
          }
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
      attachSharing,
      buildSessionSummary,
      clearLedger,
      clearPendingFlushTimer,
      clearSharingAskTimer,
      emitGateEvents,
      getEngine,
      getGate,
      recitationStatus,
      refreshLiveSummary,
      resolveCachedTilawaFallbackTier,
      stopRecitationPlayback,
      scheduleSharingAsk,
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
    if (!summaryBuiltRef.current) {
      const summary = buildSessionSummary();
      if (summary) {
        summaryBuiltRef.current = true;
        if (mountedRef.current) setSessionSummary(summary);
      }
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
    clearLedger();
    setLatestMistake(null);
    emitGateEvents(getGate().reset());
  }, [
    buildSessionSummary,
    clearLedger,
    clearPendingFlushTimer,
    emitGateEvents,
    getGate,
  ]);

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
    const isTajweedFormer = engineIdRef.current === "tajweedformer";
    const engine =
      engineRef.current ?? (isTajweedFormer && ownsEngine ? getEngine() : null);
    if (isTajweedFormer) {
      try {
        await engine?.clearCache?.();
      } finally {
        if (ownsEngine && engine) {
          await engine.dispose();
          engineRef.current = null;
          sharingClientRef.current = null;
          setSharingAvailable(false);
          setSharingAvailability("unknown");
          setSharingOn(false);
        }
      }
      await resetTajweedFormerModelCache();
      try {
        window.localStorage.removeItem("furqan:tajweedformer-model-cached");
      } catch {
        // ignore storage restrictions
      }
    } else {
      if (ownsEngine && engineRef.current) {
        await engineRef.current.dispose();
        engineRef.current = null;
      }
      await clearTilawaModelCache();
    }
    cacheStateCommittedRef.current = true;
    if (mountedRef.current) {
      setModelInfo(null);
      setIsModelCached(false);
    }
  }, [getEngine, ownsEngine, stop]);

  // When the engine setting changes while idle, dispose/drop the old owned
  // engine so the next start lazily instantiates the newly selected provider.
  const prevEngineIdRef = useRef<MemorizationEngineId>(engineId);
  useEffect(() => {
    if (prevEngineIdRef.current === engineId) return;
    prevEngineIdRef.current = engineId;
    if (statusRef.current !== "idle") {
      void stop();
    }
    if (ownsEngine && engineRef.current) {
      const previous = engineRef.current;
      engineRef.current = null;
      void previous.dispose();
    }
    gateRef.current = null;
    clearSharingAskTimer();
    sharingClientRef.current = null;
    setSharingAvailable(false);
    setSharingAvailability("unknown");
    setSharingOn(false);
    setError(null);
    setFallbackAvailable(false);
    setFallbackTier(null);
    setModelInfo(null);
    cacheStateCommittedRef.current = false;
  }, [clearSharingAskTimer, engineId, ownsEngine, stop]);

  const dismissSessionSummary = useCallback(() => {
    summaryOpenRef.current = false;
    setSessionSummary(null);
  }, []);

  const refreshSharing = useCallback(async () => {
    if (engineIdRef.current !== "tajweedformer") return;
    try {
      await ensureSharing();
    } catch {
      // `ensureSharing` already updates `sharingAvailability` ("unavailable" | "error").
    }
  }, [ensureSharing]);

  const setSharing = useCallback(async (on: boolean) => {
    const sharing = await ensureSharing();
    if (on && sharing.isAvailable !== true) {
      attachSharing(sharing);
      return;
    }
    try {
      await sharing.setOn(on);
      attachSharing(sharing);
    } catch (error) {
      setSharingAvailability("error");
      throw error;
    }
  }, [attachSharing, ensureSharing]);

  const deleteSharedRecordings = useCallback(async () => {
    const sharing = await ensureSharing();
    try {
      await sharing.delete();
      attachSharing(sharing);
    } catch (error) {
      setSharingAvailability("error");
      throw error;
    }
  }, [attachSharing, ensureSharing]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingFlushTimer();
      clearSharingAskTimer();
      sessionTokenRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      handleRef.current?.dispose();
      handleRef.current = null;
      if (ownsEngine && engineRef.current) {
        void engineRef.current.dispose();
      }
    };
  }, [clearPendingFlushTimer, clearSharingAskTimer, ownsEngine]);

  const getMistakeAtLocation = useCallback((location: string): ActiveMistake | null => {
    let majorMatch: ActiveMistake | null = null;
    let tajweedMatch: ActiveMistake | null = null;
    mistakeLedgerRef.current.forEach((mistake) => {
      if (mistake.location !== location) return;
      if ((mistake.severity ?? "major") !== "tajweed") {
        majorMatch = mistake;
      } else {
        tajweedMatch = mistake;
      }
    });
    return majorMatch ?? tajweedMatch;
  }, []);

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
    mistakeCounts,
    latestMistake,
    getMistakeAtLocation,
    sessionSummary,
    openSessionSummary,
    dismissSessionSummary,
    fallbackAvailable,
    fallbackTier,
    sharingAvailable,
    sharingAvailability,
    sharingOn,
    refreshSharing,
    setSharing,
    deleteSharedRecordings,
    start,
    prewarm,
    stop,
    cancelDownload,
    revealHint,
    clearCache,
    subscribe,
    subscribeAudioLevel,
  };
}
