import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { create, act } from "react-test-renderer";
import { NativeShellSync } from "./NativeShellSync";
import { SYSTEM_BAR_COLORS } from "@/app/utils/platform";

let mockPathname = "/ar";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

describe("NativeShellSync", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

  const stubEnv = (opts: { native: boolean; theme?: string }) => {
    const toNative = vi.fn();
    const meta = { setAttribute: vi.fn() };
    const themeClass = `theme-${opts.theme ?? "gold"}`;
    Object.defineProperty(globalThis, "window", {
      value: {
        matchMedia: vi.fn(() => ({ matches: false })),
        ...(opts.native
          ? {
              Capacitor: {
                isNativePlatform: () => true,
                toNative,
              },
            }
          : {}),
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: {
          classList: { contains: (c: string) => c === themeClass },
        },
        querySelector: vi.fn(() => meta),
      },
      writable: true,
      configurable: true,
    });
    return { toNative, meta };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockPathname = "/ar";
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalWindow) {
      Object.defineProperty(globalThis, "window", originalWindow);
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
    if (originalDocument) {
      Object.defineProperty(globalThis, "document", originalDocument);
    } else {
      delete (globalThis as Record<string, unknown>).document;
    }
  });

  it("syncs chrome system bars and hides native splash on non-reader routes", async () => {
    const { toNative, meta } = stubEnv({ native: true, theme: "gold" });
    let renderer: ReturnType<typeof create> | undefined;

    await act(async () => {
      renderer = create(<NativeShellSync />);
    });

    expect(meta.setAttribute).toHaveBeenCalledWith(
      "content",
      SYSTEM_BAR_COLORS.gold.chrome,
    );
    expect(toNative).toHaveBeenCalledWith(
      "StatusBarToggle",
      "applyTheme",
      {
        theme: "gold",
        surface: "chrome",
        color: SYSTEM_BAR_COLORS.gold.chrome,
        lightBars: true,
      },
      null,
    );
    expect(toNative).toHaveBeenCalledWith(
      "SplashScreen",
      "hide",
      { fadeOutDuration: 250 },
      null,
    );
    renderer?.unmount();
  });

  it("skips immediate chrome sync and splash hide on reader routes, then fires 5s safety timer", async () => {
    mockPathname = "/ar/pages/42";
    const { toNative, meta } = stubEnv({ native: true, theme: "dark" });
    let renderer: ReturnType<typeof create> | undefined;

    await act(async () => {
      renderer = create(<NativeShellSync />);
    });

    expect(meta.setAttribute).not.toHaveBeenCalled();
    expect(toNative).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });

    expect(toNative).toHaveBeenCalledWith(
      "SplashScreen",
      "hide",
      { fadeOutDuration: 0 },
      null,
    );
    renderer?.unmount();
  });

  it("syncs meta theme-color on non-reader routes in a plain browser without calling SplashScreen", async () => {
    mockPathname = "/en/plans";
    const { toNative, meta } = stubEnv({ native: false, theme: "light" });
    let renderer: ReturnType<typeof create> | undefined;

    await act(async () => {
      renderer = create(<NativeShellSync />);
    });

    expect(meta.setAttribute).toHaveBeenCalledWith(
      "content",
      SYSTEM_BAR_COLORS.light.chrome,
    );
    expect(toNative).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });

    expect(toNative).not.toHaveBeenCalled();
    renderer?.unmount();
  });
});
