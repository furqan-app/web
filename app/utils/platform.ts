// Single shared source of truth for platform/display-mode checks — every
// offline surface, the app-launch redirect, and the Android back-exit guard
// must import from here rather than re-deriving detection independently (see
// DECISIONS.md, "PWA & Offline Quran Page Caching").
import type { MouseEvent } from "react";

export const isStandaloneDisplayMode = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  // The manifest's `display` is "fullscreen" (status-bar hiding, see
  // feature-pwa-fullscreen-focus-mode.md) — platforms that honor it report
  // this mode instead of "standalone", so both must be checked (ADR 0014
  // Addendum 3).
  window.matchMedia("(display-mode: fullscreen)").matches ||
  // iOS Safari has no `display-mode: standalone` media query support.
  (navigator as unknown as { standalone?: boolean }).standalone === true ||
  // Capacitor native shell (ADR 0072): the hosted shell runs the same app at
  // HTTPS inside a WebView, where no display-mode query ever matches — treat
  // the shell as standalone so every PWA-gated surface (first-run gate,
  // precache, downloads, back guards, guest marking) stays reachable there.
  isNativePlatform();

// Capacitor native-shell detection (ADR 0072, plan mobile-app-capacitor).
// Duck-typed on purpose: the web build carries no @capacitor/core dependency,
// and the bridge object only exists inside the shell's WebView.
export const isNativePlatform = () =>
  typeof window !== "undefined" &&
  (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }
  ).Capacitor?.isNativePlatform?.() === true;

// Used to scope the back-exit guard to Android — iOS has no back
// button/gesture to trap, and `window.close()` has no effect there (ADR 0040).
export const isAndroid = () => /Android/i.test(navigator.userAgent);

// SPIKE (#766): status-bar toggle for the Capacitor shell's reader focus mode.
// Calls the hand-rolled StatusBarToggle plugin through the injected bridge
// (no `@capacitor/core` dependency — same duck-typed pattern as
// `isNativePlatform` above; `toNative` with a null callback is safe, the
// bridge guards it). No-ops everywhere else (plain tabs, PWA, iOS) and on any
// bridge failure, so a missing/unreachable bridge can never break the reader:
// the bar simply stays shown, which is today's behavior.
export type ShellTheme = "light" | "dark" | "gold";
export type SystemBarSurface = "chrome" | "paper";

// Exact hex mirrors of each theme's `--chrome` and `--mushaf-paper` tokens in
// app/globals.css (ADR 0083). Keep in sync with app/layout.tsx's pre-paint
// script and android/.../StatusBarTogglePlugin.java.
export const SYSTEM_BAR_COLORS: Record<
  ShellTheme,
  Record<SystemBarSurface, string>
> = {
  light: { chrome: "#E7EBF0", paper: "#F6F7F8" },
  gold: { chrome: "#E8DCC6", paper: "#F2E8D5" },
  dark: { chrome: "#101318", paper: "#15191F" },
};

// Track the last requested system-bar surface so a mid-session theme switch
// preserves whether reader chrome is currently shown ("chrome") or hidden ("paper").
let activeSystemBarSurface: SystemBarSurface = "chrome";

// Read from the document classes (set pre-paint by layout.tsx, kept current by
// useTheme) rather than a subscription — the caller needs the value at call
// time only, and this stays correct even where no theme context is mounted.
const readShellTheme = (): ShellTheme => {
  if (typeof document === "undefined") return "dark";
  const classes = document.documentElement.classList;
  if (classes.contains("theme-gold")) return "gold";
  if (classes.contains("theme-dark")) return "dark";
  return "light";
};

export const syncMetaThemeColor = (
  explicitTheme?: ShellTheme,
  explicitSurface?: SystemBarSurface,
): void => {
  if (typeof document === "undefined") return;
  const theme = explicitTheme ?? readShellTheme();
  const surface = explicitSurface ?? activeSystemBarSurface;
  const color = SYSTEM_BAR_COLORS[theme][surface];
  let meta = document.querySelector?.<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (!meta && document.head?.appendChild) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  if (meta) {
    meta.setAttribute("content", color);
  }
};

const getCapacitorBridge = () => {
  if (typeof window === "undefined" || !isNativePlatform()) return null;
  return (
    window as unknown as {
      Capacitor?: {
        toNative?: (
          plugin: string,
          method: string,
          options: object,
          callback: null,
        ) => unknown;
      };
    }
  ).Capacitor;
};

const SPLASH_FADE_OUT_MS = 250;

// Dismisses the Capacitor SplashScreen plugin (configured with
// `launchAutoHide: false` in capacitor.config.ts, #858). Duck-typed through
// `toNative` like StatusBarToggle — no `@capacitor/core` dependency in the web
// bundle, silent no-op outside the native shell or on any bridge failure.
export const hideNativeSplash = (instant = false): void => {
  if (!isNativePlatform()) return;
  const reduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  const fadeOutDuration = instant || reduceMotion ? 0 : SPLASH_FADE_OUT_MS;
  const bridge = getCapacitorBridge();
  try {
    bridge?.toNative?.("SplashScreen", "hide", { fadeOutDuration }, null);
  } catch {
    // Native call failed — never block rendering.
  }
};

export const setStatusBarVisible = (visible: boolean): void => {
  const theme = readShellTheme();
  const surface: SystemBarSurface = visible ? "chrome" : "paper";
  const color = SYSTEM_BAR_COLORS[theme][surface];
  const lightBars = theme !== "dark";
  activeSystemBarSurface = surface;
  syncMetaThemeColor(theme, surface);
  const bridge = getCapacitorBridge();
  try {
    bridge?.toNative?.(
      "StatusBarToggle",
      visible ? "show" : "hide",
      { theme, surface, color, lightBars },
      null,
    );
  } catch {
    // Native call failed — reader keeps working with the bar shown.
  }
};

// Theme-only sync for mid-session theme switches (no visibility change).
// Called from useTheme's setter, NativeShellSync on non-reader routes, and
// SettingsSidebar when opened.
export const syncShellTheme = (
  explicitTheme?: ShellTheme,
  explicitSurface?: SystemBarSurface,
): void => {
  const theme = explicitTheme ?? readShellTheme();
  const surface = explicitSurface ?? activeSystemBarSurface;
  const color = SYSTEM_BAR_COLORS[theme][surface];
  const lightBars = theme !== "dark";
  if (explicitSurface) {
    activeSystemBarSurface = explicitSurface;
  }
  syncMetaThemeColor(theme, surface);
  const bridge = getCapacitorBridge();
  try {
    bridge?.toNative?.(
      "StatusBarToggle",
      "applyTheme",
      { theme, surface, color, lightBars },
      null,
    );
  } catch {
    // Native call failed — web theme still applies; only the shell bands lag.
  }
};

// Offline route coverage (ADR 0014 Addendum 10, #591): in-app taps are RSC
// soft-navs, which fail for a never-visited page with no connection. When
// offline, prevent the soft nav and hard-navigate so the service worker serves
// the precached shell instead of error.tsx + a Sentry report. Returns true
// when it took over (the caller runs its online-only cleanup otherwise).
// Grant links must never pass through here — they stay online-only soft nav.
export const hardNavigateIfOffline = (
  e: MouseEvent<Element>,
  href: string,
): boolean => {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    e.preventDefault();
    window.location.assign(href);
    return true;
  }
  return false;
};
