import { setRequestLocale } from "next-intl/server";
import { HomeHero } from "../components/home/HomeHero";
import { HomeSearchSection } from "../components/home/HomeSearchSection";
import { getSurahs } from "../hooks/get-surahs";
import { Locale } from "../types/config";
import { getLanguageDirection } from "../utils/i18n";
import { PageShell } from "../components/ui/PageShell";

// Bounds Hostinger CDN edge-cache poisoning to a 5-minute window instead of
// Next's default 1-year s-maxage (see ADR 0035).
export const revalidate = 300;

export default async function Home({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const surahs = await getSurahs();
  const isRTL = getLanguageDirection(locale) === "rtl";

  return (
    <PageShell maxWidth="5xl" className="min-h-screen">
      <HomeHero isRTL={isRTL} />
      <HomeSearchSection surahs={surahs} />
    </PageShell>
  );
}
