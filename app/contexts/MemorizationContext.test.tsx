import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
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
      getClientRects: () => ({ length: 1 }),
      querySelectorAll: () => rightWords,
    };
    const hiddenLeftPartner = {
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

      // Single-surah page bounds -> passes mode: "passage".
      act(() => {
        mounted.ctx.requestStart();
      });
      expect(mockTrackerStart).toHaveBeenLastCalledWith({
        tier: "full",
        mode: "passage",
        passage: { surah: 2, fromAyah: 10, toAyah: 12 },
      });

      // Multi-surah page bounds -> safely falls back to mode: "free".
      words[1].attr = "3:1:2";
      act(() => {
        mounted.ctx.requestStart();
      });
      expect(mockTrackerStart).toHaveBeenLastCalledWith({
        tier: "full",
        mode: "free",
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
});
