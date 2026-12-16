import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { RailAudioWave } from "./RailAudioWave";

function createFake2dCtx() {
  const addColorStop = vi.fn();
  return {
    addColorStop,
    ctx: {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop })),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
    },
  };
}

function createCanvasNodeMock(fakeCtx: ReturnType<typeof createFake2dCtx>["ctx"]) {
  return (el: React.ReactElement) => {
    if (el.type === "canvas") {
      return {
        width: 0,
        height: 0,
        clientHeight: 800,
        getContext: () => fakeCtx,
      };
    }
    return null;
  };
}

describe("RailAudioWave", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalMutationObserver = globalThis.MutationObserver;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "MutationObserver", {
      value: originalMutationObserver,
      configurable: true,
      writable: true,
    });
  });

  it("renders nothing when recitation is idle (isActive=false)", () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave isActive={false} isPlaying={false} />,
      );
    });
    expect(renderer.toJSON()).toBeNull();
  });

  it("renders decorative aria-hidden canvas wrapper with data-playing state when active", () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave isActive={true} isPlaying={true} />,
      );
    });
    const wrapper = renderer.root.findByProps({
      "data-testid": "rail-audio-wave",
    });
    expect(wrapper.props["aria-hidden"]).toBe("true");
    expect(wrapper.props["data-playing"]).toBe("true");
    expect(wrapper.props.className).toContain("fq-rail-audio-wave");
    expect(renderer.root.findAllByType("canvas")).toHaveLength(1);
  });

  it("sets data-playing=false when active but paused", () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave isActive={true} isPlaying={false} />,
      );
    });
    const wrapper = renderer.root.findByProps({
      "data-testid": "rail-audio-wave",
    });
    expect(wrapper.props["data-playing"]).toBe("false");
  });

  it("does not start rAF or touch Web Audio on non-desktop viewports (<1367px)", () => {
    const raf = vi.fn(() => 1);
    const AudioContextSpy = vi.fn();
    const { ctx: fakeCtx } = createFake2dCtx();

    Object.defineProperty(globalThis, "window", {
      value: {
        devicePixelRatio: 1,
        innerHeight: 844,
        AudioContext: AudioContextSpy,
        matchMedia: () => ({ matches: false }),
        requestAnimationFrame: raf,
        cancelAnimationFrame: vi.fn(),
        getComputedStyle: () => ({ getPropertyValue: () => "#5ac09f" }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: {} },
      configurable: true,
      writable: true,
    });

    const audioRef = { current: {} as HTMLAudioElement };
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave
          isActive={true}
          isPlaying={true}
          audioElementRef={audioRef}
        />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
    });

    expect(raf).not.toHaveBeenCalled();
    expect(AudioContextSpy).not.toHaveBeenCalled();
    act(() => {
      renderer.unmount();
    });
  });

  it("does not start requestAnimationFrame under prefers-reduced-motion and repaints on theme switch", () => {
    const raf = vi.fn(() => 1);
    const { ctx: fakeCtx, addColorStop } = createFake2dCtx();
    let activeOrnament = "#5ac09f";
    let observerCallback: MutationCallback | null = null;

    class FakeMutationObserver {
      constructor(cb: MutationCallback) {
        observerCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
    }

    Object.defineProperty(globalThis, "MutationObserver", {
      value: FakeMutationObserver,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "window", {
      value: {
        devicePixelRatio: 1,
        innerHeight: 900,
        matchMedia: (q: string) => ({
          matches:
            q === "(min-width: 1367px)" ||
            q === "(prefers-reduced-motion: reduce)",
        }),
        requestAnimationFrame: raf,
        cancelAnimationFrame: vi.fn(),
        getComputedStyle: () => ({
          getPropertyValue: () => activeOrnament,
        }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: {} },
      configurable: true,
      writable: true,
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave isActive={true} isPlaying={true} />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
    });

    expect(raf).not.toHaveBeenCalled();
    expect(fakeCtx.stroke).toHaveBeenCalledTimes(1);
    expect(addColorStop).toHaveBeenCalledWith(0.22, "#5ac09f");

    // Simulate switching to Gold theme — static hairline must repaint in Gold ornament color.
    activeOrnament = "#225a40";
    act(() => {
      observerCallback?.([], {} as MutationObserver);
    });

    expect(fakeCtx.stroke).toHaveBeenCalledTimes(2);
    expect(addColorStop).toHaveBeenCalledWith(0.22, "#225a40");
    act(() => {
      renderer.unmount();
    });
  });

  it("connects Web Audio AnalyserNode once per audio element and cancels rAF on unmount", () => {
    const raf = vi.fn(() => 42);
    const cancelRaf = vi.fn();
    const connectSource = vi.fn();
    const connectAnalyser = vi.fn();
    const createMediaElementSource = vi.fn(() => ({ connect: connectSource }));
    const createAnalyser = vi.fn(() => ({
      fftSize: 0,
      smoothingTimeConstant: 0,
      frequencyBinCount: 128,
      connect: connectAnalyser,
      getByteFrequencyData: vi.fn(),
    }));
    const resume = vi.fn(() => Promise.resolve());

    class FakeAudioContext {
      state = "running";
      destination = {};
      createMediaElementSource = createMediaElementSource;
      createAnalyser = createAnalyser;
      resume = resume;
    }

    const { ctx: fakeCtx } = createFake2dCtx();

    Object.defineProperty(globalThis, "window", {
      value: {
        devicePixelRatio: 1,
        innerHeight: 900,
        AudioContext: FakeAudioContext,
        matchMedia: (q: string) => ({
          matches: q === "(min-width: 1367px)",
        }),
        requestAnimationFrame: raf,
        cancelAnimationFrame: cancelRaf,
        getComputedStyle: () => ({
          getPropertyValue: () => "#5ac09f",
        }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: {} },
      configurable: true,
      writable: true,
    });

    const fakeAudio = {} as HTMLAudioElement;
    const audioRef = { current: fakeAudio };

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave
          isActive={true}
          isPlaying={true}
          audioElementRef={audioRef}
        />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
    });

    expect(createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(connectSource).toHaveBeenCalledTimes(1);
    expect(connectAnalyser).toHaveBeenCalledTimes(1);
    expect(raf).toHaveBeenCalledTimes(1);

    // Pause then resume on the same <audio> element must reuse the existing pipeline.
    act(() => {
      renderer.update(
        <RailAudioWave
          isActive={true}
          isPlaying={false}
          audioElementRef={audioRef}
        />,
      );
    });
    act(() => {
      renderer.update(
        <RailAudioWave
          isActive={true}
          isPlaying={true}
          audioElementRef={audioRef}
        />,
      );
    });
    expect(createMediaElementSource).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.unmount();
    });
    expect(cancelRaf).toHaveBeenCalledWith(42);
  });

  it("falls back to synthetic rAF wave without muting audio when AudioContext is missing, throws, or stays suspended", async () => {
    const raf = vi.fn(() => 9);
    const cancelRaf = vi.fn();
    const { ctx: fakeCtx } = createFake2dCtx();

    // Case 1: AudioContext missing
    Object.defineProperty(globalThis, "window", {
      value: {
        devicePixelRatio: 1,
        innerHeight: 900,
        matchMedia: (q: string) => ({ matches: q === "(min-width: 1367px)" }),
        requestAnimationFrame: raf,
        cancelAnimationFrame: cancelRaf,
        getComputedStyle: () => ({ getPropertyValue: () => "#5ac09f" }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: {} },
      configurable: true,
      writable: true,
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave
          isActive={true}
          isPlaying={true}
          audioElementRef={{ current: {} as HTMLAudioElement }}
        />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
    });
    expect(raf).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());

    // Case 2: Suspended AudioContext whose resume() rejects — must NOT bind createMediaElementSource.
    const createMediaElementSource = vi.fn();
    const close = vi.fn(() => Promise.resolve());
    class SuspendedAudioContext {
      state = "suspended";
      destination = {};
      createMediaElementSource = createMediaElementSource;
      resume = vi.fn(() => Promise.reject(new Error("autoplay blocked")));
      close = close;
    }
    (globalThis.window as unknown as { AudioContext: unknown }).AudioContext =
      SuspendedAudioContext;

    raf.mockClear();
    await act(async () => {
      renderer = TestRenderer.create(
        <RailAudioWave
          isActive={true}
          isPlaying={true}
          audioElementRef={{ current: {} as HTMLAudioElement }}
        />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
      await Promise.resolve();
    });
    expect(createMediaElementSource).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    expect(raf).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());

    // Case 3: createMediaElementSource throws — closes context and keeps rAF synthetic fallback alive.
    const closeOnThrow = vi.fn(() => Promise.resolve());
    class ThrowingAudioContext {
      state = "running";
      destination = {};
      createMediaElementSource = vi.fn(() => {
        throw new Error("InvalidStateError");
      });
      close = closeOnThrow;
    }
    (globalThis.window as unknown as { AudioContext: unknown }).AudioContext =
      ThrowingAudioContext;

    raf.mockClear();
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave
          isActive={true}
          isPlaying={true}
          audioElementRef={{ current: {} as HTMLAudioElement }}
        />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
    });
    expect(closeOnThrow).toHaveBeenCalledTimes(1);
    expect(raf).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it("responds to viewport matchMedia change events mid-playback (mobile <-> desktop)", () => {
    const raf = vi.fn(() => 77);
    const cancelRaf = vi.fn();
    const { ctx: fakeCtx } = createFake2dCtx();

    const desktopListeners = new Set<() => void>();
    const desktopMql = {
      matches: false,
      addEventListener: (_: string, cb: () => void) => desktopListeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => desktopListeners.delete(cb),
    };
    const motionMql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    Object.defineProperty(globalThis, "window", {
      value: {
        devicePixelRatio: 1,
        innerHeight: 900,
        matchMedia: (q: string) =>
          q === "(min-width: 1367px)" ? desktopMql : motionMql,
        requestAnimationFrame: raf,
        cancelAnimationFrame: cancelRaf,
        getComputedStyle: () => ({ getPropertyValue: () => "#5ac09f" }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: {} },
      configurable: true,
      writable: true,
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <RailAudioWave isActive={true} isPlaying={true} />,
        { createNodeMock: createCanvasNodeMock(fakeCtx) },
      );
    });
    expect(raf).not.toHaveBeenCalled();

    // Resize mobile -> desktop mid-playback starts rAF.
    act(() => {
      desktopMql.matches = true;
      desktopListeners.forEach((cb) => cb());
    });
    expect(raf).toHaveBeenCalledTimes(1);

    // Resize desktop -> mobile cancels active rAF immediately.
    act(() => {
      desktopMql.matches = false;
      desktopListeners.forEach((cb) => cb());
    });
    expect(cancelRaf).toHaveBeenCalledWith(77);

    act(() => renderer.unmount());
  });
});
