import { useQuery } from "@tanstack/react-query";
import { SearchPage, SurahResult, VerseResult } from "../types";
import { isSearchQueryValid } from "../constants/search";
import { normalizeArabicQuery, normalizeDigits } from "../utils/arabic-search";
import { useQuranMushaf } from "@/app/contexts/QuranMushafContext";
import type { VersePages } from "@hooks/use-verse-pages";

const EMPTY_VERSES: SearchPage<VerseResult> = { results: [], total: 0 };
const EMPTY_CHAPTERS: SearchPage<SurahResult> = { results: [], total: 0 };

// One row of public/quran/search-index.json — MUST stay in sync with
// scripts/quran-search-index/generate.js (see ADR 0062).
export type SearchIndexRow = { k: string; t: string; d: string; c: number };

const isSearchIndex = (value: unknown): value is SearchIndexRow[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (r) =>
      typeof r.k === "string" &&
      typeof r.t === "string" &&
      typeof r.d === "string" &&
      typeof r.c === "number",
  );

// Module-level promise caches: the index (~2.2 MB raw), chapters, and edition
// page maps load once per session on search intent only (ADR 0049). Served
// from the SW precache when offline; rejections evict the promise so retries
// re-attempt the fetch and error states surface cleanly in SearchResultsPage.
let indexPromise: Promise<SearchIndexRow[]> | null = null;
const loadSearchIndex = (): Promise<SearchIndexRow[]> => {
  if (!indexPromise) {
    indexPromise = fetch("/quran/search-index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`search-index ${r.status}`))))
      .then((parsed: unknown) => {
        if (!isSearchIndex(parsed)) {
          throw new Error("search-index.json shape mismatch — regenerate with npm run generate:quran-search-index.");
        }
        return parsed;
      })
      .catch((err) => {
        // Index absent (never precached, or the cached entry failed) — drop
        // the memo so a later retry re-attempts the fetch, and rethrow so the
        // queries reach their error state instead of rendering "Nothing found".
        indexPromise = null;
        throw err instanceof Error ? err : new Error("search-index.json unavailable");
      });
  }
  return indexPromise;
};

let chaptersPromise: Promise<SurahResult[]> | null = null;
const loadChaptersJson = (): Promise<SurahResult[]> => {
  if (!chaptersPromise) {
    chaptersPromise = fetch("/quran/chapters.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`chapters ${r.status}`))))
      .catch((err) => {
        chaptersPromise = null;
        throw err instanceof Error ? err : new Error("chapters.json unavailable");
      });
  }
  return chaptersPromise;
};

const versePagesPromises = new Map<number, Promise<VersePages>>();
const loadVersePages = (mushafId: number): Promise<VersePages> => {
  let promise = versePagesPromises.get(mushafId);
  if (!promise) {
    promise = fetch(`/quran/verse-pages/${mushafId}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`verse-pages ${r.status}`))))
      .catch((err) => {
        versePagesPromises.delete(mushafId);
        throw err instanceof Error ? err : new Error(`verse-pages/${mushafId}.json unavailable`);
      });
    versePagesPromises.set(mushafId, promise);
  }
  return promise;
};

export type OfflineVerseMatches = {
  rows: SearchIndexRow[];
  total: number;
  names: Map<number, SurahResult>;
  versePages: VersePages;
};

// Memoized per normalized query + edition: the full-results page walks these
// matches chunk by chunk, and re-filtering all 6,236 rows per chunk would
// repeat the same scan on every scroll step. The overlay's single-shot call
// below reuses the same memo — identical results, no behavior change.
const offlineMatchesCache = new Map<string, Promise<OfflineVerseMatches>>();

export const getOfflineVerseMatches = (
  query: string,
  mushafId: number,
  versePagesOverride?: VersePages,
): Promise<OfflineVerseMatches> => {
  const key = `${mushafId}:${normalizeArabicQuery(query)}`;
  let cached = offlineMatchesCache.get(key);
  if (!cached) {
    cached = (async (): Promise<OfflineVerseMatches> => {
      const [index, chapters, versePages] = await Promise.all([
        loadSearchIndex(),
        loadChaptersJson(),
        // Active edition's map (ADR 0033) — SW-cached, resolves offline. The
        // index carries no page number by design, so links always land on the
        // right page for the edition being read.
        versePagesOverride
          ? Promise.resolve(versePagesOverride)
          : loadVersePages(mushafId),
      ]);
      const normalized = normalizeArabicQuery(query);
      const rows = index.filter((row) => row.t.includes(normalized));
      return {
        rows,
        total: rows.length,
        names: new Map(chapters.map((c) => [c.id, c])),
        versePages,
      };
    })();
    offlineMatchesCache.set(key, cached);
    // A rejection must not stick: Retry (and React Query's own retries) call
    // the fetcher again, and a cached rejection would replay the error
    // without re-attempting the SW-cached fetch.
    void cached.catch(() => {
      if (offlineMatchesCache.get(key) === cached) offlineMatchesCache.delete(key);
    });
    // Bounded LRU: a long-lived tab issues many distinct queries; without a
    // cap this memo grows for the session lifetime. Map preserves insertion
    // order, so the first key is the oldest.
    if (offlineMatchesCache.size > 20) {
      const oldest = offlineMatchesCache.keys().next();
      if (!oldest.done) offlineMatchesCache.delete(oldest.value);
    }
  }
  return cached;
};

export const searchVersesOffline = async (
  query: string,
  take: number,
  skip: number,
  mushafId: number,
  versePagesOverride?: VersePages,
): Promise<SearchPage<VerseResult>> => {
  const { rows, total, names, versePages } = await getOfflineVerseMatches(
    query,
    mushafId,
    versePagesOverride,
  );
  const results = rows.slice(skip, skip + take).map((row) => ({
    verse_key: row.k,
    text_imlaei_simple: row.t,
    display_uthmani: row.d,
    page_number: versePages[row.k] ?? 1,
    chapter: {
      name_arabic: names.get(row.c)?.name_arabic ?? "",
      name_simple: names.get(row.c)?.name_simple ?? "",
    },
    Word: [],
  }));
  return { results, total };
};

export const searchChaptersOffline = async (query: string): Promise<SearchPage<SurahResult>> => {
  // Strict contains + numeric-id over the precached chapters.json. name_simple
  // is Latin, so its compare folds case; name_arabic stays strict (ADR 0007).
  const trimmed = query.trim();
  const normalized = normalizeDigits(trimmed);
  const numericId = /^\d+$/.test(normalized) ? parseInt(normalized, 10) : null;
  const isIdInRange = numericId !== null && numericId >= 1 && numericId <= 114;
  const lowered = trimmed.toLowerCase();
  const chapters = await loadChaptersJson();
  const filtered = chapters.filter(
    (c) =>
      (isIdInRange && c.id === numericId) ||
      c.name_arabic.includes(trimmed) ||
      c.name_simple.toLowerCase().includes(lowered),
  );
  return { results: filtered.slice(0, 10), total: filtered.length };
};

export const useSearch = (query: string, take = 10, skip = 0) => {
  const { mushafId } = useQuranMushaf();

  const verses = useQuery({
    queryKey: ["search-verses", query, take, skip, mushafId],
    queryFn: async (): Promise<SearchPage<VerseResult>> => {
      if (!query.trim()) return EMPTY_VERSES;
      return searchVersesOffline(query, take, skip, mushafId);
    },
    enabled: isSearchQueryValid(query),
    // Default networkMode ("online") pauses queries while navigator.onLine is
    // false — local search reads SW-cached immutable JSON, so run offline too.
    networkMode: "always",
  });

  const chapters = useSearchChapters(query);

  return {
    verses,
    chapters,
    isLoading: verses.isLoading || chapters.isLoading,
  };
};

// Chapters-only query for the full-results page, which pages verses
// separately via useSearchInfiniteVerses. Same fetchers and gates as the
// chapters half of useSearch above — extracted, not forked.
export const useSearchChapters = (query: string) =>
  useQuery({
    queryKey: ["search-chapters", query],
    queryFn: async (): Promise<SearchPage<SurahResult>> => {
      if (!query.trim()) return EMPTY_CHAPTERS;
      return searchChaptersOffline(query);
    },
    enabled: isSearchQueryValid(query),
    // Local chapters search reads precached JSON — run even while offline.
    networkMode: "always",
  });
