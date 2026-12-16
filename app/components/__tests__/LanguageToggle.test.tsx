import React, { type MouseEvent } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pushMock = vi.fn();
const hardNavigateMock = vi.fn();
let mockPathname = "/pages/250";
let mockLocale = "ar";

vi.mock("next-intl", () => ({
  useLocale: () => mockLocale,
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => mockPathname,
}));

vi.mock("@hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@utils/platform", () => ({
  hardNavigateIfOffline: (...args: unknown[]) => hardNavigateMock(...args),
}));

import { LanguageToggle } from "../LanguageToggle";

function clickEnglishOption() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(LanguageToggle));
  });
  const toggleBtn = renderer.root.findAllByType("button")[0];
  act(() => {
    toggleBtn.props.onClick();
  });
  const buttons = renderer.root.findAllByType("button");
  const enBtn = buttons.find((b) =>
    b.findAllByType("span").some((s) => s.children.includes("English")),
  );
  expect(enBtn).toBeDefined();
  const fakeEvent = { preventDefault: vi.fn() } as unknown as MouseEvent<HTMLButtonElement>;
  act(() => {
    enBtn!.props.onClick(fakeEvent);
  });
  return fakeEvent;
}

describe("LanguageToggle offline navigation (ADR 0084)", () => {
  beforeEach(() => {
    pushMock.mockReset();
    hardNavigateMock.mockReset();
    mockPathname = "/pages/250";
    mockLocale = "ar";
  });

  it("hard-navigates offline on non-grant reader paths so SW serves precached target shell", () => {
    hardNavigateMock.mockReturnValue(true);
    const event = clickEnglishOption();
    expect(hardNavigateMock).toHaveBeenCalledWith(event, "/en/pages/250");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("falls back to router.push when online on non-grant reader paths", () => {
    hardNavigateMock.mockReturnValue(false);
    clickEnglishOption();
    expect(hardNavigateMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith("/pages/250", { locale: "en" });
  });

  it("never calls hardNavigateIfOffline on grant (/mushaf/) paths", () => {
    mockPathname = "/mushaf/grant-1/pages/250";
    hardNavigateMock.mockReturnValue(true);
    clickEnglishOption();
    expect(hardNavigateMock).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith("/mushaf/grant-1/pages/250", {
      locale: "en",
    });
  });
});
