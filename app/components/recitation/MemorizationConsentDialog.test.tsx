/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { MemorizationContextValue } from "@/app/contexts/MemorizationContext";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const mockSetConsentOpen = vi.fn();
const mockConfirmDownloadAndStart = vi.fn();
const mockSetModelTier = vi.fn();

let mockMemorizationState: MemorizationContextValue;

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () => mockMemorizationState,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, unknown>) => {
    if (key === "consentDescriptionSize") {
      return `A one-time on-device voice model (~${values?.size} MB) will be downloaded.`;
    }
    if (key === "consentTierSizeMb") {
      return `~${values?.size} MB`;
    }
    if (key === "consentDescriptionTajweedformerSize") {
      return `A one-time on-device TajweedFormer model (~${values?.size} MB) will be downloaded.`;
    }
    return key;
  },
}));

vi.mock("@/app/hooks/use-close-on-back-gesture", () => ({
  useCloseOnBackGesture: vi.fn(),
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => (open ? <div data-testid="dialog-root">{children}</div> : null),
  DialogContent: ({ children }: any) => <div data-testid="dialog-content">{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
}));

vi.mock("lucide-react", () => ({
  Download: (props: any) => <span data-icon="download" {...props} />,
  ExternalLink: (props: any) => <span data-icon="external-link" {...props} />,
  Info: (props: any) => <span data-icon="info" {...props} />,
  Mic: (props: any) => <span data-icon="mic" {...props} />,
}));

import { MemorizationConsentDialog } from "./MemorizationConsentDialog";

function setState(overrides: Partial<MemorizationContextValue> = {}) {
  mockMemorizationState = {
    status: "idle",
    trackerState: null,
    downloadProgress: null,
    trackedPage: null,
    prefetchPage: null,
    blockedError: null,
    error: null,
    isModelCached: false,
    consentOpen: true,
    setConsentOpen: mockSetConsentOpen,
    hideWords: true,
    toggleHideWords: vi.fn(),
    strictness: "easy",
    setStrictness: vi.fn(),
    cycleStrictness: vi.fn(),
    scope: "free",
    setScope: vi.fn(),
    modelTier: "auto",
    resolvedModelTier: "lite",
    setModelTier: mockSetModelTier,
    requestStart: vi.fn(),
    confirmDownloadAndStart: mockConfirmDownloadAndStart,
    dismissError: vi.fn(),
    stop: vi.fn().mockResolvedValue(undefined),
    cancelDownload: vi.fn(),
    revealHint: vi.fn(),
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
    switchToFallbackEngine: vi.fn(),
    dismissSessionSummary: vi.fn(),
    setSharing: vi.fn().mockResolvedValue(undefined),
    deleteSharedRecordings: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("MemorizationConsentDialog", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    setState();
  });

  it("renders AI disclaimer, CC BY 4.0 attribution link, and triggers confirmDownloadAndStart on Download", () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationConsentDialog />);
    });

    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("AI");
    expect(text).toContain("tajweed");
    expect(text).toContain("CC BY 4.0");

    const link = renderer.root.findByType("a");
    expect(link.props.href).toBe("https://tilawa.dev");

    const confirmBtn = renderer.root.findByProps({
      "data-testid": "memorization-consent-confirm",
    });
    act(() => {
      confirmBtn.props.onClick();
    });
    expect(mockConfirmDownloadAndStart).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.unmount();
    });
  });

  it("closes when Cancel is clicked and renders nothing while closed", () => {
    setState({ consentOpen: false });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationConsentDialog />);
    });
    expect(renderer.toJSON()).toBeNull();

    setState({ consentOpen: true });
    act(() => {
      renderer.update(<MemorizationConsentDialog />);
    });
    const cancelBtn = renderer.root.findByProps({
      "data-testid": "memorization-consent-cancel",
    });
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn!.props.onClick();
    });
    expect(mockSetConsentOpen).toHaveBeenCalledWith(false);

    act(() => {
      renderer.unmount();
    });
  });

  it("shows 68 MB in consent description when resolvedModelTier is full and lets user switch tiers at download time", () => {
    setState({ resolvedModelTier: "full", modelTier: "full" });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationConsentDialog />);
    });
    expect(JSON.stringify(renderer.toJSON())).toContain("~68 MB");
    expect(JSON.stringify(renderer.toJSON())).toContain("~25 MB");

    const liteBtn = renderer.root.findByProps({
      "data-testid": "memorization-consent-tier-lite",
    });
    const fullBtn = renderer.root.findByProps({
      "data-testid": "memorization-consent-tier-full",
    });
    expect(liteBtn.props["aria-pressed"]).toBe(false);
    expect(fullBtn.props["aria-pressed"]).toBe(true);

    act(() => {
      liteBtn.props.onClick();
    });
    expect(mockSetModelTier).toHaveBeenCalledWith("lite");

    act(() => {
      fullBtn.props.onClick();
    });
    expect(mockSetModelTier).toHaveBeenCalledWith("full");

    act(() => {
      renderer.unmount();
    });
  });


  it("shows TajweedFormer size/disclaimer/Quran Lab attribution and omits the Tilawa tier picker", () => {
    setState({
      engine: "tajweedformer",
      activeEngine: "tajweedformer",
      resolvedModelTier: "full",
      modelTier: "full",
    });
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<MemorizationConsentDialog />);
    });

    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("TajweedFormer model (~56 MB)");
    expect(text).toContain("Tajweed feedback uses AI");
    expect(text).toContain("Quran Lab TajweedFormer (NPL-1.3)");
    expect(text).not.toContain("~68 MB");
    expect(
      renderer.root.findAllByProps({
        "data-testid": "memorization-consent-tier-lite",
      }),
    ).toHaveLength(0);
    expect(
      renderer.root.findAllByProps({
        "data-testid": "memorization-consent-tier-full",
      }),
    ).toHaveLength(0);

    const link = renderer.root.findByType("a");
    expect(link.props.href).toBe("https://quranlab.ai");

    act(() => {
      renderer.root
        .findByProps({ "data-testid": "memorization-consent-confirm" })
        .props.onClick();
    });
    expect(mockConfirmDownloadAndStart).toHaveBeenCalledTimes(1);

    act(() => {
      renderer.unmount();
    });
  });
});
