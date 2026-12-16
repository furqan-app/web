import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import { DEFAULT_LOCALE, LOCALES } from "@/i18n/locales.mjs";
import { parseCanonicalPageId } from "@/app/utils/reader-page-id";
import { CustomMiddleware } from "./pipe";

const LOCALE_SET = new Set<string>(LOCALES);
const NEXT_INTL_LOCALE_HEADER = "X-NEXT-INTL-LOCALE";

/**
 * Extracts the raw (undecoded) pathname from `req.url` so percent-encoded
 * segments like `/en/pages/%31` are caught before URL decoding normalizes them.
 */
function getRawPathname(req: NextRequest): string {
  try {
    return new URL(req.url).pathname;
  } catch {
    return req.nextUrl.pathname;
  }
}

function rewriteToReaderNotFound(req: NextRequest, locale: string) {
  const requestHeaders = new Headers(req.headers);
  // Since this gate short-circuits `withIntl`, set next-intl's locale header
  // explicitly while preserving upstream headers such as `x-request-id`.
  requestHeaders.set(NEXT_INTL_LOCALE_HEADER, locale);
  return NextResponse.rewrite(new URL(`/${locale}/reader-not-found`, req.url), {
    request: { headers: requestHeaders },
  });
}

function resolveCookieLocale(req: NextRequest): string {
  const cookieLocale = req.cookies.get("NEXT_LOCALE")?.value;
  return cookieLocale && LOCALE_SET.has(cookieLocale)
    ? cookieLocale
    : DEFAULT_LOCALE;
}

/**
 * Middleware canonical page-ID gate (ADR 0084).
 *
 * Next.js 14 App Router caches `notFound()` responses from ISR routes
 * (`dynamicParams = true`, `revalidate = 300`) to `.next/server/app/`.
 * This gate intercepts non-canonical or out-of-range `/{locale}/pages/{id}`
 * requests (and temporarily disabled `/pages/vertical`) BEFORE App Router
 * routing and rewrites them to `/{locale}/reader-not-found`, which invokes
 * `app/[locale]/not-found.tsx` inside `app/[locale]/layout.tsx` (HTTP 404,
 * right locale/dir, Nav, and Return to Reading) with zero ISR disk writes.
 */
export const withReaderPageGate = (middleware: CustomMiddleware) => {
  return async (
    req: NextRequest,
    event: NextFetchEvent,
    response: NextResponse,
  ) => {
    const rawPathname = getRawPathname(req);

    // Match `/{locale}/pages/{segment}` (optional trailing slash).
    // Note: `/pages/vertical` is intentionally NOT exempted here — it is
    // temporarily disabled until vertical mode is revived (Issue #234).
    const localizedMatch = rawPathname.match(/^\/([^/]+)\/pages\/([^/]+)\/?$/);
    if (localizedMatch) {
      const [, locale, rawSegment] = localizedMatch;
      if (LOCALE_SET.has(locale) && parseCanonicalPageId(rawSegment) === null) {
        return rewriteToReaderNotFound(req, locale);
      }
      return middleware(req, event, response);
    }

    // Match unprefixed `/pages/{segment}` (e.g. legacy lastReadPage redirects).
    const unprefixedMatch = rawPathname.match(/^\/pages\/([^/]+)\/?$/);
    if (unprefixedMatch) {
      const [, rawSegment] = unprefixedMatch;
      if (parseCanonicalPageId(rawSegment) === null) {
        return rewriteToReaderNotFound(req, resolveCookieLocale(req));
      }
    }

    return middleware(req, event, response);
  };
};
