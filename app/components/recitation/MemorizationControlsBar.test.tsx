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
});
