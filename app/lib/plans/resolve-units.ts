/**
 * Server-only resolution of Quran structural units to canonical mushaf page
 * ranges (page-canonical engine, D3/ADR 0030, pinned to QCF V1 per ADR 0038/0066).
 * Reads static JSON indexes from `public/quran/` instead of runtime DB queries.
 */

import { getSurahs } from "@/app/hooks/get-surahs";
import {
  getStaticPageBounds,
  getStaticRubs,
  getStaticVerses,
  TOTAL_RUBS,
} from "@/app/lib/quran/static-data";
import { CANONICAL_PAGE_MUSHAF_ID } from "@/app/utils/mushaf-editions";

export type PageRange = { startPage: number; endPage: number };

const TOTAL_JUZS = 30;
const TOTAL_HIZBS = 60;
const TOTAL_SURAHS = 114;
const CANONICAL_PAGES_COUNT = 604;

type UnitIndexes = {
  pageToJuz: Map<number, number>;
  juzToRange: Map<number, PageRange>;
  hizbToRange: Map<number, PageRange>;
};

let unitIndexesPromise: Promise<UnitIndexes> | null = null;

function extendPageRange(
  map: Map<number, PageRange>,
  key: number,
  page: number,
): void {
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { startPage: page, endPage: page });
    return;
  }
  if (page < existing.startPage) existing.startPage = page;
  if (page > existing.endPage) existing.endPage = page;
}

async function buildUnitIndexes(): Promise<UnitIndexes> {
  const [pageBounds, verses] = await Promise.all([
    getStaticPageBounds(CANONICAL_PAGE_MUSHAF_ID),
    getStaticVerses(),
  ]);

  const pageToJuz = new Map<number, number>();
  const juzToRange = new Map<number, PageRange>();
  const hizbToRange = new Map<number, PageRange>();

  // Derive each canonical page's juz from its last verse (matches PageMetadata.juz_number
  // across all 604 pages, including boundary page 121 -> juz 7).
  for (const [pageStr, bound] of Object.entries(pageBounds)) {
    const page = Number(pageStr);
    const lastVerse = verses[bound.lastVerseKey];
    if (!Number.isInteger(page) || !lastVerse) continue;
    pageToJuz.set(page, lastVerse.juz_number);
    extendPageRange(juzToRange, lastVerse.juz_number, page);
  }

  for (const verse of Object.values(verses)) {
    extendPageRange(hizbToRange, verse.hizb_number, verse.page_number);
  }

  return { pageToJuz, juzToRange, hizbToRange };
}

function getUnitIndexes(): Promise<UnitIndexes> {
  if (!unitIndexesPromise) {
    unitIndexesPromise = buildUnitIndexes().catch((err) => {
      unitIndexesPromise = null;
      throw err;
    });
  }
  return unitIndexesPromise;
}

function parseBoundaryPage(pages: string | undefined, index: 0 | 1): number | null {
  if (!pages) return null;
  const part = pages.split("-")[index];
  const parsed = Number(part);
  return Number.isInteger(parsed) ? parsed : null;
}

export const getJuzPageRange = async (juzNumber: number): Promise<PageRange | null> => {
  if (!Number.isInteger(juzNumber) || juzNumber < 1 || juzNumber > TOTAL_JUZS) {
    return null;
  }
  const { juzToRange } = await getUnitIndexes();
  return juzToRange.get(juzNumber) ?? null;
};

/**
 * Reverse of getJuzPageRange — a page's juz number, for prefilling the
 * juz-range edit UI from a stored page-canonical target (D3: juz numbers are
 * never stored, only derived on demand for display).
 */
export const getPageJuzNumber = async (page: number): Promise<number | null> => {
  if (!Number.isInteger(page) || page < 1 || page > CANONICAL_PAGES_COUNT) {
    return null;
  }
  const { pageToJuz } = await getUnitIndexes();
  return pageToJuz.get(page) ?? null;
};

export const getHizbPageRange = async (hizbNumber: number): Promise<PageRange | null> => {
  if (!Number.isInteger(hizbNumber) || hizbNumber < 1 || hizbNumber > TOTAL_HIZBS) {
    return null;
  }
  const { hizbToRange } = await getUnitIndexes();
  return hizbToRange.get(hizbNumber) ?? null;
};

export const getRubPageRange = async (rubNumber: number): Promise<PageRange | null> => {
  if (!Number.isInteger(rubNumber) || rubNumber < 1 || rubNumber > TOTAL_RUBS) {
    return null;
  }
  const rubs = await getStaticRubs();
  const rub = rubs[rubNumber - 1];
  if (!rub) return null;
  return {
    startPage: rub.startVerse.page_number,
    endPage: rub.endVerse.page_number,
  };
};

export const getSurahPageRange = async (
  startSurah: number,
  endSurah: number = startSurah,
): Promise<PageRange | null> => {
  if (
    !Number.isInteger(startSurah) ||
    !Number.isInteger(endSurah) ||
    startSurah < 1 ||
    endSurah > TOTAL_SURAHS ||
    startSurah > endSurah
  ) {
    return null;
  }
  const surahs = await getSurahs();
  const startChapter = surahs.find((s) => s.id === startSurah);
  const endChapter = surahs.find((s) => s.id === endSurah);
  const startPage = parseBoundaryPage(startChapter?.pages, 0);
  const endPage = parseBoundaryPage(endChapter?.pages, 1);
  if (startPage === null || endPage === null) return null;
  return { startPage, endPage };
};
