import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildVerseSnippet, enrichMarks } from "./enrich";
import type { MarkWithAuthor } from "@/app/api/mushaf/access";

const mockWords = {
  "1:1:1": { h: "بِسْمِ" },
  "1:1:2": { h: "ٱللَّهِ" },
  "1:1:3": { h: "ٱلرَّحْمَـٰنِ" },
  "1:1:4": { h: "ٱلرَّحِيمِ" },
};

const mockVerses = {
  "1:1": { chapter_id: 1, verse_number: 1 },
};

const mockSurahs = [
  { id: 1, name_simple: "Al-Fatihah", name_arabic: "الفاتحة" },
];

vi.mock("@/app/lib/quran/static-data", () => ({
  getStaticWords: vi.fn(async () => mockWords),
  getStaticVerses: vi.fn(async () => mockVerses),
}));

vi.mock("@/app/hooks/get-surahs", () => ({
  getSurahs: vi.fn(async () => mockSurahs),
}));

describe("marks enrich helper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("builds a verse snippet from contiguous verseKey:pos entries", () => {
    expect(buildVerseSnippet("1:1", mockWords as never)).toBe(
      "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ",
    );
  });

  it("returns empty array without loading static data when marks is empty", async () => {
    const { getStaticWords } = await import("@/app/lib/quran/static-data");
    const result = await enrichMarks([]);
    expect(result).toEqual([]);
    expect(getStaticWords).not.toHaveBeenCalled();
  });

  it("enriches word and verse marks and preserves author attribution", async () => {
    const marks: MarkWithAuthor[] = [
      {
        id: 1,
        marked_type: "word",
        marked_id: "1:1:2",
        page_number: 1,
        category: "forgetting",
        comment: "Practice this word",
        from_user: 10,
        to_user: 20,
        created_at: new Date(),
        updated_at: new Date("2026-12-01T10:00:00Z"),
        client_updated_at: new Date("2026-12-01T09:59:00Z"),
        author_name: "Student",
        is_own: false,
      } as unknown as MarkWithAuthor,
      {
        id: 2,
        marked_type: "verse",
        marked_id: "1:1",
        page_number: 1,
        category: "linking",
        comment: null,
        from_user: 99,
        to_user: 20,
        created_at: new Date(),
        updated_at: new Date("2026-12-02T10:00:00Z"),
        client_updated_at: null,
        author_name: null,
        is_own: true,
      } as unknown as MarkWithAuthor,
    ];

    const result = await enrichMarks(marks);
    expect(result).toEqual([
      {
        category: "forgetting",
        comment: "Practice this word",
        marked_type: "word",
        marked_id: "1:1:2",
        page_number: 1,
        chapter_name_simple: "Al-Fatihah",
        chapter_name_arabic: "الفاتحة",
        verse_number: 1,
        snippet: "ٱللَّهِ",
        from_user: 10,
        author_name: "Student",
        // Writer's clock wins over the server row time when known.
        edited_at: Date.parse("2026-12-01T09:59:00Z"),
      },
      {
        category: "linking",
        comment: null,
        marked_type: "verse",
        marked_id: "1:1",
        page_number: 1,
        chapter_name_simple: "Al-Fatihah",
        chapter_name_arabic: "الفاتحة",
        verse_number: 1,
        snippet: "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ",
        from_user: 99,
        author_name: null,
        edited_at: Date.parse("2026-12-02T10:00:00Z"),
      },
    ]);
  });
});
