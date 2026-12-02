import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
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

const mockStopPlayback = vi.fn();
let mockRecitationStatus: "idle" | "loading" | "playing" | "paused" = "idle";
const mockUseVersePagesCalls: boolean[] = [];
let mockVersePagesData: Record<string, number> | undefined = {
  "1:1": 1,
  "2:1": 2,
  "2:2": 2,
  "2:10": 3,
};

const { mockIsModelCached, mockClearModelCache } = vi.hoisted(() => ({
  mockIsModelCached: vi.fn().mockResolvedValue(false),
  mockClearModelCache: vi.fn().mockResolvedValue(undefined),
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
    clearTilawaModelCache: mockClearModelCache,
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mountHook(engine: RecitationTrackerEngine) {
    let latest!: UseRecitationTrackerResult;
    let renderCount = 0;
    let renderer!: ReactTestRenderer;

    function Harness() {
      renderCount += 1;
      latest = useRecitationTracker({ engine });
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
        id: "err-1",
        state: "confirmed",
        errorClass: "omitted_word",
        location: { surah: 2, ayah: 2, word: 4 },
        expected: "رَيْبَ",
        confidence: 0.9,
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
});
