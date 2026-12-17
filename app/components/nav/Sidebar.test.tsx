import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";
import Sidebar from "./Sidebar";

let capturedSheetContentProps: Record<string, unknown> | null = null;

vi.mock("next/navigation", () => ({
  usePathname: () => "/ar/pages/1",
}));

vi.mock("next-intl", () => ({
  useLocale: () => "ar",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/app/hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/app/contexts/SidebarContext", () => ({
  useSidebar: () => ({
    open: true,
    setOpen: vi.fn(),
    setCurrentSurah: vi.fn(),
    setCurrentJuzHizb: vi.fn(),
    pinnedSurahId: null,
    setPinnedSurahId: vi.fn(),
    setNotifyNavigating: vi.fn(),
  }),
}));

vi.mock("@/app/hooks/use-close-on-back-gesture", () => ({
  useCloseOnBackGesture: () => ({ notifyNavigating: vi.fn() }),
}));

vi.mock("../SurahList", () => ({
  SurahList: () => <div data-testid="surah-list" />,
}));

vi.mock("../RubList", () => ({
  default: () => <div data-testid="rub-list" />,
}));

vi.mock("./AyahPicker", () => ({
  default: () => <div data-testid="ayah-picker" />,
}));

vi.mock("./PagePicker", () => ({
  default: () => <div data-testid="page-picker" />,
}));

vi.mock("@/components/ui/sheet", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Sheet: ({ children }: any) => <div>{children}</div>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  SheetContent: ({ children, ...props }: any) => {
    capturedSheetContentProps = props;
    return <div data-testid="sheet-content">{children}</div>;
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  SheetClose: ({ children }: any) => <div>{children}</div>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  SheetTitle: ({ children, className }: any) => <h2 className={className}>{children}</h2>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  SheetDescription: ({ children }: any) => <p>{children}</p>,
}));

vi.mock("@/components/ui/tabs", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Tabs: ({ children }: any) => <div>{children}</div>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TabsList: ({ children }: any) => <div>{children}</div>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TabsTrigger: ({ children }: any) => <button type="button">{children}</button>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TabsContent: ({ children }: any) => <div>{children}</div>,
}));

describe("Sidebar responsive overlay & sheet positioning (#841)", () => {
  beforeEach(() => {
    capturedSheetContentProps = null;
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  it("uses CSS-gated fq-sidebar-below-nav instead of hardcoded inline top, while preserving ADR 0044 height:auto", async () => {
    const surahs = [
      {
        id: 1,
        name_simple: "Al-Fatihah",
        name_arabic: "الفاتحة",
        translated_name: "The Opener",
        verses_count: 7,
        revelation_place: "makkah",
        pages: "1-1",
      },
    ];

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(<Sidebar surahs={surahs} rubs={[]} />);
    });

    expect(capturedSheetContentProps).not.toBeNull();
    expect(capturedSheetContentProps!.overlayClassName).toBe("fq-sidebar-below-nav");
    expect(capturedSheetContentProps!.overlayStyle).toBeUndefined();
    expect(String(capturedSheetContentProps!.className)).toContain("fq-sidebar-below-nav");
    expect(capturedSheetContentProps!.style).toEqual({
      bottom: 0,
      height: "auto",
    });

    const header = renderer!.root.find(
      (node) =>
        node.type === "div" &&
        typeof node.props.className === "string" &&
        node.props.className.includes("fq-sidebar-header"),
    );
    expect(header.props.className).toContain("env(safe-area-inset-top,0px)");
  });
});
