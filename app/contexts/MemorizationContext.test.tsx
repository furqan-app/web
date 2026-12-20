import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  MEMORIZATION_ENGINE_STORAGE_KEY,
  MEMORIZATION_ERROR_CLASS,
  MEMORIZATION_HINTED_CLASS,
  MEMORIZATION_REVEALED_CLASS,
} from "@/app/constants/recitation";
import type {
  UseRecitationTrackerOptions,
  UseRecitationTrackerResult,
} from "@/app/hooks/use-recitation-tracker";
import type { GateEvent } from "@/app/lib/recitation-tracker";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const {
  mockTrackerStart,
  mockTrackerPrewarm,
  mockTrackerStop,
  mockTrackerCancelDownload,
  mockTrackerClearCache,
  mockTrackerRevealHint,
  mockPrimeCue,
  mockPlayCue,
  mockIsTilawaModelCached,
  mockIsTilawaOrtRuntimeCached,
  mockSetSharing,
  mockDeleteSharedRecordings,
  mockDismissSessionSummary,
} = vi.hoisted(() => ({
  mockTrackerStart: vi.fn().mockResolvedValue(undefined),
  mockTrackerPrewarm: vi.fn().mockResolvedValue(undefined),
  mockTrackerStop: vi.fn().mockResolvedValue(undefined),
  mockTrackerCancelDownload: vi.fn(),
  mockTrackerClearCache: vi.fn().mockResolvedValue(undefined),
  mockTrackerRevealHint: vi.fn(),
  mockPrimeCue: vi.fn(),
  mockPlayCue: vi.fn(),
  mockIsTilawaModelCached: vi.fn().mockResolvedValue(true),
  mockIsTilawaOrtRuntimeCached: vi.fn().mockResolvedValue(true),
  mockSetSharing: vi.fn().mockResolvedValue(undefined),
  mockDeleteSharedRecordings: vi.fn().mockResolvedValue(undefined),
  mockDismissSessionSummary: vi.fn(),
}));
let mockTrackerStatus: UseRecitationTrackerResult["status"] = "idle";
let mockIsModelCached = false;
let mockTrackedPage: number | null = null;
let mockPrefetchPage: number | null = null;
let mockBlockedError: UseRecitationTrackerResult["blockedError"] = null;
let mockTrackerError: UseRecitationTrackerResult["error"] = null;
let mockIsOnReaderRoute = true;
const mockListeners = new Set<(ev: GateEvent) => void>();

vi.mock("@/app/lib/recitation-tracker", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/app/lib/recitation-tracker")>();
  return {
    ...actual,
    primeMemorizationCueAudio: mockPrimeCue,
    playMemorizationCue: mockPlayCue,
    isTilawaModelCached: mockIsTilawaModelCached,
    isTilawaOrtRuntimeCached: mockIsTilawaOrtRuntimeCached,
  };
});

vi.mock("@/app/hooks/use-is-reader-route", () => ({
  useIsReaderRoute: () => mockIsOnReaderRoute,
}));

let capturedTrackerOptions: UseRecitationTrackerOptions | undefined;

vi.mock("@/app/hooks/use-recitation-tracker", () => ({
  useRecitationTracker: (
    opts?: UseRecitationTrackerOptions,
  ): UseRecitationTrackerResult => {
    capturedTrackerOptions = opts;
    return {
      status: mockTrackerStatus,
      trackerState: null,
      downloadProgress: null,
      trackedPage: mockTrackedPage,
      prefetchPage: mockPrefetchPage,
      blockedError: mockBlockedError,
      error: mockTrackerError,
      modelInfo: null,
      isModelCached: mockIsModelCached,
      activeTier: "auto",
      start: mockTrackerStart,
      prewarm: mockTrackerPrewarm,
      stop: mockTrackerStop,
      cancelDownload: mockTrackerCancelDownload,
      revealHint: mockTrackerRevealHint,
      clearCache: mockTrackerClearCache,
      mistakeCounts: { major: 0, tajweed: 0 },
      latestMistake: null,
      sessionSummary: null,
      dismissSessionSummary: mockDismissSessionSummary,
      fallbackAvailable: false,
      sharingAvailable: false,
      sharingAvailability: "unknown",
      sharingOn: false,
      setSharing: mockSetSharing,
      deleteSharedRecordings: mockDeleteSharedRecordings,
      subscribe: (listener) => {
        mockListeners.add(listener);
        return () => {
          mockListeners.delete(listener);
        };
      },
    };
  },
}));

import {
  findNextUnrevealedWordRef,
  getActiveMushafPageWordBounds,
  getActivePanelWordBounds,
  hasDomWordRef,
  MEMORIZATION_MODEL_TIER_STORAGE_KEY,
  MEMORIZATION_SCOPE_STORAGE_KEY,
  MEMORIZATION_STRICTNESS_STORAGE_KEY,
  MemorizationProvider,
  useMemorization,
  type MemorizationContextValue,
} from "./MemorizationContext";
import { MemorizationFollow } from "@/app/components/reader/MemorizationFollow";

function makeWordNode(
  location: string,
  classes: string[] = [],
  hasRects = true,
) {
  const set = new Set(classes);
  return {
    getAttribute: (name: string) => (name === "data-fq-word" ? location : null),
    classList: { contains: (token: string) => set.has(token) },
    getClientRects: () => ({ length: hasRects ? 1 : 0 }),
  };
}

describe("findNextUnrevealedWordRef", () => {
  it("picks the first unrevealed word on the active panel strictly after revealedUpTo, skipping revealed/hinted/errored words", () => {
    const prevPanelWords = [makeWordNode("1:1:1", [])];
    const activePanelWords = [
      makeWordNode("2:1:1", [MEMORIZATION_REVEALED_CLASS]),
      makeWordNode("2:2:1", [MEMORIZATION_HINTED_CLASS]),
      makeWordNode("2:2:2", [MEMORIZATION_ERROR_CLASS]),
      makeWordNode("2:2:3", []),
      makeWordNode("2:2:4", [], false),
    ];

    const panels = [
      { querySelectorAll: () => prevPanelWords },
      { querySelectorAll: () => activePanelWords },
    ];
    const fakeRoot = {
      querySelectorAll: (selector: string) =>
        selector === ".fq-reader-panel" ? panels : [],
    };

    expect(findNextUnrevealedWordRef(fakeRoot, null)).toEqual({
      surah: 2,
      ayah: 2,
      word: 3,
    });

    // When revealedUpTo is before 2:2:3, returns 2:2:3; when everything is revealed, returns null.
    expect(
      findNextUnrevealedWordRef(fakeRoot, { surah: 2, ayah: 2, word: 2 }),
    ).toEqual({
      surah: 2,
      ayah: 2,
      word: 3,
    });

    const allRevealedRoot = {
      querySelectorAll: () => [
        makeWordNode("2:2:1", [MEMORIZATION_REVEALED_CLASS]),
      ],
    };
    expect(findNextUnrevealedWordRef(allRevealedRoot, null)).toBeNull();
  });
});

describe("hasDomWordRef", () => {
  it("inspects the active reader panel when multiple panels exist and falls back to root when single", () => {
    const inactivePanelWord = makeWordNode("1:1:1", []);
    const activePanelWord = makeWordNode("2:2:1", []);
    const inactivePanel = {
      querySelector: (sel: string) =>
        sel === '.fq-qword[data-fq-word="1:1:1"]' ? inactivePanelWord : null,
      querySelectorAll: () => [],
    };
    const activePanel = {
      querySelector: (sel: string) =>
        sel === '.fq-qword[data-fq-word="2:2:1"]' ? activePanelWord : null,
      querySelectorAll: () => [],
    };
    const multiPanelRoot = {
      querySelectorAll: (selector: string) =>
        selector === ".fq-reader-panel" ? [inactivePanel, activePanel] : [],
    };

    expect(hasDomWordRef({ surah: 2, ayah: 2, word: 1 }, multiPanelRoot)).toBe(
      true,
    );
    expect(hasDomWordRef({ surah: 1, ayah: 1, word: 1 }, multiPanelRoot)).toBe(
      false,
    );

    const flatRoot = {
      querySelectorAll: (selector: string) =>
        selector === '.fq-qword[data-fq-word="2:2:1"]' ? [activePanelWord] : [],
    };
    expect(hasDomWordRef({ surah: 2, ayah: 2, word: 1 }, flatRoot)).toBe(true);
    expect(hasDomWordRef({ surah: 2, ayah: 2, word: 9 }, flatRoot)).toBe(false);
    expect(hasDomWordRef({ surah: 2, ayah: 2, word: 1 }, null)).toBe(false);
  });
});

describe("getActivePanelWordBounds", () => {
  it("skips hidden .fq-safha-partner in single view, spans both visible spreads in double view, and falls back on flat roots", () => {
    const rightWords = [makeWordNode("2:1:1"), makeWordNode("2:5:12")];
    const leftPartnerWords = [makeWordNode("2:6:1"), makeWordNode("2:10:8")];

    const rightSpread = {
      classList: { contains: () => false },
      getClientRects: () => ({ length: 1 }),
      querySelectorAll: () => rightWords,
    };
    const hiddenLeftPartner = {
      classList: {
        contains: (token: string) => token === "fq-safha-partner",
      },
      getClientRects: () => ({ length: 0 }),
      querySelectorAll: () => leftPartnerWords,
    };
    const singleViewPanel = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div" ? [rightSpread, hiddenLeftPartner] : [],
    };
    const multiPanelRoot = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-reader-panel" ? [{ querySelectorAll: () => [] }, singleViewPanel] : [],
    };
    expect(getActivePanelWordBounds(multiPanelRoot)).toEqual({
      first: { surah: 2, ayah: 1, word: 1 },
      last: { surah: 2, ayah: 5, word: 12 },
    });

    // Double view: both spread pages have layout rects -> bounds span across both pages.
    const visibleLeftPartner = {
      classList: {
        contains: (token: string) => token === "fq-safha-partner",
      },
      getClientRects: () => ({ length: 1 }),
      querySelectorAll: () => leftPartnerWords,
    };
    const doubleViewRoot = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div" ? [rightSpread, visibleLeftPartner] : [],
    };
    expect(getActivePanelWordBounds(doubleViewRoot)).toEqual({
      first: { surah: 2, ayah: 1, word: 1 },
      last: { surah: 2, ayah: 10, word: 8 },
    });
    expect(getActiveMushafPageWordBounds(doubleViewRoot)).toEqual({
      first: { surah: 2, ayah: 1, word: 1 },
      last: { surah: 2, ayah: 5, word: 12 },
    });

    // Flat fallback without .fq-spread > div wrapper.
    const flatRoot = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-qword[data-fq-word]"
          ? [makeWordNode("3:1:1"), makeWordNode("3:3:4")]
          : [],
    };
    expect(getActivePanelWordBounds(flatRoot)).toEqual({
      first: { surah: 3, ayah: 1, word: 1 },
      last: { surah: 3, ayah: 3, word: 4 },
    });
    expect(getActivePanelWordBounds(null)).toBeNull();
  });

  it("selects the visible physical page containing the matched reference in double spreads, handles forward rollover, and rejects hidden or prior pages", () => {
    const makeWordNode = (loc: string) => ({
      getAttribute: (name: string) => (name === "data-fq-word" ? loc : null),
      classList: { contains: () => false },
    });
    const makePageContainer = (
      firstLoc: string,
      lastLoc: string,
      { partner = false, visible = true }: { partner?: boolean; visible?: boolean } = {},
    ) => ({
      classList: {
        contains: (token: string) => partner && token === "fq-safha-partner",
      },
      getClientRects: () => ({ length: visible ? 1 : 0 }),
      querySelectorAll: (sel: string) =>
        sel === ".fq-qword[data-fq-word]"
          ? [makeWordNode(firstLoc), makeWordNode(lastLoc)]
          : [],
    });
    const makePanel = (containers: ReturnType<typeof makePageContainer>[]) => ({
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div" ? containers : [],
    });

    // ReaderPager order: [next (55-56), current (53-54), prev (51-52)]
    const nextPanel = makePanel([
      makePageContainer("3:38:1", "3:45:20", { partner: false, visible: true }),
      makePageContainer("3:46:1", "3:52:14", { partner: true, visible: true }),
    ]);
    const currentPanel = makePanel([
      makePageContainer("3:23:1", "3:29:22", { partner: false, visible: true }),
      makePageContainer("3:30:1", "3:37:34", { partner: true, visible: true }),
    ]);
    const prevPanel = makePanel([
      makePageContainer("3:10:1", "3:15:10", { partner: false, visible: true }),
      makePageContainer("3:16:1", "3:22:12", { partner: true, visible: true }),
    ]);
    const pagerRoot = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-reader-panel" ? [nextPanel, currentPanel, prevPanel] : [],
    };

    // Reading on visible partner page 54 (anchor stays on 53): picks page 54, not 53.
    expect(
      getActiveMushafPageWordBounds(pagerRoot, { surah: 3, ayah: 37, word: 7 }),
    ).toEqual({
      first: { surah: 3, ayah: 30, word: 1 },
      last: { surah: 3, ayah: 37, word: 34 },
    });
    // End of page 54 retains page 54 bounds when queried with last matched ref 3:37:34.
    expect(
      getActiveMushafPageWordBounds(pagerRoot, { surah: 3, ayah: 37, word: 34 }),
    ).toEqual({
      first: { surah: 3, ayah: 30, word: 1 },
      last: { surah: 3, ayah: 37, word: 34 },
    });
    // Reading on right page 53 picks page 53 only.
    expect(
      getActiveMushafPageWordBounds(pagerRoot, { surah: 3, ayah: 25, word: 2 }),
    ).toEqual({
      first: { surah: 3, ayah: 23, word: 1 },
      last: { surah: 3, ayah: 29, word: 22 },
    });
    // Forward rollover onto page 55 resolves page 55 from pre-mounted next panel before anchor commits.
    expect(
      getActiveMushafPageWordBounds(pagerRoot, { surah: 3, ayah: 38, word: 1 }),
    ).toEqual({
      first: { surah: 3, ayah: 38, word: 1 },
      last: { surah: 3, ayah: 45, word: 20 },
    });
    // Previously left page in prevPanel (51-52) is never resolved.
    expect(
      getActiveMushafPageWordBounds(pagerRoot, { surah: 3, ayah: 20, word: 1 }),
    ).toBeNull();
    // Unrelated far-away reference returns null without unbounded lookup.
    expect(
      getActiveMushafPageWordBounds(pagerRoot, { surah: 4, ayah: 1, word: 1 }),
    ).toBeNull();

    // Single-page view: hidden partner page (0 client rects) must not match.
    const singleViewRoot = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div"
          ? [
              makePageContainer("3:23:1", "3:29:22", {
                partner: false,
                visible: true,
              }),
              makePageContainer("3:30:1", "3:37:34", {
                partner: true,
                visible: false,
              }),
            ]
          : [],
    };
    expect(
      getActiveMushafPageWordBounds(singleViewRoot, {
        surah: 3,
        ayah: 37,
        word: 1,
      }),
    ).toBeNull();
  });
});

describe("MemorizationProvider & MemorizationFollow", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    mockTrackerStatus = "idle";
    mockIsModelCached = false;
    mockTrackedPage = null;
    mockPrefetchPage = null;
    mockBlockedError = null;
    mockTrackerError = null;
    mockIsOnReaderRoute = true;
    mockIsTilawaModelCached.mockReset().mockResolvedValue(true);
    mockIsTilawaOrtRuntimeCached.mockReset().mockResolvedValue(true);
    mockSetSharing.mockReset().mockResolvedValue(undefined);
    mockDeleteSharedRecordings.mockReset().mockResolvedValue(undefined);
    mockDismissSessionSummary.mockReset();
    mockTrackerPrewarm.mockReset().mockResolvedValue(undefined);
    mockListeners.clear();
    vi.clearAllMocks();
  });

  function mountWithContext(
    renderChild?: (props?: { anchor: number; isDouble: boolean }) => React.ReactNode,
  ) {
    let ctx!: MemorizationContextValue;
    function Harness({
      childProps,
    }: {
      childProps?: { anchor: number; isDouble: boolean };
    }) {
      ctx = useMemorization();
      return <>{renderChild?.(childProps)}</>;
    }
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <MemorizationProvider>
          <Harness />
        </MemorizationProvider>,
      );
    });
    return {
      get ctx() {
        return ctx;
      },
      rerender(childProps?: { anchor: number; isDouble: boolean }) {
        act(() => {
          renderer.update(
            <MemorizationProvider>
              <Harness childProps={childProps} />
            </MemorizationProvider>,
          );
        });
      },
      unmount() {
        act(() => {
          renderer.unmount();
        });
      },
    };
  }

  it("opens consent modal when uncached, starts directly when cached, and stops on leaving reader route", () => {
    const mounted = mountWithContext();

    act(() => {
      mounted.ctx.requestStart();
    });
    expect(mounted.ctx.consentOpen).toBe(true);
    expect(mockTrackerStart).not.toHaveBeenCalled();

    act(() => {
      mounted.ctx.confirmDownloadAndStart();
    });
    expect(mounted.ctx.consentOpen).toBe(false);
    expect(mockTrackerStart).toHaveBeenCalledTimes(1);

    mockIsModelCached = true;
    mounted.rerender();
    act(() => {
      mounted.ctx.requestStart();
    });
    expect(mounted.ctx.consentOpen).toBe(false);
    expect(mockTrackerStart).toHaveBeenCalledTimes(2);

    // Leaving reader route while listening auto-stops session.
    mockTrackerStatus = "listening";
    mounted.rerender();
    mockIsOnReaderRoute = false;
    mounted.rerender();
    expect(mockTrackerStop).toHaveBeenCalledTimes(1);

    mounted.unmount();
  });

  it("follows initial lock jump to another page, then follows only sequential maxVisiblePage + 1 rollover (ADR 0028)", () => {
    const onFollow = vi.fn();
    mockTrackerStatus = "listening";
    mockTrackedPage = 440;

    // Initial unanchored start from page 2 jumps cleanly to trackedPage 440.
    const mounted = mountWithContext((props) => (
      <MemorizationFollow
        anchor={props?.anchor ?? 2}
        isDouble={props?.isDouble ?? false}
        onFollow={onFollow}
      />
    ));
    expect(onFollow).toHaveBeenCalledTimes(1);
    expect(onFollow).toHaveBeenLastCalledWith(440);

    // Anchored on page 440 -> non-sequential jumps to page 5 or 1 must NEVER fire onFollow.
    mounted.rerender({ anchor: 440, isDouble: false });
    mockTrackedPage = 5;
    mounted.rerender({ anchor: 440, isDouble: false });
    mockTrackedPage = 1;
    mounted.rerender({ anchor: 440, isDouble: false });
    expect(onFollow).toHaveBeenCalledTimes(1);

    // Sequential rollover from page 440 -> 441 follows cleanly.
    mockTrackedPage = 441;
    mounted.rerender({ anchor: 440, isDouble: false });
    expect(onFollow).toHaveBeenCalledTimes(2);
    expect(onFollow).toHaveBeenLastCalledWith(441);

    // Double view [1, 2] ignores non-sequential jumps and follows 2 + 1 = 3.
    mockTrackedPage = 2;
    mounted.rerender({ anchor: 1, isDouble: true });
    mockTrackedPage = 5;
    mounted.rerender({ anchor: 1, isDouble: true });
    expect(onFollow).toHaveBeenCalledTimes(2);

    mockTrackedPage = 3;
    mounted.rerender({ anchor: 1, isDouble: true });
    expect(onFollow).toHaveBeenCalledTimes(3);
    expect(onFollow).toHaveBeenLastCalledWith(3);

    mounted.unmount();
  });

  it("retries MemorizationFollow when a previous sequential follow was dropped before anchor reached trackedPage", () => {
    const onFollow = vi.fn();
    mockTrackerStatus = "listening";
    mockTrackedPage = 2;

    const mounted = mountWithContext((props) => (
      <MemorizationFollow
        anchor={props?.anchor ?? 1}
        isDouble={props?.isDouble ?? true}
        onFollow={onFollow}
      />
    ));
    expect(onFollow).not.toHaveBeenCalled();

    // Move trackedPage sequentially to 3 while anchor is 1 (double view [1, 2]) -> follow(3) fires.
    mockTrackedPage = 3;
    mounted.rerender({ anchor: 1, isDouble: true });
    expect(onFollow).toHaveBeenCalledTimes(1);
    expect(onFollow).toHaveBeenLastCalledWith(3);

    // Anchor changes to 2 in single view (maxVisiblePage 2, trackedPage 3 === 2 + 1) -> follow(3) retries!
    mounted.rerender({ anchor: 2, isDouble: false });
    expect(onFollow).toHaveBeenCalledTimes(2);
    expect(onFollow).toHaveBeenLastCalledWith(3);

    mounted.unmount();
  });

  it("primes and plays start/stop cues only on listening transitions", () => {
    const mounted = mountWithContext();

    act(() => {
      mounted.ctx.confirmDownloadAndStart();
    });
    expect(mockPrimeCue).toHaveBeenCalledTimes(1);

    // Downloading -> idle (cancelled download) must NOT play stop cue.
    mockTrackerStatus = "downloading";
    mounted.rerender();
    expect(mockPlayCue).not.toHaveBeenCalled();

    mockTrackerStatus = "idle";
    mounted.rerender();
    expect(mockPlayCue).not.toHaveBeenCalled();

    // Entering listening plays "start", exiting listening -> idle plays "stop".
    mockTrackerStatus = "listening";
    mounted.rerender();
    expect(mockPlayCue).toHaveBeenCalledWith("start");

    mockTrackerStatus = "idle";
    mounted.rerender();
    expect(mockPlayCue).toHaveBeenCalledWith("stop");
    expect(mockPlayCue).toHaveBeenCalledTimes(2);

    // hideWords defaults to true, toggles live when listening, and resets to true on idle.
    mockTrackerStatus = "listening";
    mounted.rerender();
    expect(mounted.ctx.hideWords).toBe(true);

    act(() => {
      mounted.ctx.toggleHideWords();
    });
    expect(mounted.ctx.hideWords).toBe(false);

    mockTrackerStatus = "idle";
    mounted.rerender();
    expect(mounted.ctx.hideWords).toBe(true);

    mounted.unmount();
  });

  it("defaults strictness to easy, cycles and sets live levels, and persists to localStorage", () => {
    const backingStore = new Map<string, string>([
      [MEMORIZATION_STRICTNESS_STORAGE_KEY, "medium"],
    ]);
    const localStorageMock = {
      getItem: (key: string) => backingStore.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backingStore.set(key, value);
      },
    };
    vi.stubGlobal("window", { localStorage: localStorageMock });

    try {
      const mounted = mountWithContext();
      // Hydrated saved "medium" strictness from localStorage.
      expect(mounted.ctx.strictness).toBe("medium");

      act(() => {
        mounted.ctx.cycleStrictness();
      });
      expect(mounted.ctx.strictness).toBe("strict");
      expect(backingStore.get(MEMORIZATION_STRICTNESS_STORAGE_KEY)).toBe(
        "strict",
      );

      act(() => {
        mounted.ctx.cycleStrictness();
      });
      expect(mounted.ctx.strictness).toBe("easy");
      expect(backingStore.get(MEMORIZATION_STRICTNESS_STORAGE_KEY)).toBe(
        "easy",
      );

      act(() => {
        mounted.ctx.setStrictness("strict");
      });
      expect(mounted.ctx.strictness).toBe("strict");
      expect(backingStore.get(MEMORIZATION_STRICTNESS_STORAGE_KEY)).toBe(
        "strict",
      );
      mounted.unmount();

      // Fresh mount without stored value defaults to "easy".
      backingStore.clear();
      const fresh = mountWithContext();
      expect(fresh.ctx.strictness).toBe("easy");
      fresh.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("supports scope (page passage vs free with multi-surah fallback), modelTier persistence, and MemorizationFollow onPrefetch", () => {
    const backingStore = new Map<string, string>();
    const localStorageMock = {
      getItem: (key: string) => backingStore.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backingStore.set(key, value);
      },
    };
    const words: Array<{ attr: string }> = [
      { attr: "2:10:1" },
      { attr: "2:12:4" },
    ];
    const docMock = {
      documentElement: {
        setAttribute: vi.fn(),
        removeAttribute: vi.fn(),
        getAttribute: vi.fn().mockReturnValue(null),
        querySelectorAll: () => [],
      },
      querySelectorAll: (selector: string) => {
        if (selector === ".fq-qword[data-fq-word]") {
          return words.map((w) => ({
            getAttribute: (name: string) =>
              name === "data-fq-word" ? w.attr : null,
            classList: {
              contains: () => false,
              add: vi.fn(),
              remove: vi.fn(),
            },
          }));
        }
        return [];
      },
    };
    vi.stubGlobal("window", { localStorage: localStorageMock });
    vi.stubGlobal("document", docMock);

    vi.useFakeTimers();
    try {
      mockIsModelCached = true;
      const onFollow = vi.fn();
      const onPrefetch = vi.fn();
      mockTrackerStatus = "listening";
      mockPrefetchPage = 440;

      const mounted = mountWithContext((props) => (
        <MemorizationFollow
          anchor={props?.anchor ?? 2}
          isDouble={props?.isDouble ?? false}
          onFollow={onFollow}
          onPrefetch={onPrefetch}
        />
      ));

      // Debounced 150ms before firing.
      expect(onPrefetch).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(onPrefetch).toHaveBeenCalledTimes(1);
      expect(onPrefetch).toHaveBeenCalledWith(440);

      // Re-rendering with the same prefetchPage dedupes; matching visible anchor suppresses prefetch.
      mounted.rerender({ anchor: 2, isDouble: false });
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(onPrefetch).toHaveBeenCalledTimes(1);

      mounted.rerender({ anchor: 440, isDouble: false });
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(onPrefetch).toHaveBeenCalledTimes(1);

      act(() => {
        mounted.ctx.setScope("page");
        mounted.ctx.setModelTier("full");
      });
      expect(backingStore.get(MEMORIZATION_SCOPE_STORAGE_KEY)).toBe("page");
      expect(backingStore.get(MEMORIZATION_MODEL_TIER_STORAGE_KEY)).toBe(
        "full",
      );
      expect(mounted.ctx.resolvedModelTier).toBe("full");

      // Single-surah page bounds -> passes mode: "passage" with passage + pageBounds.
      act(() => {
        mounted.ctx.requestStart();
      });
      expect(mockTrackerStart).toHaveBeenLastCalledWith({
        tier: "full",
        mode: "passage",
        passage: { surah: 2, fromAyah: 10, toAyah: 12 },
        pageBounds: {
          first: { surah: 2, ayah: 10, word: 1 },
          last: { surah: 2, ayah: 12, word: 4 },
        },
      });

      // Multi-surah page bounds -> stays in mode: "passage" scoped by pageBounds.
      words[1].attr = "3:1:2";
      act(() => {
        mounted.ctx.requestStart();
      });
      expect(mockTrackerStart).toHaveBeenLastCalledWith({
        tier: "full",
        mode: "passage",
        pageBounds: {
          first: { surah: 2, ayah: 10, word: 1 },
          last: { surah: 3, ayah: 1, word: 2 },
        },
      });

      mounted.unmount();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("never prewarms in the background; prewarms only on explicit intent when model + ORT are cached", async () => {
    vi.useFakeTimers();
    try {
      mockIsModelCached = true;
      mockTrackerStatus = "idle";
      mockIsOnReaderRoute = true;

      const mounted = mountWithContext();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(mockTrackerPrewarm).not.toHaveBeenCalled();

      // Without a SW controller, prewarmOnIntent fires synchronously on pointerdown.
      act(() => {
        mounted.ctx.prewarmOnIntent();
      });
      expect(mockTrackerPrewarm).toHaveBeenCalledTimes(1);

      // Under a SW controller: if local ORT cache check is still pending when a
      // fast tap starts the session, the stale async intent must not prewarm.
      mockTrackerPrewarm.mockClear();
      vi.stubGlobal("navigator", { serviceWorker: { controller: {} } });
      let resolveOrtCheck!: (cached: boolean) => void;
      mockIsTilawaOrtRuntimeCached.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveOrtCheck = resolve;
        }),
      );
      // Force fresh mount so isOrtRuntimeCachedRef starts unknown (null).
      mounted.unmount();
      const swMounted = mountWithContext();
      act(() => {
        swMounted.ctx.prewarmOnIntent();
      });
      mockTrackerStatus = "warming-up";
      swMounted.rerender();
      await act(async () => {
        resolveOrtCheck(true);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(mockTrackerPrewarm).not.toHaveBeenCalled();

      // Once ORT cache is confirmed locally while idle, pointerdown fires synchronously.
      mockTrackerStatus = "idle";
      mockIsTilawaOrtRuntimeCached.mockResolvedValue(true);
      swMounted.rerender();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      act(() => {
        swMounted.ctx.prewarmOnIntent();
      });
      expect(mockTrackerPrewarm).toHaveBeenCalledTimes(1);

      // ORT runtime missing from cache (SW-controlled page) → no prewarm.
      mockTrackerPrewarm.mockClear();
      mockIsTilawaOrtRuntimeCached.mockResolvedValue(false);
      swMounted.unmount();
      const missingOrtMounted = mountWithContext();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      act(() => {
        missingOrtMounted.ctx.prewarmOnIntent();
      });
      expect(mockTrackerPrewarm).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
      mockIsTilawaOrtRuntimeCached.mockResolvedValue(true);

      // Model not downloaded → intent never prewarms (tap opens consent instead).
      mockIsModelCached = false;
      missingOrtMounted.rerender();
      await act(async () => {
        missingOrtMounted.ctx.prewarmOnIntent();
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(mockTrackerPrewarm).not.toHaveBeenCalled();

      // "full" tier on Apple mobile → never prewarmed (WebKit memory guard).
      mockIsModelCached = true;
      vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone)" });
      act(() => {
        missingOrtMounted.ctx.setModelTier("full");
      });
      missingOrtMounted.rerender();
      await act(async () => {
        missingOrtMounted.ctx.prewarmOnIntent();
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(mockTrackerPrewarm).not.toHaveBeenCalled();

      missingOrtMounted.unmount();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("caches active-panel word bounds while listening and invalidates on panel DOM mutation", () => {
    let queryCount = 0;
    let words = [
      {
        getAttribute: () => "2:1:1",
        classList: { contains: () => false },
      },
      {
        getAttribute: () => "2:5:10",
        classList: { contains: () => false },
      },
    ];
    const observerCbRef: { current: (() => void) | null } = { current: null };
    const disconnect = vi.fn();
    const stripNode = {};

    vi.stubGlobal("document", {
      body: stripNode,
      querySelector: vi.fn(() => stripNode),
      querySelectorAll: vi.fn((selector: string) => {
        if (selector === ".fq-reader-panel") return [];
        if (selector === ".fq-spread > div") return [];
        if (selector === ".fq-qword[data-fq-word]") {
          queryCount++;
          return words;
        }
        return [];
      }),
    });
    vi.stubGlobal(
      "MutationObserver",
      class {
        constructor(cb: () => void) {
          observerCbRef.current = cb;
        }
        observe = vi.fn();
        disconnect = disconnect;
      },
    );

    try {
      mockTrackerStatus = "listening";
      const mounted = mountWithContext();

      expect(capturedTrackerOptions?.getActiveWordBounds?.()).toEqual({
        first: { surah: 2, ayah: 1, word: 1 },
        last: { surah: 2, ayah: 5, word: 10 },
      });
      expect(capturedTrackerOptions?.getActiveWordBounds?.()).toEqual({
        first: { surah: 2, ayah: 1, word: 1 },
        last: { surah: 2, ayah: 5, word: 10 },
      });
      // Second call hits the cache without re-querying the DOM.
      expect(queryCount).toBe(1);

      // Panel DOM mutates (page turn) -> cache invalidates and recomputes once.
      words = [
        {
          getAttribute: () => "2:6:1",
          classList: { contains: () => false },
        },
        {
          getAttribute: () => "2:16:8",
          classList: { contains: () => false },
        },
      ];
      observerCbRef.current?.();
      expect(capturedTrackerOptions?.getActiveWordBounds?.()).toEqual({
        first: { surah: 2, ayah: 6, word: 1 },
        last: { surah: 2, ayah: 16, word: 8 },
      });
      expect(queryCount).toBe(2);

      mounted.unmount();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });


  it("defaults the active engine to TajweedFormer only when NEXT_PUBLIC_QURANLAB_KEY is configured, and persists explicit engine preference", () => {
    const previousKey = process.env.NEXT_PUBLIC_QURANLAB_KEY;
    const backingStore = new Map<string, string>();
    const localStorageMock = {
      getItem: (key: string) => backingStore.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backingStore.set(key, value);
      },
    };
    vi.stubGlobal("window", { localStorage: localStorageMock });
    delete process.env.NEXT_PUBLIC_QURANLAB_KEY;
    try {
      const withoutKey = mountWithContext();
      expect(withoutKey.ctx.engine).toBe("tilawa");
      expect(withoutKey.ctx.activeEngine).toBe("tilawa");
      expect(capturedTrackerOptions?.engineId).toBe("tilawa");
      act(() => {
        withoutKey.ctx.setEngine("tajweedformer");
      });
      expect(withoutKey.ctx.engine).toBe("tajweedformer");
      expect(withoutKey.ctx.activeEngine).toBe("tilawa");
      expect(backingStore.get(MEMORIZATION_ENGINE_STORAGE_KEY)).toBe(
        "tajweedformer",
      );
      withoutKey.unmount();

      process.env.NEXT_PUBLIC_QURANLAB_KEY = "test-key";
      const savedPreference = mountWithContext();
      expect(savedPreference.ctx.activeEngine).toBe("tajweedformer");
      expect(capturedTrackerOptions?.engineId).toBe("tajweedformer");
      savedPreference.unmount();

      backingStore.clear();
      const configuredDefault = mountWithContext();
      expect(configuredDefault.ctx.engine).toBe("tajweedformer");
      expect(configuredDefault.ctx.activeEngine).toBe("tajweedformer");
      act(() => {
        configuredDefault.ctx.setEngine("tilawa");
      });
      expect(configuredDefault.ctx.activeEngine).toBe("tilawa");
      expect(capturedTrackerOptions?.engineId).toBe("tilawa");
      expect(backingStore.get(MEMORIZATION_ENGINE_STORAGE_KEY)).toBe("tilawa");
      configuredDefault.unmount();
    } finally {
      if (previousKey === undefined) delete process.env.NEXT_PUBLIC_QURANLAB_KEY;
      else process.env.NEXT_PUBLIC_QURANLAB_KEY = previousKey;
      vi.unstubAllGlobals();
    }
  });

  it("switches to the opt-in fallback engine, restarts an idle session on the fallback, and delegates sharing/summary actions", async () => {
    const previousKey = process.env.NEXT_PUBLIC_QURANLAB_KEY;
    const backingStore = new Map<string, string>();
    const localStorageMock = {
      getItem: (key: string) => backingStore.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backingStore.set(key, value);
      },
    };
    vi.stubGlobal("window", { localStorage: localStorageMock });
    process.env.NEXT_PUBLIC_QURANLAB_KEY = "test-key";
    mockIsModelCached = true;
    try {
      const mounted = mountWithContext();
      expect(mounted.ctx.activeEngine).toBe("tajweedformer");
      mockTrackerStart.mockClear();
      mockTrackerStop.mockClear();

      act(() => {
        mounted.ctx.switchToFallbackEngine();
      });
      expect(mounted.ctx.engine).toBe("tilawa");
      expect(mounted.ctx.activeEngine).toBe("tilawa");
      expect(backingStore.get(MEMORIZATION_ENGINE_STORAGE_KEY)).toBe("tilawa");
      expect(mockTrackerStop).toHaveBeenCalledTimes(1);

      await act(async () => {
        await Promise.resolve();
      });
      expect(capturedTrackerOptions?.engineId).toBe("tilawa");
      expect(mockTrackerStart).toHaveBeenCalledTimes(1);

      await act(async () => {
        await mounted.ctx.setSharing(true);
        await mounted.ctx.deleteSharedRecordings();
        mounted.ctx.dismissSessionSummary();
      });
      expect(mockSetSharing).toHaveBeenCalledWith(true);
      expect(mockDeleteSharedRecordings).toHaveBeenCalledTimes(1);
      expect(mockDismissSessionSummary).toHaveBeenCalledTimes(1);

      mounted.unmount();
    } finally {
      if (previousKey === undefined) delete process.env.NEXT_PUBLIC_QURANLAB_KEY;
      else process.env.NEXT_PUBLIC_QURANLAB_KEY = previousKey;
      vi.unstubAllGlobals();
    }
  });
});
