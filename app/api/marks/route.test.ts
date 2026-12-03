import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { VERSE_SNIPPET_WORD_LIMIT } from "@/app/constants/marks";
import { getStaticWords } from "@/app/lib/quran/static-data";

const { mockFindManyMarks, mockFindManyUsers } = vi.hoisted(() => ({
  mockFindManyMarks: vi.fn(),
  mockFindManyUsers: vi.fn(),
}));

vi.mock("@/app/utils/db", () => ({
  appPrisma: {
    mark: { findMany: mockFindManyMarks },
    user: { findMany: mockFindManyUsers },
  },
}));

vi.mock("@/app/api/request", () => ({
  extractUser: vi.fn(() => ({ id: 42 })),
}));

import { GET } from "./route";

const makeMarkRow = (overrides: Record<string, unknown>) => ({
  id: 1,
  to_user: 42,
  from_user: 42,
  marked_type: "word",
  marked_id: "2:255:1",
  page_number: 42,
  category: "forgetting",
  comment: null,
  created_at: new Date("2026-01-01T00:00:00Z"),
  updated_at: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

describe("GET /api/marks static Quran enrichment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindManyUsers.mockResolvedValue([]);
  });

  it("enriches word marks, short verses, rub-starting >20-word verses, and skips unknown ids", async () => {
    const words = await getStaticWords();
    mockFindManyMarks.mockResolvedValueOnce([
      makeMarkRow({
        id: 1,
        marked_type: "word",
        marked_id: "2:255:1",
        page_number: 42,
        category: "forgetting",
      }),
      makeMarkRow({
        id: 2,
        marked_type: "verse",
        marked_id: "1:1",
        page_number: 1,
        category: "linking",
      }),
      makeMarkRow({
        id: 3,
        marked_type: "verse",
        marked_id: "2:26",
        page_number: 5,
        category: "similar",
      }),
      makeMarkRow({
        id: 4,
        marked_type: "word",
        marked_id: "999:1:1",
        page_number: 1,
        category: "forgetting",
      }),
    ]);

    const res = await GET(new NextRequest("http://localhost:3000/api/marks"));
    const body = await res.json();
    expect(body.code).toBe(200);

    // Sorted by surah -> verse -> word (verses after words within the same verse).
    const items = body.data.data;
    expect(items).toHaveLength(3);

    expect(items[0]).toMatchObject({
      marked_type: "verse",
      marked_id: "1:1",
      chapter_name_simple: "Al-Fatihah",
      chapter_name_arabic: "الفاتحة",
      verse_number: 1,
      page_number: 1,
    });
    expect(items[0].snippet.endsWith(" ...")).toBe(false);

    // 2:26:1 is "۞ إِنَّ" — walking words.json positions treats it as 1 word token.
    const expected226Snippet = `${Array.from(
      { length: VERSE_SNIPPET_WORD_LIMIT },
      (_, idx) => words[`2:26:${idx + 1}`].h,
    ).join(" ")} ...`;
    expect(words["2:26:1"].h).toContain("۞");
    expect(items[1]).toMatchObject({
      marked_type: "verse",
      marked_id: "2:26",
      chapter_name_simple: "Al-Baqarah",
      chapter_name_arabic: "البقرة",
      verse_number: 26,
      page_number: 5,
      snippet: expected226Snippet,
    });

    expect(items[2]).toMatchObject({
      marked_type: "word",
      marked_id: "2:255:1",
      chapter_name_simple: "Al-Baqarah",
      chapter_name_arabic: "البقرة",
      verse_number: 255,
      page_number: 42,
      snippet: words["2:255:1"].h,
    });
  });

  it("returns an empty list when user has no marks", async () => {
    mockFindManyMarks.mockResolvedValueOnce([]);

    const res = await GET(new NextRequest("http://localhost:3000/api/marks"));
    const body = await res.json();
    expect(body.code).toBe(200);
    expect(body.data.data).toEqual([]);
  });
});
