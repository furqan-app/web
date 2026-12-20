import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  QURANLAB_SHARING_ASK_SETTLE_MS,
  useRecitationTracker,
  type UseRecitationTrackerResult,
} from "./use-recitation-tracker";
import type {
  GateEvent,
  RecitationTrackerEngine,
  TrackerEngineCallbacks,
  TrackerSessionHandle,
  TrackerSessionOptions,
} from "@/app/lib/recitation-tracker";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

const mockStopPlayback = vi.fn();
let mockRecitationStatus: "idle" | "loading" | "playing" | "paused" = "idle";
const mockUseVersePagesCalls: boolean[] = [];
let mockVersePagesData: Record<string, number> | undefined = {
  "1:1": 1,
  "2:1": 2,
  "2:2": 2,
  "2:10": 3,
};

const {
  mockIsModelCached,
  mockClearModelCache,
  mockIsOrtCached,
  mockCreateTajweedFormerEngine,
  mockResetTajweedFormerCache,
} = vi.hoisted(() => ({
  mockIsModelCached: vi.fn().mockResolvedValue(false),
  mockClearModelCache: vi.fn().mockResolvedValue(undefined),
  mockIsOrtCached: vi.fn().mockResolvedValue(false),
  mockCreateTajweedFormerEngine: vi.fn(),
  mockResetTajweedFormerCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@contexts/RecitationContext", () => ({
  useRecitation: () => ({
    status: mockRecitationStatus,
    stop: mockStopPlayback,
  }),
}));

vi.mock("@hooks/use-verse-pages", () => ({
  useVersePages: (enabled = true) => {
    mockUseVersePagesCalls.push(enabled);
    return { data: enabled ? mockVersePagesData : undefined };
  },
}));

vi.mock("@/app/lib/recitation-tracker", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/app/lib/recitation-tracker")>();
  return {
    ...actual,
    isTilawaModelCached: mockIsModelCached,
    isTilawaOrtRuntimeCached: mockIsOrtCached,
    clearTilawaModelCache: mockClearModelCache,
    createTajweedFormerTrackerEngine: mockCreateTajweedFormerEngine,
    resetTajweedFormerModelCache: mockResetTajweedFormerCache,
  };
});

describe("useRecitationTracker", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    mockStopPlayback.mockReset();
    mockRecitationStatus = "idle";
    mockUseVersePagesCalls.length = 0;
    mockVersePagesData = { "1:1": 1, "2:1": 2, "2:2": 2, "2:10": 3 };
    mockIsModelCached.mockReset().mockResolvedValue(false);
    mockClearModelCache.mockReset().mockResolvedValue(undefined);
    mockIsOrtCached.mockReset().mockResolvedValue(false);
    mockCreateTajweedFormerEngine.mockReset();
    mockResetTajweedFormerCache.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("window", {
      localStorage: createMemoryStorage(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function mountHook(
    engine: RecitationTrackerEngine | undefined,
    hookOptions: Omit<
      Parameters<typeof useRecitationTracker>[0],
      "engine"
    > = {},
  ) {
    let latest!: UseRecitationTrackerResult;
    let renderCount = 0;
    let renderer!: ReactTestRenderer;

    function Harness() {
      renderCount += 1;
      latest = useRecitationTracker({ engine, ...hookOptions });
      return null;
    }

    act(() => {
      renderer = create(React.createElement(Harness));
    });

    return {
      get latest() {
        return latest;
      },
      get renderCount() {
        return renderCount;
      },
      rerender() {
        act(() => {
          renderer.update(React.createElement(Harness));
        });
      },
      unmount() {
        act(() => {
          renderer.unmount();
        });
      },
    };
  }

  it("defers useVersePages while idle (ADR 0049), stops QDC playback on start, guards double-start, and drains final events on stop", async () => {
    mockRecitationStatus = "playing";
    let capturedCallbacks!: TrackerEngineCallbacks;

    const stopHandle = vi.fn(async () => {
      // Simulate final session events drained during mic.stop().
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 2 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });

    let resolveStart!: (handle: TrackerSessionHandle) => void;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(
        (_opts, cbs) =>
          new Promise<TrackerSessionHandle>((resolve) => {
            capturedCallbacks = cbs;
            cbs.onStatus?.("warming-up");
            resolveStart = resolve;
          }),
      ),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);
    expect(mockUseVersePagesCalls.every((enabled) => enabled === false)).toBe(
      true,
    );

    const drainedEvents: GateEvent[] = [];
    mounted.latest.subscribe((ev) => drainedEvents.push(ev));

    // Concurrent double-start must only invoke engine.start once.
    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = mounted.latest.start();
      p2 = mounted.latest.start();
    });

    expect(engine.start).toHaveBeenCalledTimes(1);
    expect(mockStopPlayback).toHaveBeenCalledTimes(1);
    expect(mockUseVersePagesCalls.at(-1)).toBe(true);

    await act(async () => {
      resolveStart({ stop: stopHandle, dispose: vi.fn() });
      capturedCallbacks.onStatus?.("listening");
      await Promise.all([p1, p2]);
    });
    expect(mounted.latest.status).toBe("listening");

    await act(async () => {
      await mounted.latest.stop();
    });

    expect(stopHandle).toHaveBeenCalledTimes(1);
    expect(
      drainedEvents.some((e) => e.type === "reveal" && e.location === "2:2:2"),
    ).toBe(true);
    expect(drainedEvents.at(-1)).toEqual({ type: "reset" });
    expect(mounted.latest.status).toBe("idle");
    expect(mounted.latest.trackedPage).toBeNull();
    expect(mounted.latest.blockedError).toBeNull();

    mounted.unmount();
  });

  it("emits high-frequency word reveals to imperative subscribers without per-word React re-renders (ADR 0021)", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);
    const events: GateEvent[] = [];
    const unsubscribe = mounted.latest.subscribe((ev) => events.push(ev));

    await act(async () => {
      await mounted.latest.start();
    });

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 1 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });

    expect(mounted.latest.trackedPage).toBe(2);
    const rendersAfterPageLock = mounted.renderCount;

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 2 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 3 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });

    expect(mounted.renderCount).toBe(rendersAfterPageLock);
    expect(
      events.filter((e) => e.type === "reveal").map((e) => e.location),
    ).toEqual(["2:2:1", "2:2:2", "2:2:3"]);

    unsubscribe();
    mounted.unmount();
  });

  it("gates on confirmed error, surfaces blockedError, reopens via revealHint, and disposes handle on runtime onError", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const handleDispose = vi.fn();
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: handleDispose };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);
    const events: GateEvent[] = [];
    mounted.latest.subscribe((ev) => events.push(ev));

    await act(async () => {
      await mounted.latest.start();
    });

    act(() => {
      capturedCallbacks.onChecker({
        id: "err-skip",
        state: "confirmed",
        errorClass: "skipped_passage",
        location: { surah: 2, ayah: 2, word: 4 },
        expected: "رَيْبَ",
        confidence: 0.95,
      });
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 5 },
      });
    });

    expect(mounted.latest.blockedError?.location).toBe("2:2:4");
    expect(events.some((e) => e.type === "reveal" && e.location === "2:2:5")).toBe(
      false,
    );

    act(() => {
      mounted.latest.revealHint();
    });

    expect(mounted.latest.blockedError).toBeNull();
    expect(
      events.some(
        (e) =>
          e.type === "reveal" && e.location === "2:2:4" && e.hinted === true,
      ),
    ).toBe(true);

    // Non-blocking word-level error marks red without setting blockedError so forward recitation continues.
    act(() => {
      capturedCallbacks.onChecker({
        id: "err-word",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.91,
      });
    });
    expect(mounted.latest.blockedError).toBeNull();
    expect(
      events.some((e) => e.type === "error" && e.mistake.location === "2:2:5"),
    ).toBe(true);

    // Silent hint fallback when unblocked reveals the supplied next word ref.
    act(() => {
      mounted.latest.revealHint({ surah: 2, ayah: 2, word: 6 });
    });
    expect(
      events.some(
        (e) =>
          e.type === "reveal" && e.location === "2:2:6" && e.hinted === true,
      ),
    ).toBe(true);

    // Calling cancelDownload while listening must be a safe no-op.
    act(() => {
      mounted.latest.cancelDownload();
    });
    expect(mounted.latest.status).toBe("listening");

    // Runtime onError disposes active handle and enters error state.
    act(() => {
      capturedCallbacks.onError({
        code: "inference-failed",
        message: "worker crashed",
      });
    });
    expect(handleDispose).toHaveBeenCalledTimes(1);
    expect(mounted.latest.status).toBe("error");
    expect(mounted.latest.error?.code).toBe("inference-failed");

    mounted.unmount();
  });

  it("handles download cancel, natural session end, late versePages resolution, mount cache race, and clearCache", async () => {
    let resolveMountCache!: (v: boolean) => void;
    mockIsModelCached.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveMountCache = resolve;
        }),
    );

    let capturedCallbacks!: TrackerEngineCallbacks;
    let capturedSignal: AbortSignal | undefined;
    const engineDispose = vi.fn().mockResolvedValue(undefined);

    const engine: RecitationTrackerEngine = {
      start: vi.fn(
        (opts: TrackerSessionOptions, cbs: TrackerEngineCallbacks) => {
          capturedCallbacks = cbs;
          capturedSignal = opts.signal;
          if (opts.tier === "full") {
            return new Promise<TrackerSessionHandle>((_resolve, reject) => {
              cbs.onStatus?.("downloading");
              cbs.onProgress?.({
                stage: "model",
                loaded: 10,
                total: 1000,
                fraction: 0.011,
                fromCache: false,
              });
              cbs.onProgress?.({
                stage: "model",
                loaded: 12,
                total: 1000,
                fraction: 0.012,
                fromCache: false,
              });
              opts.signal?.addEventListener("abort", () => {
                reject(new DOMException("Aborted", "AbortError"));
              });
            });
          }

          cbs.onStatus?.("listening");
          cbs.onModelReady?.({
            id: "lite",
            version: "1",
            tier: "lite",
            backend: "wasm",
          });
          return Promise.resolve({
            stop: vi.fn().mockResolvedValue(undefined),
            dispose: vi.fn(),
          });
        },
      ),
      dispose: engineDispose,
    };

    const mounted = mountHook(engine);
    const callerProgress = vi.fn();

    // 1. Cancel download mid-flight & verify caller progress receives every event while state throttles.
    let cancelPromise!: Promise<void>;
    act(() => {
      cancelPromise = mounted.latest.start({
        tier: "full",
        onProgress: callerProgress,
      });
    });
    expect(mounted.latest.status).toBe("downloading");
    expect(callerProgress).toHaveBeenCalledTimes(2);
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      mounted.latest.cancelDownload();
      await cancelPromise;
    });
    expect(mounted.latest.status).toBe("idle");

    // 2. Start with late versePages resolution, mount cache race, and natural session end.
    mockVersePagesData = undefined;
    await act(async () => {
      await mounted.latest.start({ tier: "lite" });
    });
    expect(mounted.latest.isModelCached).toBe(true);

    // Late mount check resolving false must NOT overwrite committed isModelCached = true.
    await act(async () => {
      resolveMountCache(false);
    });
    expect(mounted.latest.isModelCached).toBe(true);

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 10, word: 1 },
        spanStart: { surah: 2, ayah: 10, word: 1 },
      });
    });
    expect(mounted.latest.trackedPage).toBeNull();

    mockVersePagesData = { "2:10": 3 };
    mounted.rerender();
    expect(mounted.latest.trackedPage).toBe(3);

    act(() => {
      capturedCallbacks.onSessionEnded?.();
    });
    expect(mounted.latest.status).toBe("idle");

    // clearCache does not dispose caller-provided engine.
    await act(async () => {
      await mounted.latest.clearCache();
    });
    expect(mockClearModelCache).toHaveBeenCalledTimes(1);
    expect(engineDispose).not.toHaveBeenCalled();
    expect(mounted.latest.isModelCached).toBe(false);

    mounted.unmount();
  });

  it("auto-stops after prolonged silence and resets timer on speech bursts or hints", async () => {
    vi.useFakeTimers();
    try {
      let capturedOpts!: TrackerSessionOptions;
      let capturedCallbacks!: TrackerEngineCallbacks;
      const stopHandle = vi.fn().mockResolvedValue(undefined);
      const callerOnLevel = vi.fn();

      const engine: RecitationTrackerEngine = {
        start: vi.fn(async (opts, cbs) => {
          capturedOpts = opts;
          capturedCallbacks = cbs;
          cbs.onStatus?.("listening");
          return { stop: stopHandle, dispose: vi.fn() };
        }),
        dispose: vi.fn().mockResolvedValue(undefined),
      };

      const mounted = mountHook(engine, { silenceTimeoutMs: 5000 });

      await act(async () => {
        await mounted.latest.start({ onLevel: callerOnLevel });
      });
      expect(mounted.latest.status).toBe("listening");

      // Advance 3s with steady quiet room noise -> should NOT stop yet, and forwards caller onLevel.
      await act(async () => {
        vi.advanceTimersByTime(3000);
        capturedOpts.onLevel?.(-55);
      });
      expect(callerOnLevel).toHaveBeenCalledWith(-55);
      expect(mounted.latest.status).toBe("listening");

      // Speech burst above adaptive noise floor resets the 5s window.
      await act(async () => {
        capturedOpts.onLevel?.(-24);
        vi.advanceTimersByTime(3000);
      });
      expect(mounted.latest.status).toBe("listening");

      // Calling revealHint also resets the inactivity timer.
      await act(async () => {
        mounted.latest.revealHint({ surah: 2, ayah: 1, word: 1 });
        vi.advanceTimersByTime(3000);
      });
      expect(mounted.latest.status).toBe("listening");

      // Passing 5s of uninterrupted silence auto-stops the session cleanly.
      await act(async () => {
        vi.advanceTimersByTime(3000);
        await Promise.resolve();
      });
      expect(stopHandle).toHaveBeenCalledTimes(1);
      expect(mounted.latest.status).toBe("idle");
      expect(capturedCallbacks).toBeDefined();

      mounted.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("defers trailing reveal under confirmWordBeforeReveal, extends timer on ongoing speech, and flushes after pause", async () => {
    vi.useFakeTimers();
    try {
      let capturedOpts!: TrackerSessionOptions;
      let capturedCallbacks!: TrackerEngineCallbacks;

      const engine: RecitationTrackerEngine = {
        start: vi.fn(async (opts, cbs) => {
          capturedOpts = opts;
          capturedCallbacks = cbs;
          cbs.onStatus?.("listening");
          return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
        }),
        dispose: vi.fn().mockResolvedValue(undefined),
      };

      const mounted = mountHook(engine, {
        confirmWordBeforeReveal: true,
        pendingRevealFlushMs: 650,
        silenceTimeoutMs: 20_000,
      });

      const events: GateEvent[] = [];
      mounted.latest.subscribe((ev) => events.push(ev));

      await act(async () => {
        await mounted.latest.start();
      });

      act(() => {
        capturedCallbacks.onPosition({
          state: "locked",
          word: { surah: 2, ayah: 2, word: 2 },
          spanStart: { surah: 2, ayah: 2, word: 1 },
          cost: 0.02,
        });
      });

      // Only 2:2:1 revealed so far; 2:2:2 is staged pending confirmation.
      expect(
        events.filter((e) => e.type === "reveal").map((e) => e.location),
      ).toEqual(["2:2:1"]);

      // Ongoing speech at 400ms postpones the flush timer past the original 650ms mark.
      await act(async () => {
        vi.advanceTimersByTime(400);
        capturedOpts.onLevel?.(-20);
        vi.advanceTimersByTime(400);
      });
      expect(
        events.filter((e) => e.type === "reveal").map((e) => e.location),
      ).toEqual(["2:2:1"]);

      // Once 650ms of post-speech quiet elapses without a suspected error, 2:2:2 reveals cleanly.
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(
        events.filter((e) => e.type === "reveal").map((e) => e.location),
      ).toEqual(["2:2:1", "2:2:2"]);

      // A suspected mistake on 2:2:3 unresolved after 650ms of quiet marks red without blocking forward progress.
      act(() => {
        capturedCallbacks.onChecker({
          id: "err-sus-timeout",
          state: "suspected",
          errorClass: "wrong_word",
          location: { surah: 2, ayah: 2, word: 3 },
          confidence: 0.89,
        });
      });
      expect(mounted.latest.blockedError).toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(700);
      });
      expect(mounted.latest.blockedError).toBeNull();
      expect(
        events.some((e) => e.type === "error" && e.mistake.location === "2:2:3"),
      ).toBe(true);

      mounted.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("enforces bidirectional mutual exclusion when QDC audio starts during active memorization or vice versa", async () => {
    const stopHandle = vi.fn().mockResolvedValue(undefined);
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        cbs.onStatus?.("listening");
        return { stop: stopHandle, dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);
    await act(async () => {
      await mounted.latest.start();
    });
    expect(mounted.latest.status).toBe("listening");

    // External QDC playback start (e.g., MarkModal Play from here) stops memorization.
    mockRecitationStatus = "playing";
    await act(async () => {
      mounted.rerender();
    });
    expect(stopHandle).toHaveBeenCalledTimes(1);
    expect(mounted.latest.status).toBe("idle");

    // Starting memorization while QDC audio is already playing stops QDC playback
    // without cancelling the newly started memorization session.
    await act(async () => {
      await mounted.latest.start();
    });
    expect(mockStopPlayback).toHaveBeenCalledTimes(1);
    expect(mounted.latest.status).toBe("listening");

    mounted.unmount();
  });

  it("allows unanchored start on another page, then ignores off-page updates once anchored while advancing on mid-ayah rollover", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine, {
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 1, word: 1 },
        last: { surah: 2, ayah: 2, word: 5 },
      }),
    });
    const events: GateEvent[] = [];
    mounted.latest.subscribe((ev) => events.push(ev));

    // Unanchored initial start on another page (2:10:1 -> page 3) is accepted before anchoring.
    await act(async () => {
      await mounted.latest.start();
    });
    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 10, word: 1 },
        spanStart: { surah: 2, ayah: 10, word: 1 },
      });
    });
    expect(mounted.latest.trackedPage).toBe(3);

    // Restart and anchor onto the visible page (2:2:1).
    await act(async () => {
      await mounted.latest.stop();
      await mounted.latest.start();
    });
    events.length = 0;

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 1 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });
    expect(mounted.latest.trackedPage).toBe(2);
    const eventsAfterAnchor = events.length;

    // Now anchored on page 2, off-page mutashabihat/jump update (2:10:1 -> page 3) is ignored.
    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 10, word: 1 },
        spanStart: { surah: 2, ayah: 10, word: 1 },
      });
    });
    expect(mounted.latest.trackedPage).toBe(2);
    expect(events).toHaveLength(eventsAfterAnchor);

    // Reaching bounds.last (2:2:5, page 2) and rolling sequentially into 2:2:6
    // advances trackedPage to page 3 across the mid-ayah break.
    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });
    expect(mounted.latest.trackedPage).toBe(2);

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 6 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });
    expect(mounted.latest.trackedPage).toBe(3);

    mounted.unmount();
  });

  it("publishes speculative prefetchPage during acquiring and jumps trackedPage on initial far-page lock even when reveal is staged", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const prewarmMock = vi.fn().mockResolvedValue(undefined);
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      prewarm: prewarmMock,
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    mockVersePagesData = { "2:2": 2, "18:60": 300 };
    const mounted = mountHook(engine, {
      revealStrategy: "quality-gated",
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 1, word: 1 },
        last: { surah: 2, ayah: 5, word: 10 },
      }),
    });

    await act(async () => {
      await mounted.latest.prewarm("full");
    });
    expect(prewarmMock).toHaveBeenCalledWith("full");

    await act(async () => {
      await mounted.latest.start();
    });

    // Acquiring candidate on page 300 triggers prefetchPage immediately, before lock.
    act(() => {
      capturedCallbacks.onPosition({
        state: "acquiring",
        word: { surah: 18, ayah: 60, word: 1 },
        spanStart: { surah: 18, ayah: 60, word: 1 },
      });
    });
    expect(mounted.latest.prefetchPage).toBe(300);
    expect(mounted.latest.trackedPage).toBeNull();

    // First locked position on far page 300 jumps trackedPage immediately even if quality-gated staged the word.
    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 18, ayah: 60, word: 1 },
        spanStart: { surah: 18, ayah: 60, word: 1 },
        cost: 0.35,
      });
    });
    expect(mounted.latest.trackedPage).toBe(300);

    mounted.unmount();
  });

  it("aggregates interleaved model + reference downloads monotonically without backward percentage jumps", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    let resolveStart!: (handle: TrackerSessionHandle) => void;
    const engine: RecitationTrackerEngine = {
      start: vi.fn((_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("downloading");
        return new Promise<TrackerSessionHandle>((resolve) => {
          resolveStart = resolve;
        });
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);

    let startPromise!: Promise<void>;
    act(() => {
      startPromise = mounted.latest.start({ tier: "full" });
    });

    // Interleaved reference (~8.5 MB) and model (~67.8 MB) chunks must stay monotonic.
    const seenPercents: number[] = [];
    const emitProgress = (p: {
      stage: "model" | "reference" | "warmup";
      loaded: number;
      total: number;
      fraction: number;
      fromCache: boolean;
    }) => {
      act(() => {
        capturedCallbacks.onProgress?.(p);
      });
      if (mounted.latest.downloadProgress) {
        seenPercents.push(
          Math.floor(mounted.latest.downloadProgress.fraction * 100),
        );
      }
    };

    emitProgress({
      stage: "reference",
      loaded: 2_000_000,
      total: 8_517_218,
      fraction: 2_000_000 / 8_517_218,
      fromCache: false,
    });
    // Reference alone is 23%, but combined with seeded 67.8 MB model it is ~2%!
    expect(seenPercents.at(-1)).toBe(2);

    emitProgress({
      stage: "model",
      loaded: 1_000_000,
      total: 67_805_289,
      fraction: 1_000_000 / 67_805_289,
      fromCache: false,
    });
    // Combined is 3_000_000 / 76_322_507 (~3%) — must NOT jump back down to 1%.
    expect(seenPercents.at(-1)).toBe(3);

    emitProgress({
      stage: "reference",
      loaded: 8_517_218,
      total: 8_517_218,
      fraction: 1,
      fromCache: false,
    });
    expect(seenPercents.at(-1)).toBe(12);

    emitProgress({
      stage: "model",
      loaded: 5_000_000,
      total: 67_805_289,
      fraction: 5_000_000 / 67_805_289,
      fromCache: false,
    });
    expect(seenPercents.at(-1)).toBe(17);

    // Warmup stage (0/1) must not reset downloadProgress back to 0%.
    emitProgress({
      stage: "warmup",
      loaded: 0,
      total: 1,
      fraction: 0,
      fromCache: false,
    });
    expect(seenPercents.at(-1)).toBe(17);

    for (let i = 1; i < seenPercents.length; i++) {
      expect(seenPercents[i]).toBeGreaterThanOrEqual(seenPercents[i - 1]);
    }

    await act(async () => {
      resolveStart({ stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() });
      capturedCallbacks.onStatus?.("listening");
      await startPromise;
    });
    mounted.unmount();
  });

  it("excludes already-cached reference from active download denominator when model is downloading", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn((_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("downloading");
        return new Promise<TrackerSessionHandle>(() => {});
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);
    act(() => {
      void mounted.latest.start({ tier: "lite" });
    });

    act(() => {
      capturedCallbacks.onProgress?.({
        stage: "reference",
        loaded: 8_517_218,
        total: 8_517_218,
        fraction: 1,
        fromCache: true,
      });
    });
    expect(Math.floor((mounted.latest.downloadProgress?.fraction ?? 0) * 100)).toBe(0);

    act(() => {
      capturedCallbacks.onProgress?.({
        stage: "model",
        loaded: 12_500_000,
        total: 24_684_101,
        fraction: 12_500_000 / 24_684_101,
        fromCache: false,
      });
    });
    expect(Math.floor((mounted.latest.downloadProgress?.fraction ?? 0) * 100)).toBe(50);

    mounted.unmount();
  });

  it("flushes staged reveals on pause under revealStrategy='confirm-all' and keeps acquiring candidates out of trackedPage", async () => {
    vi.useFakeTimers();
    try {
      let capturedCallbacks!: TrackerEngineCallbacks;
      const engine: RecitationTrackerEngine = {
        start: vi.fn(async (_opts, cbs) => {
          capturedCallbacks = cbs;
          cbs.onStatus?.("listening");
          return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
        }),
        dispose: vi.fn().mockResolvedValue(undefined),
      };

      const mounted = mountHook(engine, {
        revealStrategy: "confirm-all",
        pendingRevealFlushMs: 450,
      });
      const events: GateEvent[] = [];
      mounted.latest.subscribe((ev) => events.push(ev));

      await act(async () => {
        await mounted.latest.start();
      });

      // Speculative acquiring candidate updates prefetchPage only, never trackedPage.
      act(() => {
        capturedCallbacks.onPosition({
          state: "acquiring",
          word: { surah: 2, ayah: 1, word: 1 },
          spanStart: { surah: 2, ayah: 1, word: 1 },
        });
      });
      expect(mounted.latest.prefetchPage).toBe(2);
      expect(mounted.latest.trackedPage).toBeNull();

      // Locked word under confirm-all stages until 450ms pause flush.
      act(() => {
        capturedCallbacks.onPosition({
          state: "locked",
          word: { surah: 2, ayah: 1, word: 1 },
          spanStart: { surah: 2, ayah: 1, word: 1 },
          per: 0,
          cost: 0.05,
        });
      });
      expect(events.some((e) => e.type === "reveal")).toBe(false);

      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(events.filter((e) => e.type === "reveal")).toMatchObject([
        { type: "reveal", location: "2:1:1" },
      ]);

      mounted.unmount();
    } finally {
      vi.useRealTimers();
    }
  });


  it("instantiates the TajweedFormer engine lazily, reads its cache marker, propagates strictness, and clears engine caches", async () => {
    const storage = createMemoryStorage();
    storage.setItem("furqan:tajweedformer-model-cached", "1");
    vi.stubGlobal("window", { localStorage: storage });

    const fakeEngine = {
      start: vi.fn(async (_opts: TrackerSessionOptions, cbs: TrackerEngineCallbacks) => {
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      prewarm: vi.fn().mockResolvedValue(undefined),
      clearCache: vi.fn().mockResolvedValue(undefined),
      setStrictness: vi.fn(),
      dispose: vi.fn().mockResolvedValue(undefined),
    };
    mockCreateTajweedFormerEngine.mockReturnValue(fakeEngine);

    const mounted = mountHook(undefined, {
      engineId: "tajweedformer",
      strictness: "strict",
    });

    expect(mockCreateTajweedFormerEngine).not.toHaveBeenCalled();
    expect(mounted.latest.isModelCached).toBe(true);

    await act(async () => {
      await mounted.latest.prewarm("full");
    });
    expect(mockCreateTajweedFormerEngine).toHaveBeenCalledTimes(1);
    expect(fakeEngine.prewarm).toHaveBeenCalledWith("full");

    await act(async () => {
      await mounted.latest.start();
    });
    expect(fakeEngine.setStrictness).toHaveBeenCalledWith("strict");

    await act(async () => {
      await mounted.latest.clearCache();
    });
    expect(fakeEngine.clearCache).toHaveBeenCalledTimes(1);
    expect(fakeEngine.dispose).toHaveBeenCalledTimes(1);
    expect(mockResetTajweedFormerCache).toHaveBeenCalledTimes(1);
    expect(storage.getItem("furqan:tajweedformer-model-cached")).toBeNull();
    expect(storage.getItem("furqan:quranlab-sharing")).toBeNull();

    mounted.unmount();
  });

  it("builds the error/session ledger, exposes SDK-owned sharing actions, and asks only after the completed-take settle window", async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage });

    let capturedCallbacks!: TrackerEngineCallbacks;
    const sharing = {
      isAvailable: true,
      isOn: false,
      ask: vi.fn(async () => {
        sharing.isOn = true;
        return { yes: true };
      }),
      setOn: vi.fn(async (on: boolean) => {
        sharing.isOn = on;
      }),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const sharedAsk = sharing.ask;
    const sharedSetOn = sharing.setOn;
    const sharedDelete = vi.fn().mockResolvedValue(undefined);
    sharing.delete = sharedDelete;
    const sharingClient = {
      sharing,
    };
    const fakeEngine = {
      start: vi.fn(async (_opts: TrackerSessionOptions, cbs: TrackerEngineCallbacks) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        cbs.onModelReady?.({
          id: "tajweedformer",
          version: "4.1.2",
          tier: "full",
          backend: "wasm",
        });
        cbs.onSharingAvailable?.(sharingClient as never);
        return {
          stop: vi.fn(async () => {
            cbs.onSessionEnded?.({ completed: true });
          }),
          dispose: vi.fn(),
        };
      }),
      getSharing: vi.fn(async () => sharing),
      dispose: vi.fn().mockResolvedValue(undefined),
    };
    mockCreateTajweedFormerEngine.mockReturnValue(fakeEngine);

    const mounted = mountHook(undefined, { engineId: "tajweedformer" });
    await act(async () => {
      await mounted.latest.start();
    });
    expect(mockCreateTajweedFormerEngine).toHaveBeenCalledTimes(1);
    expect(storage.getItem("furqan:tajweedformer-model-cached")).toBe("1");
    expect(mounted.latest.sharingAvailable).toBe(true);
    expect(mounted.latest.sharingAvailability).toBe("available");
    expect(mounted.latest.sharingOn).toBe(false);
    expect(sharedSetOn).not.toHaveBeenCalled();
    expect(sharedAsk).not.toHaveBeenCalled();

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 1 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      });
    });
    act(() => {
      capturedCallbacks.onChecker({
        id: "major-1",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 1 },
        confidence: 0.95,
        severity: "major",
      });
    });
    act(() => {
      capturedCallbacks.onChecker({
        id: "tajweed-1",
        state: "confirmed",
        errorClass: "tajweed_ikhfa",
        location: { surah: 2, ayah: 2, word: 1 },
        confidence: 0.9,
        severity: "tajweed",
        detail: { ruleKey: "ikhfa" },
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 1, tajweed: 1 });
    expect(mounted.latest.latestMistake?.id).toBe("tajweed-1");

    await act(async () => {
      await mounted.latest.stop();
    });
    expect(mounted.latest.sessionSummary).toMatchObject({
      recitedWordCount: 1,
      totalMistakes: 2,
      engine: "tajweedformer",
    });
    expect(mounted.latest.sessionSummary?.memorizationMistakes).toHaveLength(1);
    expect(mounted.latest.sessionSummary?.tajweedMistakes).toHaveLength(1);
    expect(sharedAsk).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(QURANLAB_SHARING_ASK_SETTLE_MS - 1);
    });
    expect(sharedAsk).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(sharedAsk).toHaveBeenCalledTimes(1);
    expect(mounted.latest.sharingOn).toBe(true);
    expect(storage.getItem("furqan:quranlab-sharing")).toBeNull();
    expect(mounted.latest.mistakeCounts).toEqual({ major: 0, tajweed: 0 });
    expect(mounted.latest.latestMistake).toBeNull();

    await act(async () => {
      await mounted.latest.setSharing(false);
      await mounted.latest.deleteSharedRecordings();
    });
    expect(sharedSetOn).toHaveBeenCalledWith(false);
    expect(sharedDelete).toHaveBeenCalledTimes(1);
    expect(mounted.latest.sharingOn).toBe(false);
    expect(storage.getItem("furqan:quranlab-sharing")).toBeNull();

    act(() => {
      mounted.latest.dismissSessionSummary();
    });
    expect(mounted.latest.sessionSummary).toBeNull();

    mounted.unmount();
    vi.useRealTimers();
  });

  it("initializes sharing only on explicit Settings intent and never asks after an incomplete take", async () => {
    vi.useFakeTimers();
    try {
      const sharing = {
        isAvailable: true,
        isOn: false,
        ask: vi.fn().mockResolvedValue(null),
        setOn: vi.fn(async (on: boolean) => {
          sharing.isOn = on;
        }),
        delete: vi.fn().mockResolvedValue(undefined),
      };
      let callbacks!: TrackerEngineCallbacks;
      const engine: RecitationTrackerEngine = {
        start: vi.fn(async (_opts, nextCallbacks) => {
          callbacks = nextCallbacks;
          nextCallbacks.onStatus?.("listening");
          nextCallbacks.onSharingAvailable?.({ sharing });
          return {
            stop: vi.fn(async () => {
              nextCallbacks.onSessionEnded?.({ completed: false });
            }),
            dispose: vi.fn(),
          };
        }),
        getSharing: vi.fn(async () => sharing),
        dispose: vi.fn().mockResolvedValue(undefined),
      };

      const mounted = mountHook(engine, { engineId: "tajweedformer" });
      expect(engine.getSharing).not.toHaveBeenCalled();
      expect(sharing.setOn).not.toHaveBeenCalled();

      await act(async () => {
        await mounted.latest.setSharing(true);
      });
      expect(engine.getSharing).toHaveBeenCalledTimes(1);
      expect(sharing.setOn).toHaveBeenCalledWith(true);
      expect(mounted.latest.sharingOn).toBe(true);

      sharing.isOn = false;
      await act(async () => {
        await mounted.latest.start();
      });
      act(() => {
        callbacks.onPosition({
          state: "locked",
          word: { surah: 2, ayah: 2, word: 1 },
          spanStart: { surah: 2, ayah: 2, word: 1 },
        });
      });
      await act(async () => {
        await mounted.latest.stop();
        vi.advanceTimersByTime(QURANLAB_SHARING_ASK_SETTLE_MS);
        await Promise.resolve();
      });
      expect(sharing.ask).not.toHaveBeenCalled();

      sharing.isAvailable = false;
      sharing.setOn.mockClear();
      await act(async () => {
        await mounted.latest.setSharing(true);
      });
      expect(sharing.setOn).not.toHaveBeenCalled();
      expect(mounted.latest.sharingAvailability).toBe("unavailable");

      await act(async () => {
        await mounted.latest.deleteSharedRecordings();
      });
      expect(sharing.delete).toHaveBeenCalledTimes(1);

      mounted.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("probes the local Tilawa fallback only when needs-connection occurs and both model and ORT caches exist", async () => {
    mockIsModelCached.mockResolvedValue(true);
    mockIsOrtCached.mockResolvedValue(true);
    const engine: RecitationTrackerEngine = {
      start: vi.fn().mockRejectedValue({
        code: "needs-connection",
        message: "connect to download",
        needs: "model",
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine);
    await act(async () => {
      await mounted.latest.start();
      await Promise.resolve();
    });
    expect(mounted.latest.status).toBe("error");
    expect(mounted.latest.error?.code).toBe("needs-connection");
    expect(mounted.latest.fallbackAvailable).toBe(true);
    mounted.unmount();

    mockIsOrtCached.mockResolvedValue(false);
    const mounted2 = mountHook(engine);
    await act(async () => {
      await mounted2.latest.start();
      await Promise.resolve();
    });
    expect(mounted2.latest.fallbackAvailable).toBe(false);
    mounted2.unmount();
  });

  it("deduplicates multiple memorization mistakes reported for the same word location", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine, { engineId: "tajweedformer" });
    await act(async () => {
      await mounted.latest.start();
    });

    const ref = { surah: 2, ayah: 7, word: 1 };
    act(() => {
      capturedCallbacks.onChecker({
        id: "hold:2:7:1#1",
        state: "confirmed",
        errorClass: "wrong_word",
        location: ref,
        expected: "خَتَمَ",
        confidence: 0.9,
        severity: "major",
      });
      capturedCallbacks.onChecker({
        id: "tajweed:s:2:7:1:wrong",
        state: "confirmed",
        errorClass: "wrong_word",
        location: ref,
        expected: "خَتَمَ",
        confidence: 0.9,
        severity: "major",
      });
      capturedCallbacks.onChecker({
        id: "tajweed:s:2:7:1:omit",
        state: "confirmed",
        errorClass: "omitted_word",
        location: ref,
        expected: "خَتَمَ",
        confidence: 0.9,
        severity: "major",
      });
    });

    expect(mounted.latest.mistakeCounts).toEqual({ major: 1, tajweed: 0 });
    act(() => {
      mounted.latest.openSessionSummary?.();
    });
    expect(mounted.latest.sessionSummary?.memorizationMistakes).toHaveLength(1);
    expect(mounted.latest.sessionSummary?.memorizationMistakes[0].errorClass).toBe(
      "omitted_word",
    );

    mounted.unmount();
  });

  it("keeps mistake ledger clean across TajweedFormer unverified gaps and preserves judge wrong_word across decoded rewind until checker resolves", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine, { engineId: "tajweedformer" });
    const events: GateEvent[] = [];
    mounted.latest.subscribe((ev) => events.push(ev));

    await act(async () => {
      await mounted.latest.start();
    });

    // Advance to 3:37:7, then jump to 3:37:10 with skipGapDetection (ambiguous 3:37:8-9 unverified).
    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 3, ayah: 37, word: 7 },
        spanStart: { surah: 3, ayah: 37, word: 1 },
        deferPronunciationResolution: true,
        skipGapDetection: true,
      });
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 3, ayah: 37, word: 10 },
        spanStart: { surah: 3, ayah: 37, word: 10 },
        deferPronunciationResolution: true,
        skipGapDetection: true,
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 0, tajweed: 0 });
    expect(events.some((ev) => ev.type === "error")).toBe(false);

    // Confirm a judge wrong_word (cons_sub) on 3:37:7, then rewind onto 3:37:7:
    // cursor returns to 3:37:7 while ledger keeps the judge finding active until checker resolves it.
    act(() => {
      capturedCallbacks.onChecker({
        id: "tajweed:s1:3:37:7:site-cons_sub",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 3, ayah: 37, word: 7 },
        confidence: 0.9,
        severity: "major",
        detail: { ruleKey: "cons_sub", severity: "major" },
      });
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 3, ayah: 37, word: 7 },
        spanStart: { surah: 3, ayah: 37, word: 7 },
        deferPronunciationResolution: true,
        skipGapDetection: true,
      });
    });
    expect(events).toContainEqual(
      expect.objectContaining({ type: "cursor", location: "3:37:7" }),
    );
    expect(mounted.latest.mistakeCounts).toEqual({ major: 1, tajweed: 0 });

    act(() => {
      capturedCallbacks.onChecker({
        id: "tajweed:s1:3:37:7:site-cons_sub",
        state: "resolved",
        errorClass: "wrong_word",
        location: { surah: 3, ayah: 37, word: 7 },
        confidence: 0.9,
        severity: "major",
        detail: { ruleKey: "cons_sub", severity: "major" },
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 0, tajweed: 0 });

    mounted.unmount();
  });

  it("excludes unconfirmed or gate-rejected checker events from the ledger and resolves multi-mistake words independently by id", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine, {
      engineId: "tajweedformer",
      getActiveWordBounds: () => ({
        first: { surah: 3, ayah: 35, word: 1 },
        last: { surah: 3, ayah: 37, word: 10 },
      }),
    });

    await act(async () => {
      await mounted.latest.start();
    });

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 3, ayah: 35, word: 1 },
        spanStart: { surah: 3, ayah: 35, word: 1 },
        skipGapDetection: true,
      });
      // Suspected event (not confirmed) must NOT enter the ledger.
      capturedCallbacks.onChecker({
        id: "suspected-1",
        state: "suspected",
        errorClass: "short_vowel",
        location: { surah: 3, ayah: 35, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
      // Out-of-bounds confirmed event (prior page 3:29:1) rejected by gate must NOT enter ledger.
      capturedCallbacks.onChecker({
        id: "oob-1",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 3, ayah: 29, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
    });

    expect(mounted.latest.mistakeCounts).toEqual({ major: 0, tajweed: 0 });

    // Confirm BOTH a major and a Tajweed mistake on 3:35:1, then resolve ONLY the major one.
    act(() => {
      capturedCallbacks.onChecker({
        id: "tajweed:s:3:35:1:site-vowel_sub",
        state: "confirmed",
        errorClass: "short_vowel",
        location: { surah: 3, ayah: 35, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
      capturedCallbacks.onChecker({
        id: "tajweed:s:3:35:1:madd-2",
        state: "confirmed",
        errorClass: "madd_short",
        location: { surah: 3, ayah: 35, word: 1 },
        confidence: 0.85,
        severity: "tajweed",
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 1, tajweed: 1 });

    act(() => {
      capturedCallbacks.onChecker({
        id: "tajweed:s:3:35:1:site-vowel_sub",
        state: "resolved",
        errorClass: "short_vowel",
        location: { surah: 3, ayah: 35, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 0, tajweed: 1 });

    mounted.unmount();
  });

  it("archives self-corrected mistakes for sessionSummary while keeping active mistakeCounts clean", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };

    const mounted = mountHook(engine, { engineId: "tajweedformer" });
    await act(async () => {
      await mounted.latest.start();
    });

    // Confirm a major mistake and a Tajweed mistake.
    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 1 },
        spanStart: { surah: 2, ayah: 1, word: 1 },
        skipGapDetection: true,
      });
      capturedCallbacks.onChecker({
        id: "m-self",
        state: "confirmed",
        errorClass: "short_vowel",
        location: { surah: 2, ayah: 1, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
      capturedCallbacks.onChecker({
        id: "m-uncertain",
        state: "confirmed",
        errorClass: "madd_short",
        location: { surah: 2, ayah: 1, word: 2 },
        confidence: 0.8,
        severity: "tajweed",
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 1, tajweed: 1 });

    // Resolve `m-self` via retry/self-correction -> archived; resolve `m-uncertain` with uncertain -> dropped.
    act(() => {
      capturedCallbacks.onChecker({
        id: "m-self",
        state: "resolved",
        errorClass: "short_vowel",
        location: { surah: 2, ayah: 1, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
      capturedCallbacks.onChecker({
        id: "m-uncertain",
        state: "resolved",
        errorClass: "madd_short",
        location: { surah: 2, ayah: 1, word: 2 },
        confidence: 0.8,
        severity: "tajweed",
        detail: { reason: "uncertain" },
      });
    });
    expect(mounted.latest.mistakeCounts).toEqual({ major: 0, tajweed: 0 });

    act(() => {
      mounted.latest.openSessionSummary?.();
    });
    const archived = mounted.latest.sessionSummary?.memorizationMistakes.find(
      (m) => m.id === "m-self",
    );
    expect(archived).toMatchObject({
      id: "m-self",
      resolved: true,
      resolvedReason: "self-corrected",
    });

    // Re-triggering the same bucket supersedes the archived resolved copy without duplicates.
    act(() => {
      capturedCallbacks.onChecker({
        id: "m-self-again",
        state: "confirmed",
        errorClass: "short_vowel",
        location: { surah: 2, ayah: 1, word: 1 },
        confidence: 0.95,
        severity: "major",
      });
    });
    act(() => {
      mounted.latest.openSessionSummary?.();
    });
    const sameLocation =
      mounted.latest.sessionSummary?.memorizationMistakes.filter(
        (m) => m.location === "2:1:1",
      ) ?? [];
    expect(sameLocation).toHaveLength(1);
    expect(sameLocation[0].id).toBe("m-self-again");
    expect(sameLocation[0].resolved).toBeUndefined();

    mounted.unmount();
  });

  it("clears TajweedFormer models after reload and preserves marker when clearing Tilawa", async () => {
    const tfClearCache = vi.fn().mockResolvedValue(undefined);
    const tfDispose = vi.fn().mockResolvedValue(undefined);
    mockCreateTajweedFormerEngine.mockReturnValue({
      start: vi.fn(),
      dispose: tfDispose,
      clearCache: tfClearCache,
    });

    window.localStorage.setItem("furqan:tajweedformer-model-cached", "1");
    const mountedTf = mountHook(undefined, { engineId: "tajweedformer" });
    await act(async () => {
      await mountedTf.latest.clearCache();
    });
    expect(tfClearCache).toHaveBeenCalledTimes(1);
    expect(mockResetTajweedFormerCache).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("furqan:tajweedformer-model-cached")).toBeNull();
    mountedTf.unmount();

    window.localStorage.setItem("furqan:tajweedformer-model-cached", "1");
    const tilawaEngine: RecitationTrackerEngine = {
      start: vi.fn(),
      dispose: vi.fn().mockResolvedValue(undefined),
    };
    const mountedTilawa = mountHook(tilawaEngine, { engineId: "tilawa" });
    await act(async () => {
      await mountedTilawa.latest.clearCache();
    });
    expect(mockClearModelCache).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("furqan:tajweedformer-model-cached")).toBe("1");
    mountedTilawa.unmount();
  });

  it("matches fallbackTier to whichever Tilawa tier is actually cached", async () => {
    mockIsModelCached.mockImplementation(async (tier?: string) => tier === "lite");
    mockIsOrtCached.mockResolvedValue(true);
    const engine: RecitationTrackerEngine = {
      start: vi.fn().mockRejectedValue({
        code: "needs-connection",
        message: "offline",
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };
    const mounted = mountHook(engine, {
      engineId: "tajweedformer",
      defaultTier: "full",
    });
    await act(async () => {
      await mounted.latest.start();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mounted.latest.fallbackAvailable).toBe(true);
    expect(mounted.latest.fallbackTier).toBe("lite");
    mounted.unmount();
  });

  it("live-updates an open session summary when new mistakes or corrections arrive", async () => {
    let capturedCallbacks!: TrackerEngineCallbacks;
    const engine: RecitationTrackerEngine = {
      start: vi.fn(async (_opts, cbs) => {
        capturedCallbacks = cbs;
        cbs.onStatus?.("listening");
        return { stop: vi.fn().mockResolvedValue(undefined), dispose: vi.fn() };
      }),
      dispose: vi.fn().mockResolvedValue(undefined),
    };
    const mounted = mountHook(engine, { engineId: "tajweedformer" });
    await act(async () => {
      await mounted.latest.start();
    });
    act(() => {
      mounted.latest.openSessionSummary?.();
    });
    expect(mounted.latest.sessionSummary?.totalMistakes).toBe(0);

    act(() => {
      capturedCallbacks.onPosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 1 },
        spanStart: { surah: 2, ayah: 1, word: 1 },
        skipGapDetection: true,
      });
      capturedCallbacks.onChecker({
        id: "live-m1",
        state: "confirmed",
        errorClass: "short_vowel",
        location: { surah: 2, ayah: 1, word: 1 },
        confidence: 0.9,
        severity: "major",
      });
    });
    expect(mounted.latest.sessionSummary?.totalMistakes).toBe(1);
    expect(mounted.latest.sessionSummary?.recitedWordCount).toBe(1);
    mounted.unmount();
  });
});
