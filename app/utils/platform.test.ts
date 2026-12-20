import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  isNativePlatform,
  isStandaloneDisplayMode,
  isAndroid,
  setStatusBarVisible,
  syncShellTheme,
  syncMetaThemeColor,
  hideNativeSplash,
  SYSTEM_BAR_COLORS,
} from "./platform";

let originalWindowDescriptor: PropertyDescriptor | undefined;
let originalNavigatorDescriptor: PropertyDescriptor | undefined;
let originalDocumentDescriptor: PropertyDescriptor | undefined;

const stubBrowser = (opts: {
  standaloneMedia?: boolean;
  fullscreenMedia?: boolean;
  reduceMotion?: boolean;
  iosStandalone?: boolean;
  capacitorNative?: boolean;
  toNative?: (...args: unknown[]) => unknown;
  userAgent?: string;
}) => {
  const matchMedia = vi.fn((query: string) => ({
    matches:
      (query.includes("standalone") && (opts.standaloneMedia ?? false)) ||
      (query.includes("fullscreen") && (opts.fullscreenMedia ?? false)) ||
      (query.includes("prefers-reduced-motion") && (opts.reduceMotion ?? false)),
  }));
  Object.defineProperty(globalThis, "window", {
    value: {
      matchMedia,
      ...(opts.capacitorNative === undefined
        ? {}
        : {
            Capacitor: {
              ...(opts.capacitorNative ? { isNativePlatform: () => true } : {}),
              ...(opts.toNative ? { toNative: opts.toNative } : {}),
            },
          }),
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: {
      userAgent: opts.userAgent ?? "Mozilla/5.0",
      ...(opts.iosStandalone === undefined ? {} : { standalone: opts.iosStandalone }),
    },
    writable: true,
    configurable: true,
  });
};

beforeEach(() => {
  originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
});

afterEach(() => {
  // Restore descriptors exactly (or delete what was originally absent) so no
  // test-global pollution leaks between files in the same worker.
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, "window", originalWindowDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>).window;
  }
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>).navigator;
  }
  if (originalDocumentDescriptor) {
    Object.defineProperty(globalThis, "document", originalDocumentDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>).document;
  }
  // Reset module-level activeSystemBarSurface between tests so assertions are order-independent.
  syncShellTheme("light", "chrome");
});

describe("isNativePlatform", () => {
  it("is false in a plain browser tab (no Capacitor bridge)", () => {
    stubBrowser({});
    expect(isNativePlatform()).toBe(false);
  });

  it("is true inside the Capacitor shell", () => {
    stubBrowser({ capacitorNative: true });
    expect(isNativePlatform()).toBe(true);
  });

  it("is false when the bridge exists but reports non-native", () => {
    stubBrowser({ capacitorNative: false });
    expect(isNativePlatform()).toBe(false);
  });
});

describe("isStandaloneDisplayMode", () => {
  it("treats the Capacitor shell as standalone even with no display-mode match", () => {
    stubBrowser({ capacitorNative: true });
    expect(isStandaloneDisplayMode()).toBe(true);
  });

  it("stays false in a regular browser tab", () => {
    stubBrowser({});
    expect(isStandaloneDisplayMode()).toBe(false);
  });

  it("preserves the existing standalone/fullscreen/iOS signals", () => {
    stubBrowser({ standaloneMedia: true });
    expect(isStandaloneDisplayMode()).toBe(true);
    stubBrowser({ fullscreenMedia: true });
    expect(isStandaloneDisplayMode()).toBe(true);
    stubBrowser({ iosStandalone: true });
    expect(isStandaloneDisplayMode()).toBe(true);
  });
});

describe("isAndroid", () => {
  it("matches Android user agents only", () => {
    stubBrowser({ userAgent: "Mozilla/5.0 (Linux; Android 14)" });
    expect(isAndroid()).toBe(true);
    stubBrowser({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" });
    expect(isAndroid()).toBe(false);
  });
});

describe("setStatusBarVisible", () => {
  const stubTheme = (name: string) => {
    const meta = { setAttribute: vi.fn() };
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: { classList: { contains: (c: string) => c === `theme-${name}` } },
        querySelector: vi.fn(() => meta),
      },
      writable: true,
      configurable: true,
    });
    return meta;
  };

  it("calls the native hide method with paper surface and syncs meta theme-color when overlay hides", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative });
    const meta = stubTheme("dark");
    setStatusBarVisible(false);
    expect(toNative).toHaveBeenCalledWith(
      "StatusBarToggle",
      "hide",
      {
        theme: "dark",
        surface: "paper",
        color: SYSTEM_BAR_COLORS.dark.paper,
        lightBars: false,
      },
      null,
    );
    expect(meta.setAttribute).toHaveBeenCalledWith("content", SYSTEM_BAR_COLORS.dark.paper);
  });

  it("calls the native show method with chrome surface and syncs meta theme-color when overlay reveals", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative });
    const meta = stubTheme("gold");
    setStatusBarVisible(true);
    expect(toNative).toHaveBeenCalledWith(
      "StatusBarToggle",
      "show",
      {
        theme: "gold",
        surface: "chrome",
        color: SYSTEM_BAR_COLORS.gold.chrome,
        lightBars: true,
      },
      null,
    );
    expect(meta.setAttribute).toHaveBeenCalledWith("content", SYSTEM_BAR_COLORS.gold.chrome);
  });

  it("is a silent no-op in a plain browser tab for native calls while still syncing meta theme-color", () => {
    stubBrowser({});
    const meta = stubTheme("light");
    expect(() => setStatusBarVisible(false)).not.toThrow();
    expect(meta.setAttribute).toHaveBeenCalledWith("content", SYSTEM_BAR_COLORS.light.paper);
    setStatusBarVisible(true);
    expect(meta.setAttribute).toHaveBeenCalledWith("content", SYSTEM_BAR_COLORS.light.chrome);
  });

  it("is a silent no-op when the bridge has no callable surface", () => {
    stubBrowser({ capacitorNative: true });
    stubTheme("dark");
    expect(() => setStatusBarVisible(false)).not.toThrow();
    setStatusBarVisible(true);
  });
});

describe("syncShellTheme", () => {
  it("sends the current document theme and active surface to the native shell", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative });
    const meta = { setAttribute: vi.fn() };
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: { classList: { contains: (c: string) => c === "theme-light" } },
        querySelector: vi.fn(() => meta),
      },
      writable: true,
      configurable: true,
    });
    syncShellTheme(undefined, "chrome");
    expect(toNative).toHaveBeenCalledWith(
      "StatusBarToggle",
      "applyTheme",
      {
        theme: "light",
        surface: "chrome",
        color: SYSTEM_BAR_COLORS.light.chrome,
        lightBars: true,
      },
      null,
    );
    expect(meta.setAttribute).toHaveBeenCalledWith("content", SYSTEM_BAR_COLORS.light.chrome);
  });

  it("sends an explicit theme when provided and preserves paper surface if overlay is hidden", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative });
    const meta = { setAttribute: vi.fn() };
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: { classList: { contains: (c: string) => c === "theme-light" } },
        querySelector: vi.fn(() => meta),
      },
      writable: true,
      configurable: true,
    });
    setStatusBarVisible(false);
    toNative.mockClear();
    syncShellTheme("gold");
    expect(toNative).toHaveBeenCalledWith(
      "StatusBarToggle",
      "applyTheme",
      {
        theme: "gold",
        surface: "paper",
        color: SYSTEM_BAR_COLORS.gold.paper,
        lightBars: true,
      },
      null,
    );
    expect(meta.setAttribute).toHaveBeenCalledWith("content", SYSTEM_BAR_COLORS.gold.paper);
    // Restore default chrome surface for subsequent tests
    setStatusBarVisible(true);
  });

  it("syncMetaThemeColor updates meta theme-color directly across themes", () => {
    const meta = { setAttribute: vi.fn() };
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: { classList: { contains: () => false } },
        querySelector: vi.fn(() => meta),
      },
      writable: true,
      configurable: true,
    });
    syncMetaThemeColor("dark", "chrome");
    expect(meta.setAttribute).toHaveBeenCalledWith("content", "#101318");
    syncMetaThemeColor("gold", "chrome");
    expect(meta.setAttribute).toHaveBeenCalledWith("content", "#E8DCC6");
    syncMetaThemeColor("light", "chrome");
    expect(meta.setAttribute).toHaveBeenCalledWith("content", "#E7EBF0");
  });

  it("is a silent no-op outside the shell", () => {
    stubBrowser({});
    expect(() => syncShellTheme()).not.toThrow();
  });
});

describe("hideNativeSplash", () => {
  it("calls SplashScreen.hide with fadeOutDuration 250 on native shell", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative });
    hideNativeSplash();
    expect(toNative).toHaveBeenCalledWith(
      "SplashScreen",
      "hide",
      { fadeOutDuration: 250 },
      null,
    );
  });

  it("calls SplashScreen.hide with fadeOutDuration 0 when instant is true", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative });
    hideNativeSplash(true);
    expect(toNative).toHaveBeenCalledWith(
      "SplashScreen",
      "hide",
      { fadeOutDuration: 0 },
      null,
    );
  });

  it("calls SplashScreen.hide with fadeOutDuration 0 under prefers-reduced-motion", () => {
    const toNative = vi.fn();
    stubBrowser({ capacitorNative: true, toNative, reduceMotion: true });
    hideNativeSplash(false);
    expect(toNative).toHaveBeenCalledWith(
      "SplashScreen",
      "hide",
      { fadeOutDuration: 0 },
      null,
    );
  });

  it("is a silent no-op in a plain browser tab", () => {
    const toNative = vi.fn();
    stubBrowser({ toNative });
    expect(() => hideNativeSplash()).not.toThrow();
    expect(toNative).not.toHaveBeenCalled();
  });
});
