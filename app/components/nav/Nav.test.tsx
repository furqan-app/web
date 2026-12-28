import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";
import { Nav } from "./Nav";

let mockPathname = "/ar/pages/1";
let mockLocale = "ar";
const mockSetSidebarOpen = vi.fn();
let mockCurrentSurah: { id: number; name_arabic: string; name_simple: string } | null = {
  id: 1,
  name_arabic: "الفاتحة",
  name_simple: "Al-Fatihah",
};

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

vi.mock("next-intl", () => ({
  useLocale: () => mockLocale,
}));

vi.mock("@/i18n/routing", () => ({
  Link: ({
    children,
    href,
    ...props
  }: {
    children?: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/app/contexts/NavOverlayContext", () => ({
  useNavOverlay: () => ({ overlayVisible: true }),
}));

vi.mock("@/app/hooks/use-is-desktop-up", () => ({
  useIsDesktopUp: () => false,
}));

vi.mock("@/app/contexts/SidebarContext", () => ({
  useSidebar: () => ({
    open: false,
    setOpen: mockSetSidebarOpen,
    currentSurah: mockCurrentSurah,
    currentJuzHizb: { juz: 1, hizb: 1 },
  }),
}));

vi.mock("@/app/contexts/SettingsSidebarContext", () => ({
  useSettingsSidebar: () => ({
    open: false,
    setOpen: vi.fn(),
    openSettings: vi.fn(),
  }),
}));

vi.mock("@components/search/SearchBar", () => ({
  SearchBar: () => <div data-testid="search-bar" />,
}));

vi.mock("@components/recitation/RecitationReturnStrip", () => ({
  RecitationReturnStrip: () => null,
}));

vi.mock("./ContinueReadingLink", () => ({
  ContinueReadingLink: ({ className }: { className?: string }) => (
    // eslint-disable-next-line @next/next/no-html-link-for-pages -- Test stub for mocked Link component.
    <a data-testid="continue-reading-link" className={className} href="/ar/pages/1">
      Continue Reading
    </a>
  ),
}));

vi.mock("./UserMenu", () => ({
  UserMenu: () => <div data-testid="user-menu" />,
}));

vi.mock("../SettingsSidebar", () => ({
  SettingsSidebar: () => null,
}));

vi.mock("./FurqanLogo", () => ({
  // eslint-disable-next-line @next/next/no-html-link-for-pages -- Test stub for mocked logo link.
  FurqanLogo: () => <a data-testid="furqan-logo" href="/ar" />,
}));

describe("Nav ContinueReadingLink visibility & unified surah trigger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/ar/pages/1";
    mockLocale = "ar";
    mockCurrentSurah = {
      id: 1,
      name_arabic: "الفاتحة",
      name_simple: "Al-Fatihah",
    };
    vi.stubGlobal("document", {
      fullscreenEnabled: false,
      fullscreenElement: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      documentElement: {
        style: {
          setProperty: vi.fn(),
          removeProperty: vi.fn(),
        },
      },
    });
  });

  it("hides ContinueReadingLink and toggles sidebar from the unified RTL surah trigger on self reader", async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    expect(
      renderer!.root.findAllByProps({ "data-testid": "continue-reading-link" }),
    ).toHaveLength(0);

    const trigger = renderer!.root.findByProps({ "aria-label": "Open navigation" });
    const text = JSON.stringify(renderer!.toJSON());
    expect(text).toContain("001");
    expect(text).toContain("Juz");
    expect(text).toContain("Hizb");

    await act(async () => {
      trigger.props.onClick();
    });
    expect(mockSetSidebarOpen).toHaveBeenCalledWith(true);
  });

  it("renders transliterated surah name on English LTR reader routes and icon fallback when currentSurah is null", async () => {
    mockLocale = "en";
    mockPathname = "/en/pages/1";

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    expect(JSON.stringify(renderer!.toJSON())).toContain("Al-Fatihah");

    mockCurrentSurah = null;
    await act(async () => {
      renderer = create(<Nav />);
    });

    const trigger = renderer!.root.findByProps({ "aria-label": "Open navigation" });
    expect(trigger).toBeDefined();
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Al-Fatihah");
  });

  it("hides ContinueReadingLink and shows Workspace link on shared-mushaf reader routes", async () => {
    mockPathname = "/ar/mushaf/grant-123/pages/1";

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    expect(
      renderer!.root.findAllByProps({ "data-testid": "continue-reading-link" }),
    ).toHaveLength(0);
    const workspaceLink = renderer!.root.findByProps({
      "aria-label": "Workspace",
    });
    expect(workspaceLink.props.href).toBe("/mushaf/grant-123");
    expect(
      renderer!.root.findAllByProps({ "aria-label": "Open navigation" }),
    ).toHaveLength(1);
  });

  it("hides ContinueReadingLink and Workspace chip on non-reader grant workspace routes", async () => {
    mockPathname = "/ar/mushaf/grant-123/marks";

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    expect(
      renderer!.root.findAllByProps({ "data-testid": "continue-reading-link" }),
    ).toHaveLength(0);
    expect(
      renderer!.root.findAllByProps({ "aria-label": "Workspace" }),
    ).toHaveLength(0);
  });

  it("keeps ContinueReadingLink visible on the /mushaf hub", async () => {
    mockPathname = "/ar/mushaf";

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    expect(
      renderer!.root.findAllByProps({ "data-testid": "continue-reading-link" }),
    ).toHaveLength(1);
  });

  it("renders ContinueReadingLink and hides surah trigger on home route", async () => {
    mockPathname = "/ar";

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    const continueLink = renderer!.root.findByProps({ "data-testid": "continue-reading-link" });
    expect(continueLink.props.className).not.toContain("hidden");
    expect(
      renderer!.root.findAllByProps({ "aria-label": "Open navigation" }),
    ).toHaveLength(0);
  });

  it("preserves relative z-10 nav stacking and wires CSS-gated centered reader layout classes (ADR 0083)", async () => {
    mockPathname = "/ar/pages/2";

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Nav />);
    });

    const navEl = renderer!.root.findByType("nav");
    expect(navEl.props.className).toContain("relative");
    expect(navEl.props.className).toContain("z-10");
    expect(navEl.props.className).toContain("fq-chrome-bar");

    const json = JSON.stringify(renderer!.toJSON());
    expect(json).toContain("fq-nav-center-spacer");
    expect(json).toContain("fq-nav-search-reader");
    expect(json).toContain("fq-surah-trigger-stack");

    const surahTrigger = renderer!.root.findByProps({ "aria-label": "Open navigation" });
    mockSetSidebarOpen.mockClear();
    await act(async () => {
      surahTrigger.props.onClick();
    });
    expect(mockSetSidebarOpen).toHaveBeenCalledWith(true);
  });
});
