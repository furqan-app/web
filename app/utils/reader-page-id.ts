import {
  MUSHAF_EDITIONS,
  MUSHAF_EDITION_IDS,
} from "@/app/utils/mushaf-editions";
import { DEFAULT_LOCALE } from "@/i18n/locales.mjs";

export const MAX_MUSHAF_PAGES = Math.max(
  ...MUSHAF_EDITION_IDS.map((id) => MUSHAF_EDITIONS[id].pagesCount),
);

/**
 * Parses a raw reader page route segment into a canonical page number
 * (`1..MAX_MUSHAF_PAGES`, currently <= 999). Rejects leading zeros (`01`),
 * decimals (`1.5`), scientific notation (`1e2`), hex (`0x10`),
 * percent-encoded digits (`%31`), Unicode digits, and out-of-range numbers.
 */
export function parseCanonicalPageId(raw: string): number | null {
  if (!/^[1-9]\d{0,2}$/.test(raw)) return null;
  const page = Number(raw);
  if (page < 1 || page > MAX_MUSHAF_PAGES) return null;
  return page;
}

/**
 * Returns the build-time static params for `/[locale]/pages/[id]` (ADR 0084):
 * - Default locale (`ar`): all `1..MAX_MUSHAF_PAGES` pages.
 * - Non-default locales: page `1` only (the Serwist offline fallback shell).
 */
export function getReaderStaticParams(locale: string): Array<{ id: string }> {
  if (locale === DEFAULT_LOCALE) {
    return Array.from({ length: MAX_MUSHAF_PAGES }, (_, i) => ({
      id: String(i + 1),
    }));
  }
  return [{ id: "1" }];
}
