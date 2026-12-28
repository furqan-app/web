"use client";

import { usePathname } from "@/i18n/routing";

const GRANT_PATH_RE = /\/mushaf\/([^/]+)(?:\/|$)/;

/**
 * Extract the grant id from either a locale-prefixed or locale-less pathname
 * under `/mushaf/[grant]`. Returns `null` on the `/mushaf` hub and all other routes.
 */
export const extractGrantIdFromPathname = (pathname?: string | null): string | null => {
  if (!pathname) return null;
  const match = pathname.match(GRANT_PATH_RE);
  return match ? match[1] : null;
};

/**
 * The locale-less base path for in-reader navigation links.
 * Returns "/mushaf/<grant>/pages" when the current route is a granted mushaf
 * view, otherwise "/pages". This keeps navigation (sidebar surah/rub links,
 * search results) inside the grant view instead of silently dropping the
 * viewer back to their own mushaf (ADR 0012).
 */
export const useReaderBasePath = (): string => {
  const pathname = usePathname();
  const grantId = extractGrantIdFromPathname(pathname);
  return grantId ? `/mushaf/${grantId}/pages` : "/pages";
};
