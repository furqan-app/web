/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { MemorizationListeningWave } from "./MemorizationListeningWave";

declare global {

  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

describe("MemorizationListeningWave", () => {
  let rafCallbacks: FrameRequestCallback[];
  let mqlListeners: Array<(e: MediaQueryListEvent) => void>;
  let mqlMatches: boolean;
  let resizeListeners: Array<() => void>;
  let getUserMediaSpy: ReturnType<typeof vi.fn>;
  let origWindow: any;
  let origNavigator: any;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    rafCallbacks = [];
    mqlListeners = [];
    mqlMatches = false;
    resizeListeners = [];
    getUserMediaSpy = vi.fn();
    origWindow = (globalThis as any).window;
    origNavigator = (globalThis as any).navigator;

    (globalThis as any).window = {
      matchMedia: () => ({
        get matches() {
          return mqlMatches;
        },
        addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => {
          mqlListeners.push(cb);
        },
        removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => {
          mqlListeners = mqlListeners.filter((l) => l !== cb);
        },
      }),
      addEventListener: (event: string, cb: () => void) => {
        if (event === "resize") resizeListeners.push(cb);
      },
      removeEventListener: (event: string, cb: () => void) => {
        if (event === "resize") {
          resizeListeners = resizeListeners.filter((l) => l !== cb);
        }
      },
      requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      }),
      cancelAnimationFrame: vi.fn(),
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { mediaDevices: { getUserMedia: getUserMediaSpy } },
    });
  });

  afterEach(() => {
    (globalThis as any).window = origWindow;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: origNavigator,
    });
  });

  it("never calls getUserMedia and reacts to subscribeLevel updates", () => {
    let listener: ((level: number) => void) | null = null;
    const unsub = vi.fn();
    const subscribeLevel = vi.fn((cb: (level: number) => void) => {
      listener = cb;
      return unsub;
    });

    const outerStyle: Record<string, string> = {};
    const innerStyle: Record<string, string> = {};
    const barStyle: Record<string, string> = {};

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <MemorizationListeningWave active subscribeLevel={subscribeLevel} />,
        {
          createNodeMock: (el) => {
            const className = (el.props as { className?: string })?.className;
            if (className?.includes("opacity-20")) {
              return { style: outerStyle, getClientRects: () => [{ width: 36 }] };
            }
            if (className?.includes("opacity-30")) {
              return { style: innerStyle, getClientRects: () => [{ width: 36 }] };
            }
            return { style: barStyle, getClientRects: () => [{ width: 36 }] };
          },
        },
      );
    });

    expect(getUserMediaSpy).not.toHaveBeenCalled();
    expect(subscribeLevel).toHaveBeenCalledTimes(1);

    act(() => {
      listener?.(0.9);
      const cb = rafCallbacks.shift();
      cb?.(1000);
    });
    expect(outerStyle.transform).toBeDefined();
    expect(outerStyle.transform).not.toBe("scale(1)");

    act(() => {
      renderer.unmount();
    });
    expect(unsub).toHaveBeenCalledTimes(1);
    expect((globalThis as any).window.cancelAnimationFrame).toHaveBeenCalled();
  });

  it("renders blocked state and skips subscription/rAF when hidden", () => {
    const subscribeLevel = vi.fn(() => vi.fn());
    let visible = false;

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <MemorizationListeningWave
          active
          blocked
          subscribeLevel={subscribeLevel}
        />,
        {
          createNodeMock: () => ({
            style: {},
            getClientRects: () => (visible ? [{ width: 36 }] : []),
          }),
        },
      );
    });

    expect(
      renderer.root.findByProps({
        "data-testid": "memorization-listening-wave",
      }).props["data-blocked"],
    ).toBe("true");
    expect(subscribeLevel).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(0);

    // Becoming visible on breakpoint resize attaches listener & animation loop.
    visible = true;
    act(() => {
      resizeListeners.forEach((cb) => cb());
    });
    expect(subscribeLevel).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.length).toBeGreaterThanOrEqual(1);

    act(() => {
      renderer.unmount();
    });
  });

  it("stops animating and resets inline transforms when prefers-reduced-motion enables mid-session", () => {
    const unsub = vi.fn();
    const subscribeLevel = vi.fn(() => unsub);
    const outerStyle: Record<string, string> = {};

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <MemorizationListeningWave active subscribeLevel={subscribeLevel} />,
        {
          createNodeMock: (el) => ({
            style: (el.props as { className?: string })?.className?.includes("opacity-20")
              ? outerStyle
              : {},
            getClientRects: () => [{ width: 36 }],
          }),
        },
      );
    });

    expect(subscribeLevel).toHaveBeenCalledTimes(1);

    act(() => {
      mqlMatches = true;
      mqlListeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    });

    expect(unsub).toHaveBeenCalledTimes(1);
    expect(outerStyle.transform).toBe("scale(1)");
    expect(outerStyle.opacity).toBe("0.2");

    act(() => {
      renderer.unmount();
    });
  });
});
