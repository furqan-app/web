/**
 * Client-safe pure helper for approximate juz equivalents.
 * Kept separate from dashboard.ts (which imports server-only verse-index.ts / fs).
 */

import { MUSHAF_LAST_PAGE } from "@/app/constants/plans";

/**
 * Converts a page count into an approximate juz count (30 juz across 604 pages),
 * rounded to one decimal place.
 */
export const pagesToJuzEquivalent = (pages: number): number => {
  if (pages <= 0) return 0;
  return Math.round(((pages * 30) / MUSHAF_LAST_PAGE) * 10) / 10;
};
