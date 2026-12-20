import { describe, expect, it, vi } from "vitest";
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
  createMemorizationDomController,
  mergeRevealedRange,
  trimRevealedRangesBefore,
  type GateEvent,
  type MemorizationClassListLike,
  type MemorizationDomRoot,
  type MemorizationDomScope,
  type MemorizationMutationObserverCtor,
  type MemorizationMutationRecordLike,
  type MemorizationWordElement,
} from "@/app/lib/recitation-tracker";

function createFakeClassList(initial: string[] = []): MemorizationClassListLike & {
  values: () => string[];
} {
  const set = new Set<string>(initial);
  return {
    add: (...tokens) => {
      for (const t of tokens) set.add(t);
    },
    remove: (...tokens) => {
      for (const t of tokens) set.delete(t);
    },
    contains: (token) => set.has(token),
    values: () => Array.from(set),
  };
}

function createFakeElement(
  location: string | null,
  initialClasses: string[] = ["fq-qword"],
): MemorizationWordElement & {
  classes: MemorizationClassListLike & { values: () => string[] };
  isWord: boolean;
} {
  const classes = createFakeClassList(initialClasses);
  return {
    isWord: classes.contains("fq-qword") && location !== null,
    classes,
    classList: classes,
    getAttribute: (name: string) => (name === "data-fq-word" ? location : null),
  };
}

function queryElements(
  elements: ReturnType<typeof createFakeElement>[],
  selector: string,
): ReturnType<typeof createFakeElement>[] {
  if (selector.includes(",")) {
    const matched = new Set<ReturnType<typeof createFakeElement>>();
    for (const part of selector.split(",")) {
      for (const el of queryElements(elements, part.trim())) {
        matched.add(el);
      }
    }
    return Array.from(matched);
  }
  if (selector === ".fq-qword[data-fq-word]") {
    return elements.filter((el) => el.isWord);
  }
  const exactMatch = selector.match(/^\.fq-qword\[data-fq-word="([^"]+)"\]$/);
  if (exactMatch) {
    const loc = exactMatch[1];
    return elements.filter(
      (el) => el.isWord && el.getAttribute("data-fq-word") === loc,
    );
  }
  if (selector === "[data-fq-word]") {
    return elements.filter((el) => el.getAttribute("data-fq-word") !== null);
  }
  return [];
}

function createFakeRoot(elements: ReturnType<typeof createFakeElement>[]) {
  const attrs = new Map<string, string>();
  const root: MemorizationDomRoot & { attrs: Map<string, string> } = {
    attrs,
    setAttribute: (name, value) => {
      attrs.set(name, value);
    },
    removeAttribute: (name) => {
      attrs.delete(name);
    },
    getAttribute: (name) => attrs.get(name) ?? null,
    querySelectorAll: (selector) => queryElements(elements, selector),
  };
  return root;
}

function createFakeScope(
  elements: ReturnType<typeof createFakeElement>[],
): MemorizationDomScope {
  return {
    querySelectorAll: (selector) => queryElements(elements, selector),
  };
}

function createFakeObserverHarness() {
  let latestCallback:
    | ((records: MemorizationMutationRecordLike[]) => void)
    | null = null;
  const observe = vi.fn();
  const disconnect = vi.fn();

  const Ctor: MemorizationMutationObserverCtor = class {
    constructor(cb: (records: MemorizationMutationRecordLike[]) => void) {
      latestCallback = cb;
    }
    observe = observe;
    disconnect = disconnect;
  };

  return {
    Ctor,
    observe,
    disconnect,
    triggerChildList: (addedNodes: unknown[]) => {
      latestCallback?.([{ type: "childList", addedNodes }]);
    },
    triggerClassMutation: (target: unknown) => {
      latestCallback?.([{ type: "attributes", target }]);
    },
  };
}

describe("mergeRevealedRange", () => {
  it("merges overlapping and same-ayah consecutive ranges while keeping non-contiguous jumps separate", () => {
    let ranges = mergeRevealedRange(
      [],
      { surah: 2, ayah: 2, word: 1 },
      { surah: 2, ayah: 2, word: 3 },
    );
    ranges = mergeRevealedRange(
      ranges,
      { surah: 2, ayah: 2, word: 4 },
      { surah: 2, ayah: 2, word: 5 },
    );
    // Reversed input order normalizes automatically
    ranges = mergeRevealedRange(
      ranges,
      { surah: 2, ayah: 10, word: 4 },
      { surah: 2, ayah: 10, word: 2 },
    );

    expect(ranges).toEqual([
      {
        start: { surah: 2, ayah: 2, word: 1 },
        end: { surah: 2, ayah: 2, word: 5 },
      },
      {
        start: { surah: 2, ayah: 10, word: 2 },
        end: { surah: 2, ayah: 10, word: 4 },
      },
    ]);
  });

  it("trimRevealedRangesBefore truncates intervals at or past cutoff while preserving earlier words", () => {
    const ranges = [
      {
        start: { surah: 2, ayah: 2, word: 1 },
        end: { surah: 2, ayah: 2, word: 6 },
      },
      {
        start: { surah: 2, ayah: 3, word: 1 },
        end: { surah: 2, ayah: 3, word: 2 },
      },
    ];

    expect(
      trimRevealedRangesBefore(ranges, { surah: 2, ayah: 2, word: 4 }),
    ).toEqual([
      {
        start: { surah: 2, ayah: 2, word: 1 },
        end: { surah: 2, ayah: 2, word: 3 },
      },
    ]);

    expect(
      trimRevealedRangesBefore(ranges, { surah: 2, ayah: 3, word: 1 }),
    ).toEqual([
      {
        start: { surah: 2, ayah: 2, word: 1 },
        end: { surah: 2, ayah: 2, word: 6 },
      },
    ]);
  });
});

describe("createMemorizationDomController", () => {
  it("activates, toggles all multi-panel matches, and cleanly deactivates", () => {
    const p1w1 = createFakeElement("2:2:1");
    const p2w1 = createFakeElement("2:2:1");
    const p1w2 = createFakeElement("2:2:2");
    const ayahEnd = createFakeElement("2:2:3", ["fq-ayah-end"]);

    const root = createFakeRoot([p1w1, p2w1, p1w2, ayahEnd]);
    const observerHarness = createFakeObserverHarness();
    const observeTarget = {};

    const controller = createMemorizationDomController({
      root,
      observeTarget,
      MutationObserverImpl: observerHarness.Ctor,
    });

    controller.activate();
    expect(root.attrs.get(MEMORIZATION_MODE_ATTR)).toBe(
      MEMORIZATION_MODE_ACTIVE,
    );
    expect(root.attrs.get(MEMORIZATION_HIDE_ATTR)).toBe(
      MEMORIZATION_HIDE_ACTIVE,
    );
    expect(observerHarness.observe).toHaveBeenCalledTimes(1);
    expect(observerHarness.observe).toHaveBeenCalledWith(observeTarget, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });

    // Idempotent second activate call should not re-attach observer
    controller.activate();
    expect(observerHarness.observe).toHaveBeenCalledTimes(1);

    controller.applyEvent({
      type: "reveal",
      location: "2:2:1",
      ref: { surah: 2, ayah: 2, word: 1 },
      spanStart: "2:2:1",
      verseKey: "2:2",
    });

    expect(p1w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(p2w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(p1w1.classes.contains(MEMORIZATION_CURRENT_CLASS)).toBe(true);
    expect(p1w2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(ayahEnd.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);

    // Moving cursor shifts fq-word-current cleanly without touching revealed state.
    controller.applyEvent({
      type: "cursor",
      location: "2:2:2",
      ref: { surah: 2, ayah: 2, word: 2 },
    });
    expect(p1w1.classes.contains(MEMORIZATION_CURRENT_CLASS)).toBe(false);
    expect(p1w2.classes.contains(MEMORIZATION_CURRENT_CLASS)).toBe(true);

    // Toggling hideWords toggles root hide attribute cleanly while keeping active mode.
    controller.setHideWords(false);
    expect(root.attrs.has(MEMORIZATION_HIDE_ATTR)).toBe(false);
    controller.setHideWords(true);
    expect(root.attrs.get(MEMORIZATION_HIDE_ATTR)).toBe(
      MEMORIZATION_HIDE_ACTIVE,
    );

    controller.deactivate();
    expect(root.attrs.has(MEMORIZATION_MODE_ATTR)).toBe(false);
    expect(root.attrs.has(MEMORIZATION_HIDE_ATTR)).toBe(false);
    expect(observerHarness.disconnect).toHaveBeenCalledTimes(1);
    expect(p1w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(p2w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(p1w2.classes.contains(MEMORIZATION_CURRENT_CLASS)).toBe(false);
    expect(controller.getState()).toEqual({
      active: false,
      hideWords: true,
      revealedRanges: [],
      hintedLocations: [],
      errorLocations: [],
      tajweedErrorLocations: [],
      activeErrorLocation: null,
      activeCurrentLocation: null,
    });
  });

  it("routes Tajweed-severity errors to the non-destructive Tajweed class and clears them on resolve", () => {
    const w1 = createFakeElement("2:4:1");
    const w2 = createFakeElement("2:4:2");
    const controller = createMemorizationDomController({
      root: createFakeRoot([w1, w2]),
      observeTarget: null,
    });
    controller.activate();
    controller.applyEvent({
      type: "reveal",
      location: "2:4:1",
      ref: { surah: 2, ayah: 4, word: 1 },
      spanStart: "2:4:1",
      verseKey: "2:4",
    });
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "t-1",
        errorClass: "tajweed_ikhfa",
        location: "2:4:1",
        ref: { surah: 2, ayah: 4, word: 1 },
        confidence: 0.8,
        severity: "tajweed",
      },
    });
    expect(w1.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(true);
    expect(w1.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w2.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(false);
    expect(controller.getState().tajweedErrorLocations).toEqual(["2:4:1"]);
    expect(controller.getState().errorLocations).toEqual([]);

    controller.applyEvent({
      type: "resolve",
      id: "t-1",
      location: "2:4:1",
      reason: "retry",
    });
    expect(w1.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(false);
    expect(w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(controller.getState().tajweedErrorLocations).toEqual([]);

    controller.applyEvent({
      type: "error",
      mistake: {
        id: "t-2",
        errorClass: "tajweed_qalqalah",
        location: "2:4:2",
        ref: { surah: 2, ayah: 4, word: 2 },
        confidence: 0.8,
        severity: "tajweed",
      },
    });
    controller.deactivate();
    expect(w2.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(false);
  });

  it("expands contiguous and cross-ayah reveal spans without leaking across non-contiguous jumps", () => {
    const words = [
      createFakeElement("2:1:1"),
      createFakeElement("2:2:1"),
      createFakeElement("2:2:2"),
      createFakeElement("2:2:3"),
      createFakeElement("2:2:4"),
      createFakeElement("2:5:1"),
      createFakeElement("2:10:1"),
      createFakeElement("2:10:2"),
    ];
    const root = createFakeRoot(words);
    const controller = createMemorizationDomController({
      root,
      observeTarget: null,
    });
    controller.activate();

    // Cross-ayah continuous span 2:1:1 -> 2:2:3 should reveal 2:1:1..2:2:3 and leave 2:2:4 masked
    controller.applyEvent({
      type: "reveal",
      location: "2:2:3",
      ref: { surah: 2, ayah: 2, word: 3 },
      spanStart: "2:1:1",
      verseKey: "2:2",
    });

    for (const w of words.slice(0, 4)) {
      expect(w.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    }
    expect(words[4].classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);

    // Malformed / non-string runtime spanStart degrades safely to event.ref
    controller.applyEvent({
      type: "reveal",
      location: "2:2:4",
      ref: { surah: 2, ayah: 2, word: 4 },
      spanStart: undefined as unknown as string,
      verseKey: "2:2",
    });
    expect(words[4].classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);

    // Free recitation jump to 2:10:1..2:10:2 must keep 2:5:1 masked
    controller.applyEvent({
      type: "reveal",
      location: "2:10:2",
      ref: { surah: 2, ayah: 10, word: 2 },
      spanStart: "2:10:1",
      verseKey: "2:10",
    });

    expect(words[5].classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(words[6].classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(words[7].classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
  });

  it("ignores suspected events, replaces prior active errors, ignores non-matching resolves, and highlights hints", () => {
    const w4 = createFakeElement("2:2:4");
    const w5 = createFakeElement("2:2:5");
    const w6 = createFakeElement("2:2:6");
    const root = createFakeRoot([w4, w5, w6]);
    const controller = createMemorizationDomController({
      root,
      observeTarget: null,
    });
    controller.activate();

    controller.applyEvent({
      type: "suspected",
      mistake: {
        id: "m-1",
        errorClass: "wrong_word",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.5,
      },
    });
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w5.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);

    controller.applyEvent({
      type: "error",
      mistake: {
        id: "m-1",
        errorClass: "wrong_word",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.95,
      },
    });
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);

    // Belatedly confirming an error on w4 must re-mask w4 and mark only w4 red.
    controller.applyEvent({
      type: "reveal",
      location: "2:2:6",
      ref: { surah: 2, ayah: 2, word: 6 },
      spanStart: "2:2:4",
      verseKey: "2:2",
    });
    expect(w4.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w5.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    // skippable vs non-blocking error behavior:
    // skipped_passage at frontier re-masks w5 and w6; non-blocking word errors keep revealed words visible.
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "m-trim",
        errorClass: "skipped_passage",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.94,
      },
    });
    expect(w4.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w5.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(w6.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Trimming hinted locations at/after a skipped_passage keeps earlier hints
    // while removing hints and revealed classes from the skipped word onward.
    const hintW1 = createFakeElement("2:2:1");
    const hintW2 = createFakeElement("2:2:2");
    const hintW3 = createFakeElement("2:2:3");
    const hintController = createMemorizationDomController({
      root: createFakeRoot([hintW1, hintW2, hintW3]),
      observeTarget: null,
    });
    hintController.activate();
    hintController.applyEvent({
      type: "reveal",
      location: "2:2:1",
      ref: { surah: 2, ayah: 2, word: 1 },
      spanStart: "2:2:1",
      verseKey: "2:2",
      hinted: true,
    });
    hintController.applyEvent({
      type: "reveal",
      location: "2:2:2",
      ref: { surah: 2, ayah: 2, word: 2 },
      spanStart: "2:2:2",
      verseKey: "2:2",
      hinted: true,
    });
    hintController.applyEvent({
      type: "reveal",
      location: "2:2:3",
      ref: { surah: 2, ayah: 2, word: 3 },
      spanStart: "2:2:3",
      verseKey: "2:2",
      hinted: true,
    });
    hintController.applyEvent({
      type: "error",
      mistake: {
        id: "m-trim-hint",
        errorClass: "skipped_passage",
        location: "2:2:2",
        ref: { surah: 2, ayah: 2, word: 2 },
        confidence: 0.95,
      },
    });
    expect(hintW1.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(true);
    expect(hintW1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(hintW2.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(false);
    expect(hintW2.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(hintW3.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(false);
    expect(hintW3.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);

    // Word-level errors preserve revealed words and persist multiple red words simultaneously.
    const jumpW1 = createFakeElement("2:2:4");
    const jumpW2 = createFakeElement("2:5:3");
    const jumpController = createMemorizationDomController({
      root: createFakeRoot([jumpW1, jumpW2]),
      observeTarget: null,
    });
    jumpController.activate();
    jumpController.applyEvent({
      type: "reveal",
      location: "2:5:3",
      ref: { surah: 2, ayah: 5, word: 3 },
      spanStart: "2:2:1",
      verseKey: "2:5",
    });
    jumpController.applyEvent({
      type: "error",
      mistake: {
        id: "m-jump-stale",
        errorClass: "wrong_word",
        location: "2:2:4",
        ref: { surah: 2, ayah: 2, word: 4 },
        confidence: 0.9,
      },
    });
    expect(jumpW1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(jumpW2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(jumpW1.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Additional word-level error on w6 keeps prior error class on w5 active simultaneously.
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "m-2",
        errorClass: "omitted_word",
        location: "2:2:6",
        ref: { surah: 2, ayah: 2, word: 6 },
        confidence: 0.91,
      },
    });
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(controller.getState().errorLocations).toEqual(["2:2:5", "2:2:6"]);

    // Non-matching superseded resolve leaves both w5 (`m-trim`) and w6 (`m-2`) active.
    controller.applyEvent({
      type: "resolve",
      id: "m-1",
      location: "2:2:5",
      reason: "uncertain",
      severity: "major",
    });
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Matching resolve clears only w5 while keeping w6 active.
    controller.applyEvent({
      type: "resolve",
      id: "m-trim",
      location: "2:2:5",
      reason: "uncertain",
      severity: "major",
    });
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Matching resolve clears w6 error while keeping the word revealed (never creates a blank hole).
    controller.applyEvent({
      type: "resolve",
      id: "m-2",
      location: "2:2:6",
      reason: "uncertain",
    });
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w6.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);

    // Error followed by hinted reveal clears error and applies hint + reveal
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "m-3",
        errorClass: "omitted_word",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.9,
      },
    });
    controller.applyEvent({
      type: "reveal",
      location: "2:2:5",
      ref: { surah: 2, ayah: 2, word: 5 },
      spanStart: "2:2:4",
      verseKey: "2:2",
      hinted: true,
    });
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w5.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w5.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(true);
  });

  it("resets classes while active, recovers React class rewrites via observer, and ignores post-deactivate records", () => {
    const initialWord = createFakeElement("2:2:1");
    const root = createFakeRoot([initialWord]);
    const observerHarness = createFakeObserverHarness();
    const controller = createMemorizationDomController({
      root,
      observeTarget: {},
      MutationObserverImpl: observerHarness.Ctor,
    });

    // Event emitted before activation is retained cleanly and synced on activate
    controller.applyEvent({
      type: "reveal",
      location: "2:2:2",
      ref: { surah: 2, ayah: 2, word: 2 },
      spanStart: "2:2:1",
      verseKey: "2:2",
      hinted: true,
    });
    expect(initialWord.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      false,
    );

    controller.activate();
    expect(initialWord.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      true,
    );

    controller.applyEvent({
      type: "error",
      mistake: {
        id: "m-4",
        errorClass: "wrong_word",
        location: "2:2:3",
        ref: { surah: 2, ayah: 2, word: 3 },
        confidence: 0.92,
      },
    });

    // Newly mounted panel and standalone self-word node appear in ReaderPager
    const newlyMountedW1 = createFakeElement("2:2:1");
    const newlyMountedW2 = createFakeElement("2:2:2");
    const newlyMountedW3 = createFakeElement("2:2:3");
    const newlyMountedW4 = createFakeElement("2:2:4");
    const standaloneW1 = createFakeElement("2:2:1");
    const newPanel = createFakeScope([
      newlyMountedW1,
      newlyMountedW2,
      newlyMountedW3,
      newlyMountedW4,
    ]);
    observerHarness.triggerChildList([newPanel, standaloneW1, "ignored-text"]);

    expect(newlyMountedW1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      true,
    );
    expect(standaloneW1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      true,
    );
    expect(newlyMountedW2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      true,
    );
    expect(newlyMountedW2.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(
      true,
    );
    expect(newlyMountedW3.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(newlyMountedW4.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      false,
    );

    // Simulate React className overwrite wiping imperative classes -> attributes mutation restores them
    newlyMountedW2.classList.remove(
      MEMORIZATION_REVEALED_CLASS,
      MEMORIZATION_HINTED_CLASS,
    );
    newlyMountedW3.classList.remove(MEMORIZATION_ERROR_CLASS);
    observerHarness.triggerClassMutation(newlyMountedW2);
    observerHarness.triggerClassMutation(newlyMountedW3);
    expect(newlyMountedW2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      true,
    );
    expect(newlyMountedW2.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(
      true,
    );
    expect(newlyMountedW3.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Late records delivered after deactivate must be ignored
    controller.deactivate();
    const postDeactivateWord = createFakeElement("2:2:1");
    observerHarness.triggerChildList([createFakeScope([postDeactivateWord])]);
    expect(
      postDeactivateWord.classes.contains(MEMORIZATION_REVEALED_CLASS),
    ).toBe(false);

    // Reset keeps active mode while stripping word classes
    const resetRoot = createFakeRoot([newlyMountedW1, newlyMountedW2]);
    const resetController = createMemorizationDomController({
      root: resetRoot,
      observeTarget: null,
    });
    resetController.activate();
    const revealEvent: GateEvent = {
      type: "reveal",
      location: "2:2:2",
      ref: { surah: 2, ayah: 2, word: 2 },
      spanStart: "2:2:1",
      verseKey: "2:2",
      hinted: true,
    };
    resetController.applyEvent(revealEvent);
    expect(newlyMountedW2.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(
      true,
    );

    resetController.applyEvent({ type: "reset" });
    expect(resetRoot.attrs.get(MEMORIZATION_MODE_ATTR)).toBe(
      MEMORIZATION_MODE_ACTIVE,
    );
    expect(newlyMountedW1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(
      false,
    );
    expect(newlyMountedW2.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(
      false,
    );
    resetController.dispose();
    expect(resetController.getState().active).toBe(false);
  });

  it("bridges non-blocking word errors into revealedRanges so no blank word precedes them and resolve keeps text visible", () => {
    const w1 = createFakeElement("92:10:1");
    const w2 = createFakeElement("92:10:2");
    const w3 = createFakeElement("92:11:1");
    const root = createFakeRoot([w1, w2, w3]);
    const controller = createMemorizationDomController({
      root,
      observeTarget: null,
    });
    controller.activate();

    controller.applyEvent({
      type: "reveal",
      location: "92:10:1",
      ref: { surah: 92, ayah: 10, word: 1 },
      spanStart: "92:10:1",
      verseKey: "92:10",
    });
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "err-11-1",
        errorClass: "wrong_word",
        location: "92:11:1",
        ref: { surah: 92, ayah: 11, word: 1 },
        confidence: 0.9,
      },
    });

    // 92:10:2 between 92:10:1 and red 92:11:1 is revealed (never blank); 92:11:1 is red + revealed.
    expect(w2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w3.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(w3.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);

    // Resolving 92:11:1 removes red while leaving it revealed (never hides it back to blank).
    controller.applyEvent({
      type: "resolve",
      id: "err-11-1",
      location: "92:11:1",
      reason: "retry",
    });
    expect(w3.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w3.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    controller.dispose();
  });

  it("keeps bridged Hint reveals contiguous across ayah boundaries with zero blank holes", () => {
    const w11_1 = createFakeElement("92:11:1");
    const w11_2 = createFakeElement("92:11:2");
    const w12_1 = createFakeElement("92:12:1");
    const root = createFakeRoot([w11_1, w11_2, w12_1]);
    const controller = createMemorizationDomController({
      root,
      observeTarget: null,
    });
    controller.activate();

    controller.applyEvent({
      type: "reveal",
      location: "92:11:1",
      ref: { surah: 92, ayah: 11, word: 1 },
      spanStart: "92:11:1",
      verseKey: "92:11",
    });
    controller.applyEvent({
      type: "reveal",
      location: "92:12:1",
      ref: { surah: 92, ayah: 12, word: 1 },
      spanStart: "92:11:1",
      verseKey: "92:12",
      hinted: true,
    });

    expect(w11_1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w11_2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w12_1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w12_1.classes.contains(MEMORIZATION_HINTED_CLASS)).toBe(true);
    controller.dispose();
  });

  it("uses targeted location queries for small same-ayah reveals instead of full-document scans", () => {
    const w1 = createFakeElement("2:2:1");
    const w2 = createFakeElement("2:2:2");
    const unrelated = createFakeElement("2:5:1");
    const elements = [w1, w2, unrelated];
    const queryCalls: string[] = [];
    const attrs = new Map<string, string>();
    const root: MemorizationDomRoot = {
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: (name) => attrs.delete(name),
      getAttribute: (name) => attrs.get(name) ?? null,
      querySelectorAll: (selector) => {
        queryCalls.push(selector);
        return queryElements(elements, selector);
      },
    };
    const controller = createMemorizationDomController({
      root,
      observeTarget: null,
    });
    controller.activate();
    queryCalls.length = 0;

    controller.applyEvent({
      type: "reveal",
      location: "2:2:1",
      ref: { surah: 2, ayah: 2, word: 1 },
      spanStart: "2:2:1",
      verseKey: "2:2",
    });
    expect(queryCalls).toEqual(['.fq-qword[data-fq-word="2:2:1"]']);

    queryCalls.length = 0;
    controller.applyEvent({
      type: "reveal",
      location: "2:2:2",
      ref: { surah: 2, ayah: 2, word: 2 },
      spanStart: "2:2:1",
      verseKey: "2:2",
    });
    expect(queryCalls).toEqual([
      '.fq-qword[data-fq-word="2:2:1"],.fq-qword[data-fq-word="2:2:2"]',
    ]);
    expect(w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w1.classes.contains(MEMORIZATION_CURRENT_CLASS)).toBe(false);
    expect(w2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(true);
    expect(w2.classes.contains(MEMORIZATION_CURRENT_CLASS)).toBe(true);
    expect(unrelated.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    controller.dispose();
  });

  it("preserves a remaining Tajweed underline when a major mistake on the same word resolves by id", () => {
    const w1 = createFakeElement("3:37:1");
    const controller = createMemorizationDomController({
      root: createFakeRoot([w1]),
      observeTarget: null,
    });
    controller.activate();

    controller.applyEvent({
      type: "error",
      mistake: {
        id: "err-major",
        errorClass: "short_vowel",
        location: "3:37:1",
        ref: { surah: 3, ayah: 37, word: 1 },
        confidence: 0.9,
        severity: "major",
      },
    });
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "err-tajweed",
        errorClass: "madd_short",
        location: "3:37:1",
        ref: { surah: 3, ayah: 37, word: 1 },
        confidence: 0.85,
        severity: "tajweed",
      },
    });
    // Major keeps visual precedence over Tajweed while both are active.
    expect(w1.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    expect(w1.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(false);

    // Resolving only the major mistake leaves the Tajweed underline active.
    controller.applyEvent({
      type: "resolve",
      id: "err-major",
      location: "3:37:1",
      reason: "self-corrected",
    });
    expect(w1.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w1.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(true);

    // Resolving the Tajweed mistake clears the word completely.
    controller.applyEvent({
      type: "resolve",
      id: "err-tajweed",
      location: "3:37:1",
      reason: "self-corrected",
    });
    expect(w1.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(false);
    controller.dispose();
  });

  it("does not clear a newer major or active Tajweed underline when a superseded major ID resolves", () => {
    const w1 = createFakeElement("3:37:1");
    const controller = createMemorizationDomController({
      root: createFakeRoot([w1]),
      observeTarget: null,
    });
    controller.activate();

    controller.applyEvent({
      type: "error",
      mistake: {
        id: "err-major-new",
        errorClass: "wrong_word",
        location: "3:37:1",
        ref: { surah: 3, ayah: 37, word: 1 },
        confidence: 0.95,
        severity: "major",
      },
    });
    controller.applyEvent({
      type: "error",
      mistake: {
        id: "err-tajweed-active",
        errorClass: "madd_short",
        location: "3:37:1",
        ref: { surah: 3, ayah: 37, word: 1 },
        confidence: 0.9,
        severity: "tajweed",
      },
    });

    controller.applyEvent({
      type: "resolve",
      id: "err-major-old",
      location: "3:37:1",
      reason: "self-corrected",
      severity: "major",
    });
    expect(w1.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);
    // Resolving the newer major mistake reveals the still-active Tajweed underline.
    controller.applyEvent({
      type: "resolve",
      id: "err-major-new",
      location: "3:37:1",
      reason: "self-corrected",
      severity: "major",
    });
    expect(w1.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w1.classes.contains(MEMORIZATION_TAJWEED_ERROR_CLASS)).toBe(true);
    expect(controller.getState().tajweedErrorLocations).toEqual(["3:37:1"]);
    controller.dispose();
  });
});
