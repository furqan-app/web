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
let mockIsModelCached = true;
let mockStatus: "idle" | "listening" = "idle";
let mockStrictness: "easy" | "medium" | "strict" = "easy";

vi.mock("@/app/contexts/MemorizationContext", () => ({
  useMemorization: () => ({
    isModelCached: mockIsModelCached,
    status: mockStatus,
    strictness: mockStrictness,
    setStrictness: mockSetStrictness,
    clearCache: mockClearCache,
  }),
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
    mockClearCache.mockReset().mockResolvedValue(undefined);
    mockSetStrictness.mockReset();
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
});
