/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { MemorizationContextValue } from "@/app/contexts/MemorizationContext";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const mockStop = vi.fn().mockResolvedValue(undefined);
const mockCancelDownload = vi.fn();
const mockRequestStart = vi.fn();
const mockDismissError = vi.fn();
const mockRevealHint = vi.fn();
const mockToggleHideWords = vi.fn();
const mockCycleStrictness = vi.fn();
const mockSetStrictness = vi.fn();
const mockSwitchToFallbackEngine = vi.fn();
const mockOpenSessionSummary = vi.fn();

let mockMemorizationState: MemorizationContextValue;

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () => mockMemorizationState,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, unknown>) => {
    if (key === "strictnessAria" && values?.level !== undefined) {
      return `Memorization strictness: ${values.level}, tap to switch`;
    }
    return values?.percent !== undefined ? `Downloading... ${values.percent}%` : key;
  },
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("lucide-react", () => ({
  AlertCircle: (props: any) => <span data-icon="alert-circle" {...props} />,
  Eye: (props: any) => <span data-icon="eye" {...props} />,
  EyeOff: (props: any) => <span data-icon="eye-off" {...props} />,
  Lightbulb: (props: any) => <span data-icon="lightbulb" {...props} />,
  Loader2: (props: any) => <span data-icon="loader-2" {...props} />,
  Mic: (props: any) => <span data-icon="mic" {...props} />,
  RotateCcw: (props: any) => <span data-icon="rotate-ccw" {...props} />,
  SignalHigh: (props: any) => <span data-icon="signal-high" {...props} />,
  SignalLow: (props: any) => <span data-icon="signal-low" {...props} />,
  SignalMedium: (props: any) => <span data-icon="signal-medium" {...props} />,
  Square: (props: any) => <span data-icon="square" {...props} />,
  X: (props: any) => <span data-icon="x" {...props} />,
}));

import { MemorizationControlsBar } from "./MemorizationControlsBar";

function setState(overrides: Partial<MemorizationContextValue> = {}) {
  mockMemorizationState = {
    status: "listening",
    trackerState: null,
    downloadProgress: null,
    trackedPage: 2,
    prefetchPage: null,
    blockedError: null,
    error: null,
    isModelCached: true,
    consentOpen: false,
    setConsentOpen: vi.fn(),
    hideWords: true,
    toggleHideWords: mockToggleHideWords,
    strictness: "easy",
    setStrictness: mockSetStrictness,
    cycleStrictness: mockCycleStrictness,
    scope: "free",
    setScope: vi.fn(),
    modelTier: "auto",
    resolvedModelTier: "lite",
    setModelTier: vi.fn(),
    requestStart: mockRequestStart,
    confirmDownloadAndStart: vi.fn(),
    dismissError: mockDismissError,
    stop: mockStop,
    cancelDownload: mockCancelDownload,
    revealHint: mockRevealHint,
    prewarmOnIntent: vi.fn(),
    clearCache: vi.fn().mockResolvedValue(undefined),
    mistakeCounts: { major: 0, tajweed: 0 },
    latestMistake: null,
    sessionSummary: null,
    fallbackAvailable: false,
    sharingAvailable: false,
    sharingAvailability: "unknown",
    sharingOn: false,
    engine: "tilawa",
    activeEngine: "tilawa",
    setEngine: vi.fn(),
    switchToFallbackEngine: mockSwitchToFallbackEngine,
    openSessionSummary: mockOpenSessionSummary,
    dismissSessionSummary: vi.fn(),
    setSharing: vi.fn().mockResolvedValue(undefined),
    deleteSharedRecordings: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("MemorizationControlsBar", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    setState();
  });

  it("renders percent progress and Cancel while downloading", () => {
    setState({
      status: "downloading",
      downloadProgress: {
        stage: "model",
        loaded: 42,
        total: 100,
        fraction: 0.42,
        fromCache: false,
      },
    });

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });

    const allParagraphs = renderer.root.findAllByType("p");
    expect(allParagraphs.map((p) => p.children.join(""))).toContain(
      "Downloading... 42%",
    );

    const cancelBtn = renderer.root.findByProps({
      "data-testid": "memorization-cancel-button",
    });
    cancelBtn.props.onClick();
    expect(mockCancelDownload).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.unmount();
    });
  });

  it("shows Hint while hiding words, omits visible Listening text, and hides Hint in Show mode", () => {
    setState({ status: "listening", hideWords: true, blockedError: null });

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });

    // Normal listening uses dot-only UI; "Listening" text stays sr-only.
    expect(renderer.root.findAllByType("p")).toHaveLength(0);
    expect(
      renderer.root.findAllByProps({ "data-testid": "memorization-hint-button" }),
    ).toHaveLength(1);
    const visBtn = renderer.root.findByProps({
      "data-testid": "memorization-visibility-toggle",
    });
    expect(visBtn.props["aria-pressed"]).toBe(false);
    visBtn.props.onClick();
    expect(mockToggleHideWords).toHaveBeenCalledTimes(1);

    // Toggling to Show mode (hideWords = false) hides Hint while keeping Stop + toggle.
    setState({ status: "listening", hideWords: false, blockedError: null });
    act(() => {
      renderer.update(<MemorizationControlsBar />);
    });
    expect(
      renderer.root.findAllByProps({ "data-testid": "memorization-hint-button" }),
    ).toHaveLength(0);
    expect(
      renderer.root.findByProps({
        "data-testid": "memorization-visibility-toggle",
      }).props["aria-pressed"],
    ).toBe(true);
    expect(
      renderer.root.findAllByProps({ "data-testid": "memorization-stop-button" }),
    ).toHaveLength(1);

    act(() => {
      renderer.unmount();
    });
  });

  it("renders quick strictness toggle while listening and cycles level on click", () => {
    setState({ status: "listening", strictness: "easy" });

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });

    const strictBtn = renderer.root.findByProps({
      "data-testid": "memorization-strictness-button",
    });
    expect(strictBtn.props["data-strictness"]).toBe("easy");
    expect(strictBtn.props["aria-label"]).toBe(
      "Memorization strictness: Easy, tap to switch",
    );
    strictBtn.props.onClick();
    expect(mockCycleStrictness).toHaveBeenCalledTimes(1);

    setState({ status: "listening", strictness: "strict" });
    act(() => {
      renderer.update(<MemorizationControlsBar />);
    });
    expect(
      renderer.root.findByProps({
        "data-testid": "memorization-strictness-button",
      }).props["data-strictness"],
    ).toBe("strict");

    act(() => {
      renderer.unmount();
    });
  });

  it("uses icons-only controls and a calm neutral Stop button during listening (ADR 0083)", () => {
    setState({ status: "listening", hideWords: true, blockedError: null });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });

    const stopBtn = renderer.root.findByProps({
      "data-testid": "memorization-stop-button",
    });
    expect(stopBtn.props.className).toContain("fq-chrome-btn");
    expect(stopBtn.props.className).not.toContain("destructive");
    expect(stopBtn.children.every((c) => typeof c !== "string")).toBe(true);

    const hintBtn = renderer.root.findByProps({
      "data-testid": "memorization-hint-button",
    });
    expect(hintBtn.children.every((c) => typeof c !== "string")).toBe(true);
    expect(
      renderer.root.findAll(
        (node) => typeof node.props.className === "string" && node.props.className.includes("fq-recitation-mem-label"),
      ),
    ).toHaveLength(0);

    act(() => {
      renderer.unmount();
    });
  });


  it("shows the split mistake counter without any floating toast and opens the mistakes modal on click", () => {
    const mistake = {
      id: "m-tajweed",
      errorClass: "tajweed_ikhfa" as const,
      location: "2:4:3",
      ref: { surah: 2, ayah: 4, word: 3 },
      expected: "أَنْعَمْتَ",
      confidence: 0.8,
      severity: "tajweed" as const,
      detail: { ruleKey: "ikhfa" },
    };
    setState({
      status: "listening",
      mistakeCounts: { major: 2, tajweed: 1 },
      latestMistake: mistake,
    });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });

    const counter = renderer.root.findByProps({
      "data-testid": "memorization-error-counter",
    });
    const counterText = counter
      .findAllByType("span")
      .map((span) => span.children.join(""))
      .join(" ");
    expect(counterText).toContain("2");
    expect(counterText).toContain("1");
    expect(counter.props["aria-label"]).toBe("errorCounterAria");

    // Floating toast over the mushaf is intentionally absent.
    expect(
      renderer.root.findAllByProps({
        "data-testid": "memorization-live-toast",
      }),
    ).toHaveLength(0);

    act(() => {
      counter.props.onClick();
    });
    expect(mockOpenSessionSummary).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.unmount();
    });
  });

  it("shows connection-specific error copy, one-tap fallback action, retry, and dismiss", () => {
    setState({
      status: "error",
      error: {
        code: "needs-connection",
        message: "connect",
        needs: "lease",
      },
      fallbackAvailable: true,
    });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });
    const paragraphs = renderer.root
      .findAllByType("p")
      .map((p) => p.children.join(""));
    expect(paragraphs).toContain("An active connection is needed to renew the Tajweed engine lease.");
    const fallback = renderer.root.findByProps({
      "data-testid": "memorization-fallback-button",
    });
    act(() => {
      fallback.props.onClick();
    });
    expect(mockSwitchToFallbackEngine).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.root
        .findByProps({ "data-testid": "memorization-retry-button" })
        .props.onClick();
      renderer.root.findByProps({ "aria-label": "Dismiss" }).props.onClick();
    });
    expect(mockRequestStart).toHaveBeenCalledTimes(1);
    expect(mockDismissError).toHaveBeenCalledTimes(1);

    // Fallback CTA is hidden when no offline fallback can run.
    setState({
      status: "error",
      error: { code: "needs-connection", message: "connect", needs: "lease" },
      fallbackAvailable: false,
    });
    act(() => {
      renderer.update(<MemorizationControlsBar />);
    });
    expect(
      renderer.root.findAllByProps({
        "data-testid": "memorization-fallback-button",
      }),
    ).toHaveLength(0);

    act(() => {
      renderer.unmount();
    });
  });

  it("renders spinning loader indicators while warming up until listening begins", () => {
    setState({ status: "warming-up" });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });
    const loaders = renderer.root.findAllByProps({ "data-icon": "loader-2" });
    expect(loaders).toHaveLength(2);
    expect(loaders[0].props.className).toContain("animate-spin");
    expect(loaders[0].props.className).toContain("motion-reduce:animate-none");
    expect(
      renderer.root.findByProps({ "data-testid": "memorization-cancel-button" }),
    ).toBeDefined();
    act(() => {
      renderer.unmount();
    });
  });

  it("renders circular reactive listening waves in a flat flex row during listening", () => {
    setState({
      status: "listening",
      hideWords: true,
      blockedError: null,
      strictness: "strict",
    });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationControlsBar />);
    });

    const waves = renderer.root.findAllByProps({
      "data-testid": "memorization-listening-wave",
    });
    expect(waves.length).toBeGreaterThanOrEqual(1);
    expect(waves.every((w) => w.props["data-blocked"] === "false")).toBe(true);

    // Desktop lead indicator stays hidden on mobile (<1367px).
    const railLead = renderer.root.find(
      (node) =>
        typeof node.props.className === "string" &&
        node.props.className.includes("fq-rail-lead"),
    );
    expect(railLead.props.className).toContain("hidden");

    // Transport and utilities flatten via `contents` so controls share one justify-between flex row.
    const railTransport = renderer.root.find(
      (node) =>
        typeof node.props.className === "string" &&
        node.props.className.includes("fq-rail-transport"),
    );
    const railUtils = renderer.root.find(
      (node) =>
        typeof node.props.className === "string" &&
        node.props.className.includes("fq-rail-utils"),
    );
    expect(railTransport.props.className).toContain("contents");
    expect(railUtils.props.className).toContain("contents");

    // Active strictness button uses subtle tonal border/tint rather than heavy solid fill.
    const strictBtn = renderer.root.findByProps({
      "data-testid": "memorization-strictness-button",
    });
    expect(strictBtn.props.className).not.toContain("fq-chrome-tonal-active");

    act(() => {
      renderer.unmount();
    });
  });
});
