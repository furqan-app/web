"use client";

import { SurahResult } from "@types";
import useTranslations from "@hooks/use-translations";
import { useLocale } from "next-intl";
import { toLocaleNumeral, getLanguageDirection } from "@utils/i18n";
import { Link } from "@/i18n/routing";
import { useReaderBasePath } from "@hooks/use-reader-base-path";
import { useSidebar } from "@/app/contexts/SidebarContext";
import { useReaderNavigation, handleReaderJump } from "@/app/contexts/ReaderNavigationContext";
import { cn } from "@/lib/utils";

type SurahNumberStarProps = {
  label: string;
  compact?: boolean;
  isActive?: boolean;
};

export const SurahNumberStar = ({ label, compact, isActive }: SurahNumberStarProps) => (
  <span
    aria-hidden="true"
    className={cn(
      "relative grid shrink-0 place-items-center",
      compact ? "size-8" : "size-10",
      isActive ? "text-accent-foreground" : "text-primary",
    )}
  >
    <svg viewBox="0 0 36 36" className="absolute inset-0 size-full" fill="none" stroke="currentColor" strokeWidth="1.25">
      <rect x="5.5" y="5.5" width="25" height="25" rx="2.5" />
      <rect x="5.5" y="5.5" width="25" height="25" rx="2.5" transform="rotate(45 18 18)" />
    </svg>
    <span className={cn("relative font-medium tabular-nums text-foreground", compact ? "text-[11px]" : "text-xs")}>{label}</span>
  </span>
);

type Props = {
  surah: SurahResult;
  isActive?: boolean;
  variant?: "card" | "compact";
};

export const SurahListItem = ({ surah, isActive, variant = "card" }: Props) => {
  const locale = useLocale();
  const t = useTranslations();
  const basePath = useReaderBasePath();
  const { setOpen, setPinnedSurahId, notifyNavigating } = useSidebar();
  const { jumpTo } = useReaderNavigation();

  const isRTL = getLanguageDirection(locale) === "rtl";
  const surahStartingPage = Number(surah.pages.split("-")[0]);
  const glyphCode = String(surah.id).padStart(3, "0");
  const surahNumberLabel = toLocaleNumeral(surah.id, locale);

  const revelationLabel =
    surah.revelation_place === "makkah"
      ? t("revelation.makkah", "Meccan")
      : t("revelation.madinah", "Medinan");

  const versesLabel = `${toLocaleNumeral(surah.verses_count, locale)} ${
    surah.verses_count > 10
      ? t("count_verses", "Verses")
      : t("verses", "Verses")
  }`;

  const linkAriaLabel = isRTL
    ? `${t("surah", "سورة")} ${surah.name_arabic}`
    : `${t("surah", "Surah")} ${surah.name_simple}`;

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    notifyNavigating?.();
    setOpen(false);
    if (handleReaderJump(e, jumpTo, surahStartingPage)) {
      setPinnedSurahId(surah.id);
    }
  };

  if (variant === "compact") {
    return (
      <Link
        locale={locale}
        href={`${basePath}/${surahStartingPage}`}
        aria-label={linkAriaLabel}
        aria-current={isActive ? "page" : undefined}
        onClick={handleClick}
        data-surah-id={surah.id}
        className={cn(
          "group fq-focus-ring-inset fq-hover-nudge relative flex items-center gap-3 px-4 py-2.5",
          isActive && "bg-primary/10",
        )}
      >
        {isActive && (
          <span
            className="absolute inset-y-2 start-0 w-[3px] rounded-e-full bg-accent-foreground"
            aria-hidden="true"
          />
        )}
        <SurahNumberStar label={surahNumberLabel} compact isActive={isActive} />

        {/* Surah Name + Compact Metadata */}
        <div className="flex-1 min-w-0">
          {isRTL ? (
            <div className="font-surahnames text-[22px] text-foreground leading-none">
              {glyphCode}
            </div>
          ) : (
            <div className="font-medium text-[13px] text-foreground leading-tight truncate">
              {surah.name_simple}
            </div>
          )}
          <div className="mt-1 flex items-center gap-2 text-[11px] leading-none text-muted-foreground">
            <span>{revelationLabel}</span>
            <span>{versesLabel}</span>
          </div>
        </div>

        {/* Starting Page */}
        <span className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground">
          {t("page", "Page")} {toLocaleNumeral(surahStartingPage, locale)}
        </span>
      </Link>
    );
  }

  return (
    <Link
      locale={locale}
      href={`${basePath}/${surahStartingPage}`}
      aria-label={linkAriaLabel}
      aria-current={isActive ? "page" : undefined}
      onClick={handleClick}
      data-surah-id={surah.id}
      className={cn(
        "fq-card fq-focus-ring fq-hover-lift relative isolate flex h-full flex-col overflow-hidden",
        isActive && "border-primary/50",
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-0 -z-10 w-28 bg-foreground opacity-[0.09] dark:opacity-[0.12] [mask-image:url(/images/surah-ornament.png)] [mask-position:bottom_left] [mask-repeat:no-repeat] [mask-size:cover] ltr:-scale-x-100"
      />
      <div className="flex min-w-0 flex-1 items-center gap-3 p-3.5 sm:p-4">
        <SurahNumberStar label={surahNumberLabel} />
        <div className="min-w-0 flex-1">
          {isRTL ? (
            <div dir="rtl" className="pt-0.5 font-surahnames text-[26px] leading-none text-foreground sm:text-[28px]">{glyphCode}</div>
          ) : (
            <div className="break-words text-[13px] font-medium leading-tight text-foreground">{surah.name_simple}</div>
          )}
        </div>
        <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted-foreground">
          {revelationLabel}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3.5 py-2 text-xs tabular-nums text-muted-foreground sm:px-4">
        <span>{versesLabel}</span>
        <span>{t("page", "Page")} {toLocaleNumeral(surahStartingPage, locale)}</span>
      </div>
    </Link>
  );
};
