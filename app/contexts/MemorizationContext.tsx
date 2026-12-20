"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MEMORIZATION_ENGINE_STORAGE_KEY,
  MEMORIZATION_ERROR_CLASS,
  MEMORIZATION_HINTED_CLASS,
  MEMORIZATION_REVEALED_CLASS,
  MEMORIZATION_TAJWEED_ERROR_CLASS,
} from "@/app/constants/recitation";
import { useIsReaderRoute } from "@/app/hooks/use-is-reader-route";
import {
  useRecitationTracker,
  type UseRecitationTrackerResult,
} from "@/app/hooks/use-recitation-tracker";
import {
  compareWordRef,
  createMemorizationDomController,
  DEFAULT_MEMORIZATION_SCOPE,
  DEFAULT_MEMORIZATION_STRICTNESS,
  DEFAULT_MODEL_TIER,
  formatWordLocation,
  isMemorizationEngineId,
  isAppleMobileDevice,
  isMemorizationScope,
  isMemorizationStrictness,
  isModelTierPreference,
  isTilawaOrtRuntimeCached,
  MEMORIZATION_STRICTNESS_ORDER,
  MEMORIZATION_WORD_LOCATION_ATTR,
  MEMORIZATION_WORD_SELECTOR,
  parseWordLocation,
  playMemorizationCue,
  primeMemorizationCueAudio,
  resolveConcreteModelTier,
  type ActivePageWordBounds,
  type EngineStatus,
  type MemorizationDomController,
  type MemorizationEngineId,
  type MemorizationScope,
  type MemorizationStrictness,
  type ModelTierPreference,
  type ResolvedModelTier,
  type WordRef,
} from "@/app/lib/recitation-tracker";

export const MEMORIZATION_STRICTNESS_STORAGE_KEY =
  "furqan:memorization-strictness";
export const MEMORIZATION_SCOPE_STORAGE_KEY = "furqan:memorization-scope";
export const MEMORIZATION_MODEL_TIER_STORAGE_KEY =
  "furqan:memorization-model-tier";

type DomElementLike = {
  getAttribute(name: string): string | null;
  classList: { contains(token: string): boolean };
  getClientRects?: () => { length: number };
};

type DomQueryRootLike = {
  querySelectorAll(selector: string): Iterable<unknown> | ArrayLike<unknown>;
  querySelector?: (selector: string) => unknown;
};

function parseWordRangeFromElements(
  elements: DomElementLike[],
): ActivePageWordBounds | null {
  let first: WordRef | null = null;
  let last: WordRef | null = null;
  for (const el of elements) {
    const loc = el.getAttribute(MEMORIZATION_WORD_LOCATION_ATTR);
    if (!loc) continue;
    const ref = parseWordLocation(loc);
    if (!ref) continue;
    if (!first || compareWordRef(ref, first) < 0) {
      first = ref;
    }
    if (!last || compareWordRef(ref, last) > 0) {
      last = ref;
    }
  }
  return first && last ? { first, last } : null;
}

/**
 * Resolves the first and last word references currently visible in the mounted
 * reader panel so `RevealGate` stays locked to the visible page(s) and ignores
 * off-page locks or mutashabihat jumps.
 */
export function getActivePanelWordBounds(
  root: DomQueryRootLike | null | undefined = typeof document !== "undefined"
    ? document
    : null,
): ActivePageWordBounds | null {
  if (!root) return null;
  const activeScope = resolveActiveReaderScope(root);

  const spreadContainers = Array.from(
    activeScope.querySelectorAll(".fq-spread > div"),
  ) as (DomQueryRootLike & Partial<DomElementLike>)[];
  if (spreadContainers.length > 0) {
    const hasContainerRects = spreadContainers.some(
      (container) =>
        typeof container.getClientRects === "function" &&
        container.getClientRects().length > 0,
    );
    const visibleContainers = hasContainerRects
      ? spreadContainers.filter(
          (container) =>
            typeof container.getClientRects === "function" &&
            container.getClientRects().length > 0,
        )
      : spreadContainers;

    const words = visibleContainers.flatMap(
      (container) =>
        Array.from(
          container.querySelectorAll(MEMORIZATION_WORD_SELECTOR),
        ) as DomElementLike[],
    );
    return parseWordRangeFromElements(words);
  }

  const matched = Array.from(
    activeScope.querySelectorAll(MEMORIZATION_WORD_SELECTOR),
  ) as DomElementLike[];
  if (matched.length === 0) return null;
  const hasRectSupport = matched.some(
    (el) =>
      typeof el.getClientRects === "function" && el.getClientRects().length > 0,
  );
  const visibleWords = hasRectSupport
    ? matched.filter(
        (el) =>
          typeof el.getClientRects === "function" &&
          el.getClientRects().length > 0,
      )
    : matched;
  return parseWordRangeFromElements(visibleWords);
}

function getVisibleSpreadContainers(
  scope: DomQueryRootLike,
): (DomQueryRootLike & Partial<DomElementLike>)[] {
  const spreadContainers = Array.from(
    scope.querySelectorAll(".fq-spread > div"),
  ) as (DomQueryRootLike & Partial<DomElementLike>)[];
  if (spreadContainers.length === 0) return [];
  const hasContainerRects = spreadContainers.some(
    (container) =>
      typeof container.getClientRects === "function" &&
      container.getClientRects().length > 0,
  );
  return hasContainerRects
    ? spreadContainers.filter(
        (container) =>
          typeof container.getClientRects === "function" &&
          container.getClientRects().length > 0,
      )
    : spreadContainers;
}

function isWordWithinBounds(
  ref: WordRef,
  bounds: ActivePageWordBounds,
): boolean {
  return (
    compareWordRef(ref, bounds.first) >= 0 &&
    compareWordRef(ref, bounds.last) <= 0
  );
}

function findMatchingSpreadPageBounds(
  scope: DomQueryRootLike,
  targetRef: WordRef,
): {
  match: ActivePageWordBounds | null;
  visibleRange: ActivePageWordBounds | null;
} {
  const visibleContainers = getVisibleSpreadContainers(scope);
  let visibleFirst: WordRef | null = null;
  let visibleLast: WordRef | null = null;
  let match: ActivePageWordBounds | null = null;

  for (const container of visibleContainers) {
    const pageBounds = parseWordRangeFromElements(
      Array.from(
        container.querySelectorAll(MEMORIZATION_WORD_SELECTOR),
      ) as DomElementLike[],
    );
    if (!pageBounds) continue;
    if (!visibleFirst || compareWordRef(pageBounds.first, visibleFirst) < 0) {
      visibleFirst = pageBounds.first;
    }
    if (!visibleLast || compareWordRef(pageBounds.last, visibleLast) > 0) {
      visibleLast = pageBounds.last;
    }
    if (!match && isWordWithinBounds(targetRef, pageBounds)) {
      match = pageBounds;
    }
  }

  return {
    match,
    visibleRange:
      visibleFirst && visibleLast
        ? { first: visibleFirst, last: visibleLast }
        : null,
  };
}

export function getActiveMushafPageWordBounds(
  root: DomQueryRootLike | null | undefined = typeof document !== "undefined"
    ? document
    : null,
  targetRef?: WordRef | null,
): ActivePageWordBounds | null {
  if (!root) return null;
  const panels = Array.from(root.querySelectorAll(".fq-reader-panel"));
  const activeScope =
    (panels.length > 1
      ? (panels[1] as DomQueryRootLike | undefined)
      : undefined) ?? root;
  const spreadContainers = Array.from(
    activeScope.querySelectorAll(".fq-spread > div"),
  ) as (DomQueryRootLike & Partial<DomElementLike>)[];
  if (spreadContainers.length > 0) {
    if (targetRef) {
      const { match, visibleRange } = findMatchingSpreadPageBounds(
        activeScope,
        targetRef,
      );
      if (match) return match;

      // Forward rollover transition: `ReaderPager` mounts `[next][current][prev]`
      // with `panels[0]` holding the next spread/page. Inspect `panels[0]` only
      // after `targetRef` genuinely crosses past the visible panel's last word —
      // never inspect `panels[2]` (previously left page) and never fall back to
      // a visible container that does not contain `targetRef`.
      if (
        panels.length > 1 &&
        visibleRange !== null &&
        compareWordRef(targetRef, visibleRange.last) > 0
      ) {
        const nextPanel = panels[0] as DomQueryRootLike | undefined;
        if (nextPanel) {
          const nextMatch = findMatchingSpreadPageBounds(
            nextPanel,
            targetRef,
          ).match;
          if (nextMatch) return nextMatch;
        }
      }
      return null;
    }

    const visibleContainers = getVisibleSpreadContainers(activeScope);
    const currentPage =
      visibleContainers.find(
        (container) =>
          container.classList !== undefined &&
          !container.classList.contains("fq-safha-partner"),
      ) ?? visibleContainers[0];
    if (!currentPage) return null;
    return parseWordRangeFromElements(
      Array.from(
        currentPage.querySelectorAll(MEMORIZATION_WORD_SELECTOR),
      ) as DomElementLike[],
    );
  }
  const panelBounds = getActivePanelWordBounds(root);
  if (!panelBounds) return null;
  if (targetRef && !isWordWithinBounds(targetRef, panelBounds)) {
    if (panels.length > 1 && compareWordRef(targetRef, panelBounds.last) > 0) {
      const nextPanel = panels[0] as DomQueryRootLike | undefined;
      if (nextPanel) {
        const nextBounds = parseWordRangeFromElements(
          Array.from(
            nextPanel.querySelectorAll(MEMORIZATION_WORD_SELECTOR),
          ) as DomElementLike[],
        );
        if (nextBounds && isWordWithinBounds(targetRef, nextBounds)) {
          return nextBounds;
        }
      }
    }
    return null;
  }
  return panelBounds;
}

function resolveActiveReaderScope(root: DomQueryRootLike): DomQueryRootLike {
  const panels = Array.from(root.querySelectorAll(".fq-reader-panel"));
  return (
    (panels.length > 1
      ? (panels[1] as DomQueryRootLike | undefined)
      : undefined) ?? root
  );
}

/**
 * Checks whether a Furqan word element exists in the mounted reader panel
 * (used by RevealGate to detect abandoning an unfinished ayah before skipping).
 */
export function hasDomWordRef(
  ref: WordRef,
  root: DomQueryRootLike | null | undefined = typeof document !== "undefined"
    ? document
    : null,
): boolean {
  if (!root) return false;
  const loc = formatWordLocation(ref);
  const selector = `.fq-qword[${MEMORIZATION_WORD_LOCATION_ATTR}="${loc}"]`;
  const activeScope = resolveActiveReaderScope(root);

  if (typeof activeScope.querySelector === "function") {
    return activeScope.querySelector(selector) !== null;
  }
  return Array.from(activeScope.querySelectorAll(selector)).length > 0;
}

/**
 * Resolves the next unrevealed word reference in the active visible reader
 * panel for silent Hint assists when no confirmed error is currently blocking.
 */
export function findNextUnrevealedWordRef(
  root?: DomQueryRootLike | null,
  revealedUpTo?: WordRef | null,
): WordRef | null {
  if (!root) return null;

  const activeScope = resolveActiveReaderScope(root);

  const matched = Array.from(
    activeScope.querySelectorAll(MEMORIZATION_WORD_SELECTOR),
  ) as DomElementLike[];
  if (matched.length === 0) return null;

  const hasRectSupport = matched.some(
    (el) =>
      typeof el.getClientRects === "function" && el.getClientRects().length > 0,
  );
  const candidates = hasRectSupport
    ? matched.filter(
        (el) =>
          typeof el.getClientRects === "function" &&
          el.getClientRects().length > 0,
      )
    : matched;

  let firstUnrevealed: WordRef | null = null;
  for (const el of candidates) {
    if (
      el.classList.contains(MEMORIZATION_REVEALED_CLASS) ||
      el.classList.contains(MEMORIZATION_HINTED_CLASS) ||
      el.classList.contains(MEMORIZATION_ERROR_CLASS) ||
      el.classList.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)
    ) {
      continue;
    }
    const loc = el.getAttribute(MEMORIZATION_WORD_LOCATION_ATTR);
    if (!loc) continue;
    const ref = parseWordLocation(loc);
    if (!ref) continue;

    if (!firstUnrevealed) {
      firstUnrevealed = ref;
    }
    if (!revealedUpTo || compareWordRef(ref, revealedUpTo) > 0) {
      return ref;
    }
  }

  return firstUnrevealed;
}

export type MemorizationContextValue = Pick<
  UseRecitationTrackerResult,
  | "status"
  | "trackerState"
  | "downloadProgress"
  | "trackedPage"
  | "prefetchPage"
  | "blockedError"
  | "error"
  | "isModelCached"
  | "mistakeCounts"
  | "latestMistake"
  | "getMistakeAtLocation"
  | "sessionSummary"
  | "openSessionSummary"
  | "fallbackAvailable"
  | "fallbackTier"
  | "sharingAvailable"
  | "sharingAvailability"
  | "sharingOn"
  | "refreshSharing"
  | "stop"
  | "cancelDownload"
  | "clearCache"
  | "subscribeAudioLevel"
> & {
  consentOpen: boolean;
  setConsentOpen: (open: boolean) => void;
  hideWords: boolean;
  toggleHideWords: () => void;
  strictness: MemorizationStrictness;
  setStrictness: (level: MemorizationStrictness) => void;
  cycleStrictness: () => void;
  scope: MemorizationScope;
  setScope: (scope: MemorizationScope) => void;
  modelTier: ModelTierPreference;
  resolvedModelTier: ResolvedModelTier;
  setModelTier: (tier: ModelTierPreference) => void;
  engine: MemorizationEngineId;
  activeEngine: MemorizationEngineId;
  tajweedFormerAvailable?: boolean;
  setEngine: (engine: MemorizationEngineId) => void;
  switchToFallbackEngine: () => void;
  dismissSessionSummary: () => void;
  setSharing: (on: boolean) => Promise<void>;
  deleteSharedRecordings: () => Promise<void>;
  requestStart: () => void;
  prewarmOnIntent: () => void;
  confirmDownloadAndStart: () => void;
  dismissError: () => void;
  revealHint: () => void;
};

const MemorizationContext = createContext<MemorizationContextValue | null>(
  null,
);

/**
 * App-wide coordinator for Memorization Mode: owns the single
 * `useRecitationTracker` instance and `createMemorizationDomController`, keeps
 * DOM masking scoped strictly to active `"listening"` sessions on reader routes,
 * and gates first-time offline model downloads behind an explicit consent modal.
 */
export function MemorizationProvider({ children }: { children: ReactNode }) {
  const hasWord = useCallback((ref: WordRef) => hasDomWordRef(ref), []);
  const statusRef = useRef<EngineStatus>("idle");
  const boundsCacheRef = useRef<{
    valid: boolean;
    value: ActivePageWordBounds | null;
  }>({ valid: false, value: null });
  const getActiveWordBounds = useCallback(() => {
    if (statusRef.current === "listening" && boundsCacheRef.current.valid) {
      return boundsCacheRef.current.value;
    }
    const computed = getActivePanelWordBounds();
    if (statusRef.current === "listening") {
      boundsCacheRef.current = { valid: true, value: computed };
    }
    return computed;
  }, []);
  const getActivePageWordBounds = useCallback(
    (reference?: WordRef | null) =>
      getActiveMushafPageWordBounds(undefined, reference),
    [],
  );
  const [strictness, setStrictnessState] = useState<MemorizationStrictness>(
    DEFAULT_MEMORIZATION_STRICTNESS,
  );
  const [scope, setScopeState] = useState<MemorizationScope>(
    DEFAULT_MEMORIZATION_SCOPE,
  );
  const [modelTier, setModelTierState] = useState<ModelTierPreference>(
    DEFAULT_MODEL_TIER,
  );
  const envKeyConfigured = Boolean(process.env.NEXT_PUBLIC_QURANLAB_KEY);
  const [engine, setEngineState] = useState<MemorizationEngineId>(
    envKeyConfigured ? "tajweedformer" : "tilawa",
  );
  const activeEngine: MemorizationEngineId = envKeyConfigured ? engine : "tilawa";
  const pendingFallbackStartRef = useRef(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(
        MEMORIZATION_STRICTNESS_STORAGE_KEY,
      );
      if (isMemorizationStrictness(saved)) {
        setStrictnessState(saved);
      }
      const savedScope = window.localStorage.getItem(
        MEMORIZATION_SCOPE_STORAGE_KEY,
      );
      if (isMemorizationScope(savedScope)) {
        setScopeState(savedScope);
      }
      const savedTier = window.localStorage.getItem(
        MEMORIZATION_MODEL_TIER_STORAGE_KEY,
      );
      if (isModelTierPreference(savedTier)) {
        setModelTierState(savedTier);
      }
      const savedEngine = window.localStorage.getItem(
        MEMORIZATION_ENGINE_STORAGE_KEY,
      );
      if (isMemorizationEngineId(savedEngine)) {
        setEngineState(savedEngine);
      } else if (process.env.NEXT_PUBLIC_QURANLAB_KEY) {
        setEngineState("tajweedformer");
      }
    } catch {
      // Ignore storage access errors in restricted browsing contexts.
    }
  }, []);

  const setStrictness = useCallback((level: MemorizationStrictness) => {
    setStrictnessState(level);
    try {
      window.localStorage.setItem(MEMORIZATION_STRICTNESS_STORAGE_KEY, level);
    } catch {
      // Ignore storage write errors in restricted browsing contexts.
    }
  }, []);

  const setScope = useCallback((nextScope: MemorizationScope) => {
    setScopeState(nextScope);
    try {
      window.localStorage.setItem(MEMORIZATION_SCOPE_STORAGE_KEY, nextScope);
    } catch {
      // Ignore storage write errors in restricted browsing contexts.
    }
  }, []);

  const setEngine = useCallback((nextEngine: MemorizationEngineId) => {
    setEngineState(nextEngine);
    try {
      window.localStorage.setItem(MEMORIZATION_ENGINE_STORAGE_KEY, nextEngine);
    } catch {
      // Ignore storage write errors in restricted browsing contexts.
    }
  }, []);

  const setModelTier = useCallback((tier: ModelTierPreference) => {
    setModelTierState(tier);
    try {
      window.localStorage.setItem(MEMORIZATION_MODEL_TIER_STORAGE_KEY, tier);
    } catch {
      // Ignore storage write errors in restricted browsing contexts.
    }
  }, []);

  const resolvedModelTier = useMemo(
    () => resolveConcreteModelTier(modelTier),
    [modelTier],
  );

  const cycleStrictness = useCallback(() => {
    setStrictnessState((prev) => {
      const idx = MEMORIZATION_STRICTNESS_ORDER.indexOf(prev);
      const next =
        MEMORIZATION_STRICTNESS_ORDER[
          (idx + 1) % MEMORIZATION_STRICTNESS_ORDER.length
        ];
      try {
        window.localStorage.setItem(MEMORIZATION_STRICTNESS_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors in restricted browsing contexts.
      }
      return next;
    });
  }, []);

  const {
    status,
    trackerState,
    downloadProgress,
    trackedPage,
    prefetchPage,
    blockedError,
    error,
    isModelCached,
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
    revealHint: triggerTrackerHint,
    clearCache,
    subscribe,
    subscribeAudioLevel,
  } = useRecitationTracker({
    engineId: activeEngine,
    defaultTier: modelTier,
    hasWord,
    getActiveWordBounds,
    getActivePageWordBounds,
    revealStrategy: "quality-gated",
    pendingRevealFlushMs: 450,
    strictness,
  });
  const isOnReaderRoute = useIsReaderRoute();
  const [consentOpen, setConsentOpen] = useState(false);
  const [hideWords, setHideWords] = useState(true);

  const domControllerRef = useRef<MemorizationDomController | null>(null);
  const lastRevealedRef = useRef<WordRef | null>(null);
  const prevStatusRef = useRef<EngineStatus>("idle");

  if (!domControllerRef.current && typeof document !== "undefined") {
    domControllerRef.current = createMemorizationDomController();
  }

  // Subscribe DOM controller to imperative RevealGate events without React re-renders (ADR 0021).
  useEffect(() => {
    const controller = domControllerRef.current;
    if (!controller) return;
    return subscribe((event) => {
      if (event.type === "reveal") {
        if (
          lastRevealedRef.current === null ||
          compareWordRef(event.ref, lastRevealedRef.current) > 0
        ) {
          lastRevealedRef.current = event.ref;
        }
      } else if (event.type === "reset") {
        lastRevealedRef.current = null;
      } else if (event.type === "error") {
        playMemorizationCue("mistake");
      } else if (
        event.type === "resolve" &&
        (event.reason === "self-corrected" || event.reason === "retry")
      ) {
        playMemorizationCue("corrected");
      }
      controller.applyEvent(event);
    });
  }, [subscribe]);

  // Play start/stop audio cues only on real listening transitions.
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if (prev !== "listening" && status === "listening") {
      playMemorizationCue("start");
    } else if (prev === "listening" && status !== "listening") {
      playMemorizationCue("stop");
    }
  }, [status]);

  // Activate word masking strictly when listening; release cleanly on stop or error.
  useEffect(() => {
    if (status === "idle") {
      setHideWords(true);
    }
    const controller = domControllerRef.current;
    if (!controller) return;
    if (status === "listening") {
      controller.activate();
    } else {
      lastRevealedRef.current = null;
      controller.deactivate();
    }
  }, [status]);

  // Keep imperative DOM hide attribute in sync with hideWords state.
  useEffect(() => {
    domControllerRef.current?.setHideWords(hideWords);
  }, [hideWords, status]);

  // Release mic and unmask immediately when navigating off reader routes.
  useEffect(() => {
    if (!isOnReaderRoute) {
      setConsentOpen(false);
      if (status !== "idle") {
        void stop();
      }
    }
  }, [isOnReaderRoute, status, stop]);

  // Pre-warming fires only on explicit intent (pointerdown on the Memorize
  // trigger), never from an idle timer — a background ONNX/WASM load made reader
  // swipes slow on mobile (ADR 0080 #833 Addendum). Still gated on both model and
  // ORT runtime being cached so it never causes network traffic (ADR 0049).
  statusRef.current = status;

  // Invalidate cached active-panel word bounds on page transitions, DOM panel
  // swaps, or viewport resizes so per-position checks avoid forced reflows.
  useEffect(() => {
    boundsCacheRef.current = { valid: false, value: null };
    if (status !== "listening" || typeof document === "undefined") {
      return;
    }
    const invalidate = () => {
      boundsCacheRef.current.valid = false;
    };
    const observeTarget =
      (typeof document.querySelector === "function"
        ? document.querySelector(".fq-reader-pager-strip")
        : null) ?? document.body;
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined" && observeTarget) {
      observer = new MutationObserver(invalidate);
      observer.observe(observeTarget, { childList: true, subtree: true });
    }
    if (
      typeof window !== "undefined" &&
      typeof window.addEventListener === "function"
    ) {
      window.addEventListener("resize", invalidate);
    }
    return () => {
      observer?.disconnect();
      if (
        typeof window !== "undefined" &&
        typeof window.removeEventListener === "function"
      ) {
        window.removeEventListener("resize", invalidate);
      }
      boundsCacheRef.current = { valid: false, value: null };
    };
  }, [status, trackedPage]);

  // Cache local ORT runtime presence (pure Cache Storage read, zero network)
  // while idle so `pointerdown` can kick off `prewarm` synchronously before
  // `click` fires on fast mobile taps (ADR 0080 Addendum 2).
  const isOrtRuntimeCachedRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!isModelCached) {
      isOrtRuntimeCachedRef.current = null;
      return;
    }
    if (status !== "idle") return;
    let active = true;
    void isTilawaOrtRuntimeCached().then((cached) => {
      if (active) {
        isOrtRuntimeCachedRef.current = cached;
      }
    });
    return () => {
      active = false;
    };
  }, [isModelCached, resolvedModelTier, status]);

  const prewarmOnIntent = useCallback(() => {
    if (!isModelCached || status !== "idle") return;
    if (activeEngine === "tajweedformer") {
      // The Quran Lab SDK owns its cache; intent firing is synchronous inside
      // the gesture and never runs on mount or idle timers.
      void prewarm(modelTier);
      return;
    }
    if (resolvedModelTier === "full" && isAppleMobileDevice()) return;

    const hasSwController =
      typeof navigator !== "undefined" &&
      Boolean(navigator.serviceWorker?.controller);
    if (!hasSwController || isOrtRuntimeCachedRef.current === true) {
      void prewarm(modelTier);
      return;
    }
    if (isOrtRuntimeCachedRef.current === false) {
      return;
    }

    void (async () => {
      const ortCached = await isTilawaOrtRuntimeCached();
      isOrtRuntimeCachedRef.current = ortCached;
      if (!ortCached) return;
      // The cache check is async; a tap may have already started a session.
      if (statusRef.current !== "idle") return;
      await prewarm(modelTier);
    })();
  }, [
    activeEngine,
    isModelCached,
    modelTier,
    prewarm,
    resolvedModelTier,
    status,
  ]);

  useEffect(() => {
    return () => {
      domControllerRef.current?.dispose();
      domControllerRef.current = null;
    };
  }, []);

  const pendingFallbackTierRef = useRef<ResolvedModelTier | null>(null);

  const buildStartOptions = useCallback(() => {
    if (scope === "page") {
      const bounds = getActivePanelWordBounds();
      if (bounds) {
        if (bounds.first.surah === bounds.last.surah) {
          return {
            tier: modelTier,
            mode: "passage" as const,
            passage: {
              surah: bounds.first.surah,
              fromAyah: bounds.first.ayah,
              toAyah: bounds.last.ayah,
            },
            pageBounds: bounds,
          };
        }
        return {
          tier: modelTier,
          mode: "passage" as const,
          pageBounds: bounds,
        };
      }
    }
    return {
      tier: modelTier,
      mode: "free" as const,
    };
  }, [modelTier, scope]);

  const requestStart = useCallback(() => {
    if (status === "downloading" || status === "warming-up") {
      return;
    }
    if (isModelCached) {
      // Called synchronously inside the click handler so iOS Safari
      // prepareMicrophone() + Web Audio resume stay inside the user tap gesture.
      primeMemorizationCueAudio();
      void start(buildStartOptions());
      return;
    }
    setConsentOpen(true);
  }, [buildStartOptions, isModelCached, start, status]);

  const confirmDownloadAndStart = useCallback(() => {
    setConsentOpen(false);
    // Called synchronously inside the confirm tap gesture (ADR 0080).
    primeMemorizationCueAudio();
    void start(buildStartOptions());
  }, [buildStartOptions, start]);

  const dismissError = useCallback(() => {
    void stop();
  }, [stop]);

  const switchToFallbackEngine = useCallback(() => {
    pendingFallbackStartRef.current = true;
    pendingFallbackTierRef.current = fallbackTier ?? null;
    setEngine("tilawa");
    void stop();
  }, [fallbackTier, setEngine, stop]);

  useEffect(() => {
    if (
      !pendingFallbackStartRef.current ||
      activeEngine !== "tilawa" ||
      status !== "idle"
    ) {
      return;
    }
    pendingFallbackStartRef.current = false;
    const tierOverride = pendingFallbackTierRef.current;
    pendingFallbackTierRef.current = null;
    primeMemorizationCueAudio();
    const baseOptions = buildStartOptions();
    void start(
      tierOverride ? { ...baseOptions, tier: tierOverride } : baseOptions,
    );
  }, [activeEngine, buildStartOptions, start, status]);

  const revealHint = useCallback(() => {
    playMemorizationCue("hint");
    if (blockedError !== null) {
      triggerTrackerHint();
      return;
    }
    const nextRef = findNextUnrevealedWordRef(
      typeof document !== "undefined" ? document : null,
      lastRevealedRef.current,
    );
    triggerTrackerHint(nextRef ?? undefined);
  }, [blockedError, triggerTrackerHint]);

  const toggleHideWords = useCallback(() => {
    setHideWords((prev) => !prev);
  }, []);

  const value = useMemo<MemorizationContextValue>(
    () => ({
      status,
      trackerState,
      downloadProgress,
      trackedPage,
      prefetchPage,
      blockedError,
      error,
      isModelCached,
      mistakeCounts,
      latestMistake,
      getMistakeAtLocation,
      sessionSummary,
      openSessionSummary,
      fallbackAvailable,
      fallbackTier,
      sharingAvailable,
      sharingAvailability,
      sharingOn,
      refreshSharing,
      stop,
      cancelDownload,
      clearCache,
      subscribeAudioLevel,
      consentOpen,
      setConsentOpen,
      hideWords,
      toggleHideWords,
      strictness,
      setStrictness,
      cycleStrictness,
      scope,
      setScope,
      modelTier,
      resolvedModelTier,
      setModelTier,
      engine,
      activeEngine,
      tajweedFormerAvailable: envKeyConfigured,
      setEngine,
      switchToFallbackEngine,
      dismissSessionSummary,
      setSharing,
      deleteSharedRecordings,
      requestStart,
      prewarmOnIntent,
      confirmDownloadAndStart,
      dismissError,
      revealHint,
    }),
    [
      status,
      trackerState,
      downloadProgress,
      trackedPage,
      prefetchPage,
      blockedError,
      error,
      isModelCached,
      mistakeCounts,
      latestMistake,
      getMistakeAtLocation,
      sessionSummary,
      openSessionSummary,
      fallbackAvailable,
      fallbackTier,
      sharingAvailable,
      sharingAvailability,
      sharingOn,
      refreshSharing,
      stop,
      cancelDownload,
      clearCache,
      subscribeAudioLevel,
      consentOpen,
      hideWords,
      toggleHideWords,
      strictness,
      setStrictness,
      cycleStrictness,
      scope,
      setScope,
      modelTier,
      resolvedModelTier,
      setModelTier,
      engine,
      activeEngine,
      envKeyConfigured,
      setEngine,
      switchToFallbackEngine,
      dismissSessionSummary,
      setSharing,
      deleteSharedRecordings,
      requestStart,
      prewarmOnIntent,
      confirmDownloadAndStart,
      dismissError,
      revealHint,
    ],
  );

  return (
    <MemorizationContext.Provider value={value}>
      {children}
    </MemorizationContext.Provider>
  );
}

/** Consumes the shared Memorization Mode session state and controls. */
export function useMemorization(): MemorizationContextValue {
  const ctx = useContext(MemorizationContext);
  if (!ctx) {
    throw new Error(
      "useMemorization must be used within a MemorizationProvider",
    );
  }
  return ctx;
}
