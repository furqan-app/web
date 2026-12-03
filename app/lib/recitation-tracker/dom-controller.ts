import {
  MEMORIZATION_ERROR_CLASS,
  MEMORIZATION_HINTED_CLASS,
  MEMORIZATION_MODE_ACTIVE,
  MEMORIZATION_MODE_ATTR,
  MEMORIZATION_REVEALED_CLASS,
} from "@/app/constants/recitation";
import {
  compareWordRef,
  parseWordLocation,
} from "@/app/lib/recitation-tracker/word-map";
import type { GateEvent, WordRef } from "@/app/lib/recitation-tracker/types";

const WORD_SELECTOR = ".fq-qword[data-fq-word]";
const LOCATION_ATTR = "data-fq-word";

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
  revealedRanges: readonly WordRange[];
  hintedLocations: readonly string[];
  activeErrorLocation: string | null;
};

export type CreateMemorizationDomControllerOptions = {
  root?: MemorizationDomRoot;
  observeTarget?: unknown;
  MutationObserverImpl?: MemorizationMutationObserverCtor;
};

export type MemorizationDomController = {
  activate: () => void;
  deactivate: () => void;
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
  let revealedRanges: WordRange[] = [];
  const hintedLocations = new Set<string>();
  let activeErrorLocation: string | null = null;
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
    const shouldError = active && activeErrorLocation === location;

    setClassIfChanged(el, MEMORIZATION_REVEALED_CLASS, shouldReveal);
    setClassIfChanged(el, MEMORIZATION_HINTED_CLASS, shouldHint);
    setClassIfChanged(el, MEMORIZATION_ERROR_CLASS, shouldError);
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

  function syncLocation(location: string): void {
    if (parseWordLocation(location) === null) return;
    const root = resolveRoot();
    if (!root) return;
    const selector = `.fq-qword[${LOCATION_ATTR}="${location}"]`;
    if (
      isSelfWordNode(root) &&
      root.getAttribute(LOCATION_ATTR) === location
    ) {
      syncElement(root);
    }
    const matches = Array.from(root.querySelectorAll(selector));
    for (const el of matches) {
      syncElement(el);
    }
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

  function clearSessionState(): void {
    revealedRanges = [];
    hintedLocations.clear();
    activeErrorLocation = null;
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
        attachObserver(root);
      }
      return;
    }
    active = true;
    if (!root) return;
    root.setAttribute(MEMORIZATION_MODE_ATTR, MEMORIZATION_MODE_ACTIVE);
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
    stripAllWordClasses(root);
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
        if (event.hinted === true) {
          hintedLocations.add(event.location);
        }
        if (activeErrorLocation === event.location) {
          activeErrorLocation = null;
        }
        if (active) syncDom();
        return;
      }
      case "suspected":
        // Momentary hesitation must never cause a red flash on hidden text.
        return;
      case "error": {
        const prevErrorLocation = activeErrorLocation;
        activeErrorLocation = event.mistake.location;
        if (active) {
          if (
            prevErrorLocation &&
            prevErrorLocation !== event.mistake.location
          ) {
            syncLocation(prevErrorLocation);
          }
          syncLocation(event.mistake.location);
        }
        return;
      }
      case "resolve":
        if (activeErrorLocation === event.location) {
          activeErrorLocation = null;
          if (active) syncLocation(event.location);
        }
        return;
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
      revealedRanges: revealedRanges.map((r) => ({
        start: cloneRef(r.start),
        end: cloneRef(r.end),
      })),
      hintedLocations: Array.from(hintedLocations),
      activeErrorLocation,
    };
  }

  function dispose(): void {
    deactivate();
  }

  return {
    activate,
    deactivate,
    applyEvent,
    syncDom,
    getState,
    dispose,
  };
}
