"use client";

import { useId } from "react";
import { ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { SurahResult } from "@types";
import { Link } from "@/i18n/routing";
import { useLastReadPage } from "@/app/contexts/LastReadPageContext";
import { useReaderBasePath } from "@/app/hooks/use-reader-base-path";
import { useReaderNavigation, handleReaderJump } from "@/app/contexts/ReaderNavigationContext";
import { getLanguageDirection, toLocaleNumeral } from "@/app/utils/i18n";
import { NAV_SEARCH } from "@/app/utils/nav-search";

type Props = {
  surahs: SurahResult[];
};

export const HomeContinueReadingCard = ({ surahs }: Props) => {
  const locale = useLocale();
  const t = useTranslations();
  const basePath = useReaderBasePath();
  const { lastReadPage } = useLastReadPage();
  const { jumpTo } = useReaderNavigation();
  const locationId = useId();
  const isRTL = getLanguageDirection(locale) === "rtl";

  // Find the surah containing lastReadPage
  const currentSurah =
    surahs.find((s) => {
      const [start, end] = s.pages.split("-").map(Number);
      return lastReadPage >= start && lastReadPage <= (end ?? start);
    }) ?? surahs[0];

  const glyphCode = currentSurah ? String(currentSurah.id).padStart(3, "0") : "001";
  const pageLabel = `${t("page")} ${toLocaleNumeral(lastReadPage, locale)}`;

  return (
    <Link
      href={`${basePath}/${lastReadPage}`}
      locale={locale}
      aria-label={t("home.resumeReading")}
      aria-describedby={locationId}
      onClick={(e) => handleReaderJump(e, jumpTo, lastReadPage)}
      className="fq-focus-ring-inset relative isolate flex min-h-32 items-center justify-between gap-4 overflow-hidden bg-primary px-5 py-4 text-start text-primary-foreground lg:h-full lg:rounded-[20px] lg:px-6"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-0 -z-10 w-56 bg-current opacity-[0.14] [mask-image:url(/images/surah-ornament.png)] [mask-position:bottom_left] [mask-repeat:no-repeat] [mask-size:cover] ltr:-scale-x-100 sm:w-72"
      />
      <span id={locationId} className="sr-only">
        {isRTL ? `${currentSurah?.name_arabic}، ${pageLabel}` : `${currentSurah?.name_simple}, ${pageLabel}`}
      </span>
      <span aria-hidden="true" className="block min-w-0">
        <span className="block text-xs font-medium">{t("home.lastLocation")}</span>
        <span className="mt-1.5 block">
          {isRTL ? (
            <span dir="rtl" className="font-surahnames text-[34px] leading-none">{glyphCode}</span>
          ) : (
            <span className="break-words text-sm font-semibold leading-snug">{currentSurah?.name_simple}</span>
          )}
        </span>
        <span className="mt-1 block text-xs tabular-nums">
          {t("home.pageOf", { page: toLocaleNumeral(lastReadPage, locale), total: toLocaleNumeral(NAV_SEARCH.lastPage, locale) })}
        </span>
        <span className="mt-2 block h-1 w-40 overflow-hidden rounded-full bg-primary-foreground/20">
          <span className="block h-full rounded-full bg-primary-foreground/80" style={{ width: `${Math.min(100, (lastReadPage / NAV_SEARCH.lastPage) * 100)}%` }} />
        </span>
      </span>
      <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full bg-accent text-xs font-medium text-accent-foreground sm:size-auto sm:min-h-10 sm:px-4">
        <span className="hidden sm:inline">{t("home.resumeReading")}</span>
        <ArrowRight className="size-4 shrink-0 rtl:rotate-180" strokeWidth={1.8} />
      </span>
    </Link>
  );
};
