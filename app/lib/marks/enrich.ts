import type { MarkWithAuthor } from "@/app/api/mushaf/access";
import { getSurahs } from "@/app/hooks/get-surahs";
import {
  getStaticVerses,
  getStaticWords,
  type StaticWord,
} from "@/app/lib/quran/static-data";
import {
  MARK_CATEGORIES,
  VERSE_SNIPPET_WORD_LIMIT,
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
  // When the mark was last written, epoch ms: the writer's own clock
  // (`client_updated_at`) when known, else the server row time. The pull
  // stores it as the local `updated_at` so "2 hours ago" survives a sync.
  edited_at?: number;
};

const editedAt = (mark: MarkWithAuthor) =>
  (mark.client_updated_at ?? mark.updated_at).getTime();

export const VALID_CATEGORIES = new Set(MARK_CATEGORIES.map((c) => c.key));

// Walk contiguous `verseKey:pos` keys in words.json so rub-starting tokens like
// "۞ إِنَّ" stay counted as one word instead of splitting on whitespace.
export const buildVerseSnippet = (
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

/**
 * Enrich raw mark rows with Quran data (surah names, verse number, snippet)
 * so returned marks carry the denormalized fields needed by the local store (#546/#551)
 * and the teacher-facing student marks list.
 */
export const enrichMarks = async (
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
          edited_at: editedAt(mark),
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
        edited_at: editedAt(mark),
      },
    ];
  });
};
