import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { ReaderPage } from "@/app/components/reader/ReaderPage";
import { Locale } from "@/app/types/config";
import {
  getReaderStaticParams,
  parseCanonicalPageId,
} from "@/app/utils/reader-page-id";
import { LOCALES } from "@/i18n/locales.mjs";

// Bounds Hostinger CDN edge-cache poisoning to a 5-minute window instead of
// Next's default 1-year s-maxage (see ADR 0035).
export const revalidate = 300;
// Non-default locales render pages 2..MAX_MUSHAF_PAGES on demand via ISR
// (ADR 0084). Invalid/non-canonical page IDs are rejected upstream by
// `withReaderPageGate` in middleware.ts so Next.js never caches 404s to disk.
export const dynamicParams = true;

// Default locale (`ar`) pre-renders all 604 pages at build time for zero cold
// latency on the majority locale; non-default locales pre-render page 1 only
// (the Serwist offline fallback shell) so build cost stays flat at 604 + (N-1)
// across 10–20+ locales. See ADR 0084 and ADR 0033.
export async function generateStaticParams({
  params,
}: {
  params: { locale: string };
}) {
  return getReaderStaticParams(params.locale);
}

type QuranPageByIdProps = {
  params: Promise<{ id: string; locale: Locale }>;
};

const QuranPageById = async ({
  params,
}: QuranPageByIdProps) => {
  const { id: pageId, locale } = await params;
  // Defense-in-depth behind `withReaderPageGate`: reject unknown locales or
  // non-canonical/out-of-range page IDs before reading static page JSON.
  if (!(LOCALES as readonly string[]).includes(locale)) {
    notFound();
  }
  const parsedPageId = parseCanonicalPageId(pageId);
  if (parsedPageId === null) {
    notFound();
  }

  setRequestLocale(locale);

  return (
    <ReaderPage
      pageId={String(parsedPageId)}
      locale={locale}
      basePath={`/${locale}/pages`}
    />
  );
};

export default QuranPageById;
