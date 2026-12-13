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
});
