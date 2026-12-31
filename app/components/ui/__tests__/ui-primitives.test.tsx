import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";
import { Bookmark } from "lucide-react";

const mockSignIn = vi.fn();
const mockNativeGoogleSignIn = vi.fn();
let mockIsNative = false;

vi.mock("next-auth/react", () => ({
  signIn: (...args: unknown[]) => mockSignIn(...args),
}));

vi.mock("@/app/utils/platform", () => ({
  isNativePlatform: () => mockIsNative,
}));

vi.mock("@/app/lib/shell/native-signin", () => ({
  nativeGoogleSignIn: () => mockNativeGoogleSignIn(),
}));

import { PageShell } from "../PageShell";
import { PageHeader } from "../PageHeader";
import { SurfaceCard } from "../SurfaceCard";
import { SignedOutCard } from "../SignedOutCard";
import { EmptyStateCard } from "../EmptyStateCard";
import { SegmentedTabs } from "../SegmentedTabs";
import { choiceChipClassName } from "../choice-chip";

declare global {

  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function mount(el: React.ReactElement) {
  let r!: ReturnType<typeof create>;
  act(() => { r = create(el); });
  return r;
}

describe("Shared UI primitives", () => {
  beforeEach(() => {
    mockSignIn.mockClear();
    mockNativeGoogleSignIn.mockClear();
    mockIsNative = false;
  });

  it("PageShell renders <main> with requested maxWidth", () => {
    const renderer = mount(
      <PageShell maxWidth="6xl">
        <span>content</span>
      </PageShell>,
    );
    const main = renderer.root.findByType("main");
    expect(main.props.className).toContain("max-w-6xl");
    expect(main.props.className).toContain("container");
  });

  it("PageHeader renders centered H1, subtitle, and .fq-rule-mark ornaments", () => {
    const renderer = mount(
      <PageHeader title="Shared Mushaf" subtitle="Share with others" />,
    );
    const h1 = renderer.root.findByType("h1");
    expect(h1.props.children).toBe("Shared Mushaf");
    expect(h1.props.className).toContain("font-semibold");
    expect(h1.props.className).toContain("text-lg md:text-xl");
    expect(h1.props.className).not.toContain("font-bold");
    expect(h1.props.className).not.toContain("font-extrabold");
    const subtitle = renderer.root.findByType("p");
    expect(subtitle.props.children).toBe("Share with others");
    const ornaments = renderer.root.findAll(
      (n) =>
        typeof n.props.className === "string" &&
        n.props.className.includes("fq-rule-mark"),
    );
    expect(ornaments.length).toBe(2);
  });

  it("PageHeader keeps action CTA inside <header> when action slot is provided", () => {
    const renderer = mount(
      <PageHeader
        title="Plans"
        action={<button type="button">New wird</button>}
      />,
    );
    const header = renderer.root.findByType("header");
    const button = header.findByType("button");
    expect(button.props.children).toBe("New wird");
    const centeredWrapper = header.find(
      (n) =>
        typeof n.props.className === "string" &&
        n.props.className.includes("text-center"),
    );
    expect(centeredWrapper).toBeDefined();
    const ornaments = header.findAll(
      (n) =>
        typeof n.props.className === "string" &&
        n.props.className.includes("fq-rule-mark"),
    );
    expect(ornaments.length).toBe(2);
  });

  it("SurfaceCard applies .fq-card and differentiates default vs hero variants", () => {
    const defaultRenderer = mount(
      <SurfaceCard data-testid="default-card">
        <span>body</span>
      </SurfaceCard>,
    );
    const defaultCard = defaultRenderer.root.findByType("div");
    expect(defaultCard.props.className).toContain("fq-card");
    expect(defaultCard.props.className).not.toContain("fq-card-hero");

    const heroRenderer = mount(
      <SurfaceCard variant="hero" padding="lg" data-testid="card">
        <span>body</span>
      </SurfaceCard>,
    );
    const card = heroRenderer.root.findByType("div");
    expect(card.props["data-testid"]).toBe("card");
    expect(card.props.className).toContain("fq-card");
    expect(card.props.className).toContain("fq-card-hero");
  });

  it("SignedOutCard routes sign-in to Google web or native sign-in", () => {
    const renderer = mount(
      <SignedOutCard
        icon={Bookmark}
        description="Sign in to view"
        signInLabel="Sign in"
      />,
    );
    const btn = renderer.root.findByType("button");
    act(() => {
      btn.props.onClick();
    });
    expect(mockSignIn).toHaveBeenCalledWith("google");
    expect(mockNativeGoogleSignIn).not.toHaveBeenCalled();

    mockIsNative = true;
    act(() => {
      btn.props.onClick();
    });
    expect(mockNativeGoogleSignIn).toHaveBeenCalledTimes(1);
  });

  it("EmptyStateCard renders variants, title, hint, and centered action", () => {
    const cardRenderer = mount(
      <EmptyStateCard
        variant="card"
        icon={<span>icon</span>}
        title="Nothing yet"
        hint="Try adding one"
        action={<button type="button">Add</button>}
      />,
    );
    const rootDiv = cardRenderer.root.findAllByType("div")[0];
    expect(rootDiv.props.className).toContain("fq-card");
    const paragraphs = cardRenderer.root.findAllByType("p");
    expect(paragraphs.map((p) => p.props.children)).toEqual([
      "Nothing yet",
      "Try adding one",
    ]);
    const actionWrapper = cardRenderer.root
      .findAllByType("div")
      .find((d) => typeof d.props.className === "string" && d.props.className.includes("justify-center"));
    expect(actionWrapper).toBeDefined();
    expect(cardRenderer.root.findByType("button").props.children).toBe("Add");

    const groupRenderer = mount(
      <EmptyStateCard variant="group" icon={<span>i</span>} title="Grouped" />,
    );
    expect(groupRenderer.root.findAllByType("div")[0].props.className).toContain("fq-section-group");

    const plainRenderer = mount(
      <EmptyStateCard variant="plain" icon={<span>i</span>} title="Plain" />,
    );
    const plainClass = plainRenderer.root.findAllByType("div")[0].props.className;
    expect(plainClass).not.toContain("fq-card");
    expect(plainClass).not.toContain("fq-section-group");
  });

  it("SegmentedTabs sets tablist/tab semantics, ids, badge, srOnlyTestId, and switches value", () => {
    const onChange = vi.fn();
    const renderer = mount(
      <SegmentedTabs
        value="today"
        onChange={onChange}
        ariaLabel="Plans tabs"
        items={[
          {
            value: "today",
            label: "My Awrad",
            id: "tab-today",
            panelId: "tabpanel-today",
            testId: "tab-today",
            srOnlyTestId: "tab-plans",
            badge: <span>2/3</span>,
          },
          {
            value: "reminders",
            label: "Reminders",
            id: "tab-reminders",
            panelId: "tabpanel-reminders",
            testId: "tab-reminders",
          },
        ]}
      />,
    );

    const tablist = renderer.root.findByProps({ role: "tablist" });
    expect(tablist.props["aria-label"]).toBe("Plans tabs");
    const todayTab = renderer.root.findByProps({ "data-testid": "tab-today" });
    const remindersTab = renderer.root.findByProps({
      "data-testid": "tab-reminders",
    });
    expect(todayTab.props.role).toBe("tab");
    expect(todayTab.props.id).toBe("tab-today");
    expect(todayTab.props["aria-controls"]).toBe("tabpanel-today");
    expect(todayTab.props["aria-selected"]).toBe(true);
    expect(remindersTab.props.role).toBe("tab");
    expect(remindersTab.props.id).toBe("tab-reminders");
    expect(remindersTab.props["aria-controls"]).toBe("tabpanel-reminders");
    expect(remindersTab.props["aria-selected"]).toBe(false);
    const badgeNode = renderer.root.findByProps({ children: "2/3" });
    expect(badgeNode).toBeDefined();
    expect(
      renderer.root.findByProps({ "data-testid": "tab-plans" }),
    ).toBeDefined();

    act(() => {
      remindersTab.props.onClick();
    });
    expect(onChange).toHaveBeenCalledWith("reminders");
    expect(tablist.props.className).toContain("border-b");
    expect(todayTab.props.className).toContain("after:opacity-100");
    expect(todayTab.props.tabIndex).toBe(0);
    expect(remindersTab.props.className).toContain("after:opacity-0");
    expect(remindersTab.props.tabIndex).toBe(-1);

    const preventDefault = vi.fn();
    act(() => {
      todayTab.props.onKeyDown({
        key: "ArrowRight",
        currentTarget: {},
        preventDefault,
      });
    });
    expect(preventDefault).toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith("reminders");
  });

  it("choiceChipClassName emits compact rounded-full active/idle/disabled classes with reduced-motion guard", () => {
    const active = choiceChipClassName(true, { size: "md" });
    const idle = choiceChipClassName(false, { size: "xs", disabled: true });

    expect(active).toContain("rounded-full");
    expect(active).toContain("bg-accent");
    expect(active).toContain("text-accent-foreground");
    expect(active).toContain("min-h-[44px]");
    expect(active).toContain("motion-reduce:active:scale-100");

    expect(idle).toContain("rounded-full");
    expect(idle).toContain("text-muted-foreground");
    expect(idle).toContain("min-h-[34px]");
    expect(idle).toContain("pointer-events-none");
  });
});
