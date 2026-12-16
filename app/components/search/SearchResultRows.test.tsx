import { describe, it, expect, vi } from "vitest";
import { create, act } from "react-test-renderer";
import { SearchSurahRow, SearchVerseRow } from "./SearchResultRows";

vi.mock("next-intl", () => ({
  useLocale: () => "ar",
}));

vi.mock("@hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/i18n/routing", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));

describe("SearchResultRows rendering contract", () => {
  it("renders SearchSurahRow with zero-padded surah ID for font-surahnames (quran-rendering.md)", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <SearchSurahRow
          chapter={{
            id: 55,
            name_arabic: "الرحمن",
            name_simple: "Ar-Rahman",
            verses_count: 78,
            revelation_place: "madinah",
            pages: "531-534",
          }}
          href="/pages/531"
        />,
      );
    });

    const glyph = renderer.root.find(
      (n) => typeof n.props?.className === "string" && n.props.className.includes("font-surahnames"),
    );
    expect(glyph.children).toEqual(["055"]);
  });

  it("renders SearchVerseRow with zero-padded surah glyph and explicit RTL Uthmanic text", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <SearchVerseRow
          verse={{
            verse_key: "2:255",
            text_imlaei_simple: "الله لا إله إلا هو",
            page_number: 42,
            chapter: { name_arabic: "البقرة", name_simple: "Al-Baqarah" },
            Word: [{ qpc_uthmani_hafs: "ٱللَّهُ" }, { qpc_uthmani_hafs: "لَآ" }],
          }}
          href="/pages/42?highlight=2:255"
        />,
      );
    });

    const glyph = renderer.root.find(
      (n) => typeof n.props?.className === "string" && n.props.className.includes("font-surahnames"),
    );
    expect(glyph.children).toEqual(["002"]);

    const verseP = renderer.root.find(
      (n) => n.type === "p" && typeof n.props?.className === "string" && n.props.className.includes("font-uthmanic"),
    );
    expect(verseP.props.dir).toBe("rtl");
    expect(verseP.children.join("")).toBe("ٱللَّهُ لَآ");
  });
});
