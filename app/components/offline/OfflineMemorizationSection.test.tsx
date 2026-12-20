/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const mockClearCache = vi.fn();
const mockSetStrictness = vi.fn();
const mockSetScope = vi.fn();
const mockSetModelTier = vi.fn();
const mockSetEngine = vi.fn();
const mockRefreshSharing = vi.fn();
const mockSetSharing = vi.fn();
const mockDeleteSharedRecordings = vi.fn();
let mockEngine: "tajweedformer" | "tilawa" = "tilawa";
let mockActiveEngine: "tajweedformer" | "tilawa" = "tilawa";
let mockTajweedFormerAvailable = true;
let mockSharingAvailable = false;
let mockSharingAvailability:
  | "unknown"
  | "available"
  | "unavailable"
  | "error" = "unknown";
let mockSharingOn = false;
let mockIsModelCached = true;
let mockStatus: "idle" | "listening" = "idle";
let mockStrictness: "easy" | "medium" | "strict" = "easy";
let mockScope: "free" | "page" = "free";
let mockModelTier: "auto" | "lite" | "full" = "auto";
let mockResolvedModelTier: "lite" | "full" = "lite";

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () => ({
    isModelCached: mockIsModelCached,
    status: mockStatus,
    strictness: mockStrictness,
    setStrictness: mockSetStrictness,
    scope: mockScope,
    setScope: mockSetScope,
    modelTier: mockModelTier,
    resolvedModelTier: mockResolvedModelTier,
    setModelTier: mockSetModelTier,
    engine: mockEngine,
    activeEngine: mockActiveEngine,
    tajweedFormerAvailable: mockTajweedFormerAvailable,
    setEngine: mockSetEngine,
    sharingAvailable: mockSharingAvailable,
    sharingAvailability: mockSharingAvailability,
    sharingOn: mockSharingOn,
    refreshSharing: mockRefreshSharing,
    setSharing: mockSetSharing,
    deleteSharedRecordings: mockDeleteSharedRecordings,
    clearCache: mockClearCache,
  }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, unknown>) => {
    if (key === "modelTierLite") return `Lite (${values?.size} MB)`;
    if (key === "modelTierFull") return `Full (${values?.size} MB)`;
    if (key === "modelTierDescAuto") {
      return `Picks automatically (currently ~${values?.size} MB).`;
    }
    if (key === "settingsNotCachedSize") {
      return `Downloads on first use (~${values?.size} MB)`;
    }
    if (key === "engineDescTajweedformer") {
      return `Live recitation tracking with Tajweed rule feedback on this device (~${values?.size ?? 56} MB).`;
    }
    return key;
  },
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("lucide-react", () => ({
  ExternalLink: (props: any) => <span data-icon="external-link" {...props} />,
  Trash2: (props: any) => <span data-icon="trash" {...props} />,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }: any) => (
    <button {...props}>{children}</button>
  ),
}));

import { OfflineMemorizationSection } from "./OfflineMemorizationSection";

describe("OfflineMemorizationSection", () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    mockIsModelCached = true;
    mockStatus = "idle";
    mockStrictness = "easy";
    mockScope = "free";
    mockModelTier = "auto";
    mockResolvedModelTier = "lite";
    mockClearCache.mockReset().mockResolvedValue(undefined);
    mockSetStrictness.mockReset();
    mockSetScope.mockReset();
    mockSetModelTier.mockReset();
    mockSetEngine.mockReset();
    mockRefreshSharing.mockReset().mockResolvedValue(undefined);
    mockSetSharing.mockReset().mockResolvedValue(undefined);
    mockDeleteSharedRecordings.mockReset().mockResolvedValue(undefined);
    mockEngine = "tilawa";
    mockActiveEngine = "tilawa";
    mockTajweedFormerAvailable = true;
    mockSharingAvailable = false;
    mockSharingAvailability = "unknown";
    mockSharingOn = false;
  });

  it("renders a localized alert and re-enables Clear when clearCache() rejects", async () => {
    mockClearCache.mockRejectedValueOnce(new Error("storage locked"));

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<OfflineMemorizationSection />);
    });

    const clearBtn = renderer.root.findByProps({
      "data-testid": "clear-memorization-model-button",
    });
    expect(clearBtn.props.disabled).toBe(false);
    expect(renderer.root.findAllByProps({ role: "alert" })).toHaveLength(0);

    await act(async () => {
      clearBtn.props.onClick();
    });

    const alerts = renderer.root.findAllByProps({ role: "alert" });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].children.join("")).toBe(
      "Could not clear the saved model. Please try again.",
    );
    expect(
      renderer.root.findByProps({
        "data-testid": "clear-memorization-model-button",
      }).props.disabled,
    ).toBe(false);

    act(() => {
      renderer.unmount();
    });
  });

  it("displays strictness options, reflects active selection, and calls setStrictness on click", () => {
    mockStrictness = "strict";

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<OfflineMemorizationSection />);
    });

    const easyBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-strictness-easy",
    });
    const mediumBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-strictness-medium",
    });
    const strictBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-strictness-strict",
    });

    expect(easyBtn.props["aria-pressed"]).toBe(false);
    expect(mediumBtn.props["aria-pressed"]).toBe(false);
    expect(strictBtn.props["aria-pressed"]).toBe(true);

    mediumBtn.props.onClick();
    expect(mockSetStrictness).toHaveBeenCalledWith("medium");

    act(() => {
      renderer.unmount();
    });
  });

  it("displays scope and model tier options, handles selection, and disables them while active", () => {
    mockScope = "page";
    mockModelTier = "full";
    mockResolvedModelTier = "full";
    mockIsModelCached = false;

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<OfflineMemorizationSection />);
    });

    const pageBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-scope-page",
    });
    const freeBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-scope-free",
    });
    const fullBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-tier-full",
    });
    const liteBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-tier-lite",
    });

    expect(pageBtn.props["aria-pressed"]).toBe(true);
    expect(freeBtn.props["aria-pressed"]).toBe(false);
    expect(fullBtn.props["aria-pressed"]).toBe(true);
    expect(liteBtn.props["aria-pressed"]).toBe(false);
    expect(JSON.stringify(renderer.toJSON())).toContain("68 MB");

    freeBtn.props.onClick();
    expect(mockSetScope).toHaveBeenCalledWith("free");
    liteBtn.props.onClick();
    expect(mockSetModelTier).toHaveBeenCalledWith("lite");

    mockStatus = "listening";
    act(() => {
      renderer.update(<OfflineMemorizationSection />);
    });
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-memorization-scope-page",
      }).props.disabled,
    ).toBe(true);
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-memorization-tier-full",
      }).props.disabled,
    ).toBe(true);

    act(() => {
      renderer.unmount();
    });
  });


  it("switches recitation engine, hides Lite/Full tiers for TajweedFormer, and shows its Quran Lab attribution and size", () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<OfflineMemorizationSection />);
    });
    const tilawaBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-engine-tilawa",
    });
    const tajweedBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-engine-tajweedformer",
    });
    expect(tilawaBtn.props["aria-pressed"]).toBe(true);
    expect(tajweedBtn.props["aria-pressed"]).toBe(false);
    expect(
      renderer.root.findAllByProps({
        "data-testid": "settings-memorization-tier-auto",
      }).length,
    ).toBeGreaterThan(0);
    expect(
      renderer.root.findAllByProps({
        "data-testid": "settings-quranlab-sharing-toggle",
      }),
    ).toHaveLength(0);

    tajweedBtn.props.onClick();
    expect(mockSetEngine).toHaveBeenCalledWith("tajweedformer");

    mockEngine = "tajweedformer";
    mockActiveEngine = "tajweedformer";
    mockIsModelCached = false;
    mockSharingAvailable = true;
    mockSharingAvailability = "available";
    mockSharingOn = true;
    act(() => {
      renderer.update(<OfflineMemorizationSection />);
    });

    expect(
      renderer.root.findByProps({
        "data-testid": "settings-memorization-engine-tajweedformer",
      }).props["aria-pressed"],
    ).toBe(true);
    expect(
      renderer.root.findAllByProps({
        "data-testid": "settings-memorization-tier-auto",
      }),
    ).toHaveLength(0);
    expect(
      renderer.root.findAllByProps({
        "data-testid": "settings-memorization-tier-lite",
      }),
    ).toHaveLength(0);
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Live recitation tracking with Tajweed rule feedback");
    expect(text).toContain("Downloads on first use (~56 MB)");
    expect(text).toContain("Quran Lab TajweedFormer (NPL-1.3)");
    const attribution = renderer.root.findByType("a");
    expect(attribution.props.href).toBe("https://quranlab.ai");

    mockStatus = "listening";
    act(() => {
      renderer.update(<OfflineMemorizationSection />);
    });
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-memorization-engine-tilawa",
      }).props.disabled,
    ).toBe(true);
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-memorization-engine-tajweedformer",
      }).props.disabled,
    ).toBe(true);

    act(() => {
      renderer.unmount();
    });
  });

  it("refreshes unknown sharing state on mount, disables toggle until resolved, and disables Live Tajweed when key is missing", () => {
    mockEngine = "tajweedformer";
    mockActiveEngine = "tajweedformer";
    mockSharingAvailability = "unknown";
    mockTajweedFormerAvailable = true;

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<OfflineMemorizationSection />);
    });

    expect(mockRefreshSharing).toHaveBeenCalledTimes(1);
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-quranlab-sharing-toggle",
      }).props.disabled,
    ).toBe(true);

    mockTajweedFormerAvailable = false;
    mockActiveEngine = "tilawa";
    act(() => {
      renderer.update(<OfflineMemorizationSection />);
    });
    const tfBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-engine-tajweedformer",
    });
    const tilawaBtn = renderer.root.findByProps({
      "data-testid": "settings-memorization-engine-tilawa",
    });
    expect(tfBtn.props.disabled).toBe(true);
    expect(tfBtn.props["aria-pressed"]).toBe(false);
    expect(tilawaBtn.props["aria-pressed"]).toBe(true);

    act(() => {
      renderer.unmount();
    });
  });

  it("controls Quran Lab sharing toggle/deletion, surfaces failures, and disables them while not idle or unavailable", async () => {
    mockEngine = "tajweedformer";
    mockActiveEngine = "tajweedformer";
    mockSharingAvailable = true;
    mockSharingAvailability = "available";
    mockSharingOn = false;

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<OfflineMemorizationSection />);
    });
    const toggle = renderer.root.findByProps({
      "data-testid": "settings-quranlab-sharing-toggle",
    });
    expect(toggle.props.role).toBe("switch");
    expect(toggle.props["aria-checked"]).toBe(false);
    expect(toggle.props.disabled).toBe(false);

    await act(async () => {
      toggle.props.onClick();
    });
    expect(mockSetSharing).toHaveBeenCalledWith(true);
    expect(mockSetSharing).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer.root
        .findByProps({ "data-testid": "settings-quranlab-sharing-delete" })
        .props.onClick();
    });
    expect(mockDeleteSharedRecordings).toHaveBeenCalledTimes(1);

    mockSetSharing.mockRejectedValueOnce(new Error("network"));
    await act(async () => {
      renderer.root
        .findByProps({ "data-testid": "settings-quranlab-sharing-toggle" })
        .props.onClick();
    });
    const alerts = renderer.root.findAllByProps({ role: "alert" });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].children.join("")).toBe(
      "Could not load or update Quran Lab sharing. Please try again.",
    );

    mockStatus = "listening";
    act(() => {
      renderer.update(<OfflineMemorizationSection />);
    });
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-quranlab-sharing-toggle",
      }).props.disabled,
    ).toBe(true);
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-quranlab-sharing-delete",
      }).props.disabled,
    ).toBe(true);

    mockStatus = "idle";
    mockSharingAvailable = false;
    mockSharingAvailability = "unavailable";
    act(() => {
      renderer.update(<OfflineMemorizationSection />);
    });
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-quranlab-sharing-toggle",
      }).props.disabled,
    ).toBe(true);
    expect(
      renderer.root.findByProps({
        "data-testid": "settings-quranlab-sharing-delete",
      }).props.disabled,
    ).toBe(false);
    expect(JSON.stringify(renderer.toJSON())).toContain(
      "Quran Lab is not offering recitation sharing on this device right now.",
    );
    const unavailableAlert = renderer.root.findByProps({
      "data-testid": "settings-quranlab-sharing-unavailable",
    });
    expect(unavailableAlert.props.role).toBe("alert");
    expect(unavailableAlert.props.className).toContain("text-destructive");

    act(() => {
      renderer.unmount();
    });
  });
});
