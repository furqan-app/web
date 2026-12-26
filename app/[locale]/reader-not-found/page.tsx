import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { LOCALES } from "@/i18n/locales.mjs";
import { Locale } from "@/app/types/config";

// Fixed non-ISR target for `withReaderPageGate` rewrites (ADR 0084).
// Calling `notFound()` inside a real `[locale]` route guarantees Next.js
// renders `app/[locale]/not-found.tsx` inside `app/[locale]/layout.tsx`
// (preserving locale, dir, Nav, and Return to Reading) without caching
// arbitrary invalid URLs under `.next/server/app/`.
export default async function ReaderNotFoundPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  if ((LOCALES as readonly string[]).includes(locale)) {
    setRequestLocale(locale);
  }
  notFound();
}
