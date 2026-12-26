import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { LOCALES } from "@/i18n/locales.mjs";
import { Locale } from "@/app/types/config";

// Catch-all inside `[locale]` so any unmatched URL under `/ar/*` or `/en/*`
// (e.g. `/en/nonexistent`) triggers `app/[locale]/not-found.tsx` with the
// matching locale catalogue instead of falling back to the root `app/not-found.tsx`.
export default async function LocaleCatchAllPage({
  params,
}: {
  params: Promise<{ locale: string; rest: string[] }>;
}) {
  const { locale } = await params;
  if ((LOCALES as readonly string[]).includes(locale)) {
    setRequestLocale(locale as Locale);
  }
  notFound();
}
