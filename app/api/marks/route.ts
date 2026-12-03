import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { appPrisma } from "@/app/utils/db";
import { extractUser } from "@/app/api/request";
import { withAuthorNames, type MarkWithAuthor } from "@/app/api/mushaf/access";
import { getSurahs } from "@/app/hooks/get-surahs";
import {
  getStaticVerses,
  getStaticWords,
  type StaticWord,
} from "@/app/lib/quran/static-data";
import {
  VERSE_SNIPPET_WORD_LIMIT,
  MARK_CATEGORIES,
  getSortKey,
} from "@/app/constants/marks";

export type MarkListItem = {
  // A mark is one row (ADR 0025): a category key (see MARK_CATEGORIES, e.g.
  // "forgetting"/"similar") plus an optional free-text comment.
  category: string;
  comment: string | null;
  marked_type: string;
  marked_id: string;
  page_number: number;
  chapter_name_simple: string;
  chapter_name_arabic: string;
  verse_number: number;
  snippet: string;
  // Author attribution. A grant holder can write marks INTO your mushaf
  // (ADR 0012), so a mark on your OWN mushaf is not necessarily yours — the
  // reader must be able to render "Marked by X" from the local store, which
  // is only possible if the full-sync pull carries the author. #548.
  from_user: number;
  author_name: string | null;
};

export type MarksPage = {
  data: Array<MarkListItem>;
};

// Walk contiguous `verseKey:pos` keys in words.json so rub-starting tokens like
// "۞ إِنَّ" stay counted as one word instead of splitting on whitespace.
const buildVerseSnippet = (
  verseKey: string,
  words: Record<string, StaticWord>,
): string => {
  const displayWords: string[] = [];
  for (let pos = 1; pos <= VERSE_SNIPPET_WORD_LIMIT; pos++) {
    const word = words[`${verseKey}:${pos}`];
    if (!word) break;
    displayWords.push(word.h);
  }
  const hasMore = Boolean(words[`${verseKey}:${VERSE_SNIPPET_WORD_LIMIT + 1}`]);
  const snippet = displayWords.join(" ");
  return hasMore ? `${snippet} ...` : snippet;
};

const VALID_CATEGORIES = new Set(MARK_CATEGORIES.map((c) => c.key));

/**
 * Enrich raw mark rows with Quran data (surah names, verse number, snippet)
 * so returned marks carry the denormalized fields needed by the local store (#546/#551).
 */
const enrichMarks = async (
  marks: Array<MarkWithAuthor>,
): Promise<Array<MarkListItem>> => {
  if (marks.length === 0) return [];

  const [words, verses, surahs] = await Promise.all([
    getStaticWords(),
    getStaticVerses(),
    getSurahs(),
  ]);
  const surahById = new Map(surahs.map((s) => [s.id, s]));

  return marks.flatMap((mark) => {
    if (mark.marked_type === "word") {
      const word = words[mark.marked_id];
      const parts = mark.marked_id.split(":");
      const verseKey = parts.length === 3 ? `${parts[0]}:${parts[1]}` : "";
      const verse = verses[verseKey];
      const chapter = verse ? surahById.get(verse.chapter_id) : undefined;
      if (!word || !verse || !chapter) return [];

      return [
        {
          category: mark.category,
          comment: mark.comment,
          marked_type: mark.marked_type,
          marked_id: mark.marked_id,
          page_number: mark.page_number,
          chapter_name_simple: chapter.name_simple,
          chapter_name_arabic: chapter.name_arabic,
          verse_number: verse.verse_number,
          snippet: word.h,
          from_user: mark.from_user,
          author_name: mark.author_name,
        },
      ];
    }

    const verse = verses[mark.marked_id];
    const chapter = verse ? surahById.get(verse.chapter_id) : undefined;
    if (!verse || !chapter) return [];

    return [
      {
        category: mark.category,
        comment: mark.comment,
        marked_type: mark.marked_type,
        marked_id: mark.marked_id,
        page_number: mark.page_number,
        chapter_name_simple: chapter.name_simple,
        chapter_name_arabic: chapter.name_arabic,
        verse_number: verse.verse_number,
        snippet: buildVerseSnippet(mark.marked_id, words),
        from_user: mark.from_user,
        author_name: mark.author_name,
      },
    ];
  });
};

/**
 * This request is protected by the global middleware in middleware.ts
 *
 * Full-sync contract (ADR 0061 / #545): this returns EVERY mark for the caller in
 * one response — no cursor, no limit. The marks sync engine's pull phase
 * (`fetchAllMarks` -> `applyServerPull`) relies on that: a spot held `synced`
 * locally but absent from the response is treated as deleted remotely and dropped.
 * If this endpoint ever paginates again, `applyServerPull` must gain a completeness
 * signal first, or a partial page will silently wipe the caller's other marks.
 * The `category` filter is safe only because the sync engine never sends it (it is
 * for the My Marks category tabs, which read the local store, not this route).
 */
export async function GET(request: NextRequest) {
  const user = extractUser(request);

  if (!user) {
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const category = request.nextUrl.searchParams.get("category");

  if (category && category !== "all" && !VALID_CATEGORIES.has(category)) {
    return jsonResponse({ code: 422, message: "Invalid category" });
  }

  const marks = await appPrisma.mark.findMany({
    where: {
      to_user: user.id,
      ...(category && category !== "all" ? { category } : {}),
    },
  });

  marks.sort((a, b) => {
    const [aSurah, aVerse, aWord] = getSortKey(a);
    const [bSurah, bVerse, bWord] = getSortKey(b);
    // aWord/bWord are both Infinity when comparing two verse marks in the
    // same verse — Infinity - Infinity is NaN, which Array.sort treats as 0
    // (stable, no crash), but `|| 0` makes that explicit rather than relying
    // on sort's NaN handling.
    return aSurah - bSurah || aVerse - bVerse || (aWord - bWord || 0);
  });

  const page: MarksPage = {
    data: await enrichMarks(await withAuthorNames(marks, user.id)),
  };

  return jsonResponse({ data: page });
}
