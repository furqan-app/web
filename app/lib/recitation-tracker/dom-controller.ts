import {
  MEMORIZATION_CURRENT_CLASS,
  MEMORIZATION_ERROR_CLASS,
  MEMORIZATION_HIDE_ACTIVE,
  MEMORIZATION_HIDE_ATTR,
  MEMORIZATION_HINTED_CLASS,
  MEMORIZATION_MODE_ACTIVE,
  MEMORIZATION_MODE_ATTR,
  MEMORIZATION_REVEALED_CLASS,
  MEMORIZATION_TAJWEED_ERROR_CLASS,
} from "@/app/constants/recitation";
import {
  compareWordRef,
  formatWordLocation,
  parseWordLocation,
} from "@/app/lib/recitation-tracker/word-map";
import type { GateEvent, WordRef } from "@/app/lib/recitation-tracker/types";

export const MEMORIZATION_WORD_SELECTOR = ".fq-qword[data-fq-word]";
export const MEMORIZATION_WORD_LOCATION_ATTR = "data-fq-word";

const WORD_SELECTOR = MEMORIZATION_WORD_SELECTOR;
const LOCATION_ATTR = MEMORIZATION_WORD_LOCATION_ATTR;

export type WordRange = {
  start: WordRef;
  end: WordRef;
};

export type MemorizationClassListLike = {
  add(...tokens: string[]): void;
  remove(...tokens: string[]): void;
  contains(token: string): boolean;
};

export type MemorizationWordElement = {
  getAttribute(name: string): string | null;
  classList: MemorizationClassListLike;
  matches?: (selector: string) => boolean;
};

export type MemorizationDomScope = {
  querySelectorAll(
    selector: string,
  ): Iterable<MemorizationWordElement> | ArrayLike<MemorizationWordElement>;
  matches?: (selector: string) => boolean;
  getAttribute?: (name: string) => string | null;
  classList?: MemorizationClassListLike;
};

export type MemorizationDomRoot = MemorizationDomScope & {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

export type MemorizationMutationRecordLike = {
  type?: string;
  target?: unknown;
  addedNodes?: Iterable<unknown> | ArrayLike<unknown>;
};

export type MemorizationMutationObserverLike = {
  observe(target: unknown, options?: MutationObserverInit): void;
  disconnect(): void;
};

export type MemorizationMutationObserverCtor = new (
  callback: (records: MemorizationMutationRecordLike[]) => void,
) => MemorizationMutationObserverLike;

export type MemorizationDomState = {
  active: boolean;
  hideWords: boolean;
  revealedRanges: readonly WordRange[];
  hintedLocations: readonly string[];
  errorLocations: readonly string[];
  tajweedErrorLocations: readonly string[];
  activeErrorLocation: string | null;
  activeCurrentLocation: string | null;
};

export type CreateMemorizationDomControllerOptions = {
  root?: MemorizationDomRoot;
  observeTarget?: unknown;
  MutationObserverImpl?: MemorizationMutationObserverCtor;
};

export type MemorizationDomController = {
  activate: () => void;
  deactivate: () => void;
  setHideWords: (hide: boolean) => void;
  applyEvent: (event: GateEvent) => void;
  syncDom: (scope?: MemorizationDomScope) => void;
  getState: () => MemorizationDomState;
  dispose: () => void;
};

function cloneRef(ref: WordRef): WordRef {
  return { surah: ref.surah, ayah: ref.ayah, word: ref.word };
}

function canMergeRanges(currentEnd: WordRef, nextStart: WordRef): boolean {
  if (compareWordRef(currentEnd, nextStart) >= 0) {
    return true;
  }
  return (
    currentEnd.surah === nextStart.surah &&
    currentEnd.ayah === nextStart.ayah &&
    nextStart.word === currentEnd.word + 1
  );
}

/**
 * Normalizes `[incomingStart .. incomingEnd]` and merges it with any
 * overlapping or same-ayah adjacent intervals, while keeping non-contiguous
 * passage jumps separate so skipped verses in between stay masked.
 */
export function mergeRevealedRange(
  ranges: readonly WordRange[],
  incomingStart: WordRef,
  incomingEnd: WordRef,
): WordRange[] {
  const ordered =
    compareWordRef(incomingStart, incomingEnd) <= 0
      ? { start: cloneRef(incomingStart), end: cloneRef(incomingEnd) }
      : { start: cloneRef(incomingEnd), end: cloneRef(incomingStart) };

  const sorted = [
    ...ranges.map((r) => ({ start: cloneRef(r.start), end: cloneRef(r.end) })),
    ordered,
  ].sort((a, b) => compareWordRef(a.start, b.start));

  const merged: WordRange[] = [];
  for (const range of sorted) {
    const prev = merged[merged.length - 1];
    if (!prev || !canMergeRanges(prev.end, range.start)) {
      merged.push(range);
      continue;
    }
    if (compareWordRef(range.end, prev.end) > 0) {
      prev.end = range.end;
    }
  }
  return merged;
}

/**
 * Truncates or removes any revealed intervals at or past `cutoff` so a
 * belatedly confirmed mistake re-masks that word (and anything after it)
 * while leaving earlier verified words visible.
 */
export function trimRevealedRangesBefore(
  ranges: readonly WordRange[],
  cutoff: WordRef,
): WordRange[] {
  let maxEnd: WordRef | null = null;
  if (cutoff.word > 1) {
    maxEnd = { surah: cutoff.surah, ayah: cutoff.ayah, word: cutoff.word - 1 };
  } else if (cutoff.ayah > 1) {
    maxEnd = {
      surah: cutoff.surah,
      ayah: cutoff.ayah - 1,
      word: Number.MAX_SAFE_INTEGER,
    };
  } else if (cutoff.surah > 1) {
    maxEnd = {
      surah: cutoff.surah - 1,
      ayah: Number.MAX_SAFE_INTEGER,
      word: Number.MAX_SAFE_INTEGER,
    };
  }

  if (!maxEnd) {
    return [];
  }

  const trimmed: WordRange[] = [];
  for (const range of ranges) {
    if (compareWordRef(range.start, maxEnd) > 0) {
      continue;
    }
    const end =
      compareWordRef(range.end, maxEnd) <= 0
        ? cloneRef(range.end)
        : cloneRef(maxEnd);
    trimmed.push({
      start: cloneRef(range.start),
      end,
    });
  }
  return trimmed;
}

function isAtRevealedFrontier(
  mistakeRef: WordRef,
  ranges: readonly WordRange[],
): boolean {
  if (ranges.length === 0) {
    return true;
  }
  const maxRevealed = ranges[ranges.length - 1].end;
  if (compareWordRef(mistakeRef, maxRevealed) >= 0) {
    return true;
  }
  if (mistakeRef.surah !== maxRevealed.surah) {
    return false;
  }
  if (mistakeRef.ayah === maxRevealed.ayah) {
    return maxRevealed.word - mistakeRef.word <= 1;
  }
  return (
    mistakeRef.ayah === maxRevealed.ayah - 1 && maxRevealed.word === 1
  );
}

function isRefInRanges(ref: WordRef, ranges: readonly WordRange[]): boolean {
  for (const range of ranges) {
    if (compareWordRef(ref, range.start) < 0) {
      // Sorted ranges mean no subsequent interval can contain `ref`.
      return false;
    }
    if (compareWordRef(ref, range.end) <= 0) {
      return true;
    }
  }
  return false;
}

function setClassIfChanged(
  el: MemorizationWordElement,
  className: string,
  shouldHave: boolean,
): void {
  const has = el.classList.contains(className);
  if (shouldHave && !has) {
    el.classList.add(className);
  } else if (!shouldHave && has) {
    el.classList.remove(className);
  }
}

function clearElementClasses(el: MemorizationWordElement): void {
  setClassIfChanged(el, MEMORIZATION_REVEALED_CLASS, false);
  setClassIfChanged(el, MEMORIZATION_HINTED_CLASS, false);
  setClassIfChanged(el, MEMORIZATION_ERROR_CLASS, false);
  setClassIfChanged(el, MEMORIZATION_TAJWEED_ERROR_CLASS, false);
  setClassIfChanged(el, MEMORIZATION_CURRENT_CLASS, false);
}

function isDomScope(value: unknown): value is MemorizationDomScope {
  return (
    typeof value === "object" &&
    value !== null &&
    "querySelectorAll" in value &&
    typeof (value as { querySelectorAll: unknown }).querySelectorAll ===
      "function"
  );
}

function isWordElement(value: unknown): value is MemorizationWordElement {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<MemorizationWordElement>;
  if (
    typeof candidate.getAttribute !== "function" ||
    typeof candidate.classList !== "object" ||
    candidate.classList === null
  ) {
    return false;
  }
  if (typeof candidate.matches === "function") {
    return candidate.matches(WORD_SELECTOR);
  }
  return (
    candidate.classList.contains("fq-qword") &&
    candidate.getAttribute(LOCATION_ATTR) !== null
  );
}

function isSelfWordNode(
  scope: MemorizationDomScope,
): scope is MemorizationDomScope & MemorizationWordElement {
  return isWordElement(scope);
}

/**
 * Imperative multi-panel memorization DOM controller.
 * Keeps QuranSafha/QuranWord free of per-word React state (ADR 0021) by
 * syncing revealed, hinted, and error classes across every mounted copy of
 * each `[data-fq-word]` node and observing newly mounted panels or React
 * `className` rewrites.
 */
export function createMemorizationDomController(
  options?: CreateMemorizationDomControllerOptions,
): MemorizationDomController {
  let active = false;
  let hideWords = true;
  let revealedRanges: WordRange[] = [];
  const hintedLocations = new Set<string>();
  const errorLocations = new Set<string>();
  const tajweedErrorLocations = new Set<string>();
  const majorErrorIdsByLocation = new Map<string, Set<string>>();
  const tajweedErrorIdsByLocation = new Map<string, Set<string>>();
  let activeErrorLocation: string | null = null;
  let activeCurrentLocation: string | null = null;
  let observer: MemorizationMutationObserverLike | null = null;
  const parsedLocationCache = new WeakMap<
    MemorizationWordElement,
    { location: string; ref: WordRef | null }
  >();

  function resolveRoot(): MemorizationDomRoot | null {
    if (options?.root) return options.root;
    if (typeof document !== "undefined") {
      return document.documentElement;
    }
    return null;
  }

  function resolveObserveTarget(root: MemorizationDomRoot): unknown {
    if (options?.observeTarget !== undefined) return options.observeTarget;
    if (typeof document !== "undefined" && document.body) {
      return document.body;
    }
    return root;
  }

  function resolveObserverCtor(): MemorizationMutationObserverCtor | null {
    if (options?.MutationObserverImpl) return options.MutationObserverImpl;
    if (typeof MutationObserver !== "undefined") {
      return MutationObserver as unknown as MemorizationMutationObserverCtor;
    }
    return null;
  }

  function getCachedRef(
    el: MemorizationWordElement,
    location: string,
  ): WordRef | null {
    const cached = parsedLocationCache.get(el);
    if (cached && cached.location === location) {
      return cached.ref;
    }
    const ref = parseWordLocation(location);
    parsedLocationCache.set(el, { location, ref });
    return ref;
  }

  function syncElement(el: MemorizationWordElement): void {
    const location = el.getAttribute(LOCATION_ATTR);
    if (!location) return;
    const ref = getCachedRef(el, location);
    const shouldReveal =
      active && ref !== null && isRefInRanges(ref, revealedRanges);
    const shouldHint = active && hintedLocations.has(location);
    const shouldError = active && errorLocations.has(location);
    const shouldTajweedError =
      active && tajweedErrorLocations.has(location);
    const shouldCurrent = active && activeCurrentLocation === location;

    setClassIfChanged(el, MEMORIZATION_REVEALED_CLASS, shouldReveal);
    setClassIfChanged(el, MEMORIZATION_HINTED_CLASS, shouldHint);
    setClassIfChanged(el, MEMORIZATION_ERROR_CLASS, shouldError);
    setClassIfChanged(el, MEMORIZATION_TAJWEED_ERROR_CLASS, shouldTajweedError);
    setClassIfChanged(el, MEMORIZATION_CURRENT_CLASS, shouldCurrent);
  }

  function syncDom(scope?: MemorizationDomScope): void {
    const target = scope ?? resolveRoot();
    if (!target) return;
    if (isSelfWordNode(target)) {
      syncElement(target);
    }
    const matches = Array.from(target.querySelectorAll(WORD_SELECTOR));
    for (const el of matches) {
      syncElement(el);
    }
  }

  function syncLocations(locations: readonly string[]): void {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const loc of locations) {
      if (seen.has(loc) || parseWordLocation(loc) === null) continue;
      seen.add(loc);
      unique.push(loc);
    }
    if (unique.length === 0) return;
    const root = resolveRoot();
    if (!root) return;

    if (isSelfWordNode(root)) {
      const rootLoc = root.getAttribute(LOCATION_ATTR);
      if (rootLoc && seen.has(rootLoc)) {
        syncElement(root);
      }
    }

    const selector = unique
      .map((loc) => `.fq-qword[${LOCATION_ATTR}="${loc}"]`)
      .join(",");
    const matches = Array.from(root.querySelectorAll(selector));
    for (const el of matches) {
      syncElement(el);
    }
  }

  function syncLocation(location: string): void {
    syncLocations([location]);
  }

  function stripAllWordClasses(root: MemorizationDomRoot): void {
    const targets: MemorizationWordElement[] = [];
    if (isSelfWordNode(root)) {
      targets.push(root);
    }
    targets.push(...Array.from(root.querySelectorAll(`[${LOCATION_ATTR}]`)));
    for (const el of targets) {
      clearElementClasses(el);
    }
  }

  function syncErrorLocationClasses(location: string): void {
    const hasMajor = (majorErrorIdsByLocation.get(location)?.size ?? 0) > 0;
    const hasTajweed = (tajweedErrorIdsByLocation.get(location)?.size ?? 0) > 0;
    if (hasMajor) {
      errorLocations.add(location);
      tajweedErrorLocations.delete(location);
    } else if (hasTajweed) {
      errorLocations.delete(location);
      tajweedErrorLocations.add(location);
    } else {
      errorLocations.delete(location);
      tajweedErrorLocations.delete(location);
    }
  }

  function clearSessionState(): void {
    revealedRanges = [];
    hintedLocations.clear();
    errorLocations.clear();
    tajweedErrorLocations.clear();
    majorErrorIdsByLocation.clear();
    tajweedErrorIdsByLocation.clear();
    activeErrorLocation = null;
    activeCurrentLocation = null;
  }

  function syncHideAttr(root: MemorizationDomRoot): void {
    if (hideWords) {
      root.setAttribute(MEMORIZATION_HIDE_ATTR, MEMORIZATION_HIDE_ACTIVE);
    } else {
      root.removeAttribute(MEMORIZATION_HIDE_ATTR);
    }
  }

  function attachObserver(root: MemorizationDomRoot): void {
    if (observer) return;
    const target = resolveObserveTarget(root);
    const ObserverCtor = resolveObserverCtor();
    if (!target || !ObserverCtor) return;

    observer = new ObserverCtor((records) => {
      if (!active) return;
      for (const record of records) {
        if (record.type === "attributes" && isWordElement(record.target)) {
          syncElement(record.target);
          continue;
        }
        if (!record.addedNodes) continue;
        for (const node of Array.from(record.addedNodes)) {
          if (isDomScope(node)) {
            syncDom(node);
          } else if (isWordElement(node)) {
            syncElement(node);
          }
        }
      }
    });
    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  function detachObserver(): void {
    if (!observer) return;
    observer.disconnect();
    observer = null;
  }

  function activate(): void {
    const root = resolveRoot();
    if (active) {
      if (root) {
        root.setAttribute(MEMORIZATION_MODE_ATTR, MEMORIZATION_MODE_ACTIVE);
        syncHideAttr(root);
        attachObserver(root);
      }
      return;
    }
    active = true;
    if (!root) return;
    root.setAttribute(MEMORIZATION_MODE_ATTR, MEMORIZATION_MODE_ACTIVE);
    syncHideAttr(root);
    attachObserver(root);
    syncDom(root);
  }

  function deactivate(): void {
    detachObserver();
    active = false;
    clearSessionState();
    const root = resolveRoot();
    if (!root) return;
    root.removeAttribute(MEMORIZATION_MODE_ATTR);
    root.removeAttribute(MEMORIZATION_HIDE_ATTR);
    stripAllWordClasses(root);
  }

  function setHideWords(hide: boolean): void {
    hideWords = hide;
    if (!active) return;
    const root = resolveRoot();
    if (!root) return;
    syncHideAttr(root);
  }

  function applyEvent(event: GateEvent): void {
    switch (event.type) {
      case "reveal": {
        const spanStartRef =
          (typeof event.spanStart === "string"
            ? parseWordLocation(event.spanStart)
            : null) ?? event.ref;
        revealedRanges = mergeRevealedRange(
          revealedRanges,
          spanStartRef,
          event.ref,
        );
        const prevCurrent = activeCurrentLocation;
        if (event.hinted === true) {
          hintedLocations.add(event.location);
          majorErrorIdsByLocation.delete(event.location);
          tajweedErrorIdsByLocation.delete(event.location);
          errorLocations.delete(event.location);
          tajweedErrorLocations.delete(event.location);
          if (activeErrorLocation === event.location) {
            const remaining = Array.from(errorLocations);
            activeErrorLocation = remaining[remaining.length - 1] ?? null;
          }
          activeCurrentLocation = null;
        } else {
          activeCurrentLocation = event.location;
        }
        if (active) {
          if (
            spanStartRef.surah === event.ref.surah &&
            spanStartRef.ayah === event.ref.ayah &&
            event.ref.word >= spanStartRef.word &&
            event.ref.word - spanStartRef.word <= 4
          ) {
            const spanLocations: string[] = [];
            for (let w = spanStartRef.word; w <= event.ref.word; w++) {
              spanLocations.push(
                formatWordLocation({
                  surah: event.ref.surah,
                  ayah: event.ref.ayah,
                  word: w,
                }),
              );
            }
            if (
              prevCurrent &&
              prevCurrent !== activeCurrentLocation &&
              !spanLocations.includes(prevCurrent)
            ) {
              spanLocations.push(prevCurrent);
            }
            syncLocations(spanLocations);
          } else {
            syncDom();
          }
        }
        return;
      }
      case "cursor": {
        const prevCurrent = activeCurrentLocation;
        activeCurrentLocation = event.location;
        if (active) {
          if (prevCurrent && prevCurrent !== event.location) {
            syncLocations([prevCurrent, event.location]);
          } else {
            syncLocation(event.location);
          }
        }
        return;
      }
      case "suspected":
        // Momentary hesitation must never cause a red flash on hidden text.
        return;
      case "error": {
        const isSkippedPassage =
          event.mistake.errorClass === "skipped_passage";
        if (
          isSkippedPassage &&
          isAtRevealedFrontier(event.mistake.ref, revealedRanges)
        ) {
          revealedRanges = trimRevealedRangesBefore(
            revealedRanges,
            event.mistake.ref,
          );
          Array.from(hintedLocations).forEach((loc) => {
            const ref = parseWordLocation(loc);
            if (ref && compareWordRef(ref, event.mistake.ref) >= 0) {
              hintedLocations.delete(loc);
            }
          });
        } else {
          // Keep non-blocking mistakes (and any contiguous preceding words)
          // inside revealedRanges so no blank hole appears before a red word
          // and resolving the error on retry leaves the word cleanly visible.
          const lastRange = revealedRanges[revealedRanges.length - 1];
          const bridgeStart =
            lastRange &&
            compareWordRef(event.mistake.ref, lastRange.end) > 0 &&
            (event.mistake.ref.surah === lastRange.end.surah ||
              (event.mistake.ref.surah === lastRange.end.surah + 1 &&
                event.mistake.ref.ayah === 1))
              ? lastRange.end
              : event.mistake.ref;
          revealedRanges = mergeRevealedRange(
            revealedRanges,
            bridgeStart,
            event.mistake.ref,
          );
        }
        if (event.mistake.severity === "tajweed") {
          let ids = tajweedErrorIdsByLocation.get(event.mistake.location);
          if (!ids) {
            ids = new Set<string>();
            tajweedErrorIdsByLocation.set(event.mistake.location, ids);
          }
          ids.add(event.mistake.id);
        } else {
          majorErrorIdsByLocation.set(
            event.mistake.location,
            new Set<string>([event.mistake.id]),
          );
        }
        syncErrorLocationClasses(event.mistake.location);
        hintedLocations.delete(event.mistake.location);
        if (
          isSkippedPassage ||
          activeCurrentLocation === event.mistake.location
        ) {
          activeCurrentLocation = null;
        }
        activeErrorLocation = event.mistake.location;
        if (active) {
          syncDom();
        }
        return;
      }
      case "resolve": {
        const hadMajorBefore = errorLocations.has(event.location);
        const hadTajweedBefore = tajweedErrorLocations.has(event.location);
        const majorIds = majorErrorIdsByLocation.get(event.location);
        const tajweedIds = tajweedErrorIdsByLocation.get(event.location);
        const removedExactMajor = majorIds?.delete(event.id) ?? false;
        const removedExactTajweed = tajweedIds?.delete(event.id) ?? false;
        if (majorIds?.size === 0) {
          majorErrorIdsByLocation.delete(event.location);
        }
        if (tajweedIds?.size === 0) {
          tajweedErrorIdsByLocation.delete(event.location);
        }
        if (!removedExactMajor && !removedExactTajweed) {
          if (event.severity === "tajweed") {
            // Do not clear major errors when resolving an unknown/superseded Tajweed ID.
          } else if (event.severity === "major") {
            // Never clear Tajweed errors or a newer active major ID when a superseded major ID resolves.
          } else if (
            (majorErrorIdsByLocation.get(event.location)?.size ?? 0) === 0 &&
            (tajweedErrorIdsByLocation.get(event.location)?.size ?? 0) === 0
          ) {
            majorErrorIdsByLocation.delete(event.location);
            tajweedErrorIdsByLocation.delete(event.location);
          }
        }
        syncErrorLocationClasses(event.location);
        const hasMajorAfter = errorLocations.has(event.location);
        const hasTajweedAfter = tajweedErrorLocations.has(event.location);
        if (
          hadMajorBefore !== hasMajorAfter ||
          hadTajweedBefore !== hasTajweedAfter
        ) {
          if (activeErrorLocation === event.location && !hasMajorAfter) {
            const remaining = Array.from(errorLocations);
            activeErrorLocation = remaining[remaining.length - 1] ?? null;
          }
          if (active) syncLocation(event.location);
        }
        return;
      }
      case "reset":
        clearSessionState();
        if (active) syncDom();
        return;
      default: {
        const _exhaustive: never = event;
        void _exhaustive;
      }
    }
  }

  function getState(): MemorizationDomState {
    return {
      active,
      hideWords,
      revealedRanges: revealedRanges.map((r) => ({
        start: cloneRef(r.start),
        end: cloneRef(r.end),
      })),
      hintedLocations: Array.from(hintedLocations),
      errorLocations: Array.from(errorLocations),
      tajweedErrorLocations: Array.from(tajweedErrorLocations),
      activeErrorLocation,
      activeCurrentLocation,
    };
  }

  function dispose(): void {
    deactivate();
  }

  return {
    activate,
    deactivate,
    setHideWords,
    applyEvent,
    syncDom,
    getState,
    dispose,
  };
}
