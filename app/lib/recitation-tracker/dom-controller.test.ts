import { describe, expect, it, vi } from "vitest";
import {
  MEMORIZATION_ERROR_CLASS,
  MEMORIZATION_HINTED_CLASS,
  MEMORIZATION_MODE_ACTIVE,
  MEMORIZATION_MODE_ATTR,
  MEMORIZATION_REVEALED_CLASS,
} from "@/app/constants/recitation";
import {
  createMemorizationDomController,
  mergeRevealedRange,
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
    expect(p1w2.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(ayahEnd.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);

    controller.deactivate();
    expect(root.attrs.has(MEMORIZATION_MODE_ATTR)).toBe(false);
    expect(observerHarness.disconnect).toHaveBeenCalledTimes(1);
    expect(p1w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(p2w1.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);
    expect(controller.getState()).toEqual({
      active: false,
      revealedRanges: [],
      hintedLocations: [],
      activeErrorLocation: null,
    });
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

    // New error on w6 must clear prior error class from w5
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
    expect(w5.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Non-matching resolve leaves active error intact
    controller.applyEvent({
      type: "resolve",
      id: "m-1",
      location: "2:2:5",
      reason: "uncertain",
    });
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(true);

    // Matching resolve clears error and leaves unrevealed word hidden
    controller.applyEvent({
      type: "resolve",
      id: "m-2",
      location: "2:2:6",
      reason: "uncertain",
    });
    expect(w6.classes.contains(MEMORIZATION_ERROR_CLASS)).toBe(false);
    expect(w6.classes.contains(MEMORIZATION_REVEALED_CLASS)).toBe(false);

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
});
