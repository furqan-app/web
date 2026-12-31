import { getTranslations, setRequestLocale } from "next-intl/server";
import { HomeSearchSection } from "../components/home/HomeSearchSection";
import { getSurahs } from "../hooks/get-surahs";
import { Locale } from "../types/config";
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

  const [surahs, t] = await Promise.all([getSurahs(), getTranslations("home")]);

  return (
    <PageShell maxWidth="6xl">
      <HomeSearchSection
        surahs={surahs}
        heading={
          <h1 id="home-reading-title" className="text-lg font-semibold tracking-tight text-foreground md:text-xl">
            {t("readingTitle")}
          </h1>
        }
      />
    </PageShell>
  );
}
