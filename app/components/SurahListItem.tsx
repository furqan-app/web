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

type MedallionProps = {
  label: string;
  compact?: boolean;
  isActive?: boolean;
};

const SurahNumberMedallion = ({ label, compact, isActive }: MedallionProps) => (
  <div className={cn("relative flex-none grid place-items-center", compact ? "size-8" : "size-10")}>
    <svg
      viewBox="0 0 36 36"
      className={cn(
        "absolute inset-0 size-full transition-colors duration-150",
        isActive
          ? "text-accent-foreground"
          : "text-primary/70 group-hover:text-accent-foreground",
      )}
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="5.5"
        y="5.5"
        width="25"
        height="25"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.25"
        className="fill-[hsl(var(--well)/var(--well-alpha))]"
      />
      <rect
        x="5.5"
        y="5.5"
        width="25"
        height="25"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.25"
        transform="rotate(45 18 18)"
        className="fill-[hsl(var(--well)/var(--well-alpha))]"
      />
    </svg>
    <span
      className={cn(
        "relative z-10 font-medium tabular-nums text-foreground",
        compact ? "text-[11px]" : "text-xs",
      )}
    >
      {label}
    </span>
  </div>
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
          "group fq-focus-ring-inset relative flex items-center gap-3 px-4 py-2.5 transition-colors duration-150",
          isActive
            ? "bg-primary/10"
            : "hover:bg-[hsl(var(--well)/var(--well-alpha))]",
        )}
      >
        {isActive && (
          <span
            className="absolute inset-y-2 start-0 w-[3px] rounded-e-full bg-accent-foreground"
            aria-hidden="true"
          />
        )}
        <SurahNumberMedallion label={surahNumberLabel} compact isActive={isActive} />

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
          <div className="mt-1 flex items-center gap-1.5 text-[11px] leading-none text-muted-foreground">
            <span>{revelationLabel}</span>
            <span aria-hidden="true">·</span>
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
      // RTL cards show only the calligraphic glyph — without this the link's
      // accessible name is the digit string ("067"), not the surah.
      aria-label={linkAriaLabel}
      aria-current={isActive ? "page" : undefined}
      onClick={handleClick}
      data-surah-id={surah.id}
      className={cn(
        "group fq-card flex flex-col hover:border-primary/50 transition-all duration-150 relative overflow-hidden",
        isActive && "border-primary/50 bg-primary/5",
      )}
    >
      {/* Upper Stage: Star Medallion + Calligraphic Name + Revelation Tag */}
      <div className="p-3.5 sm:p-4 flex items-center justify-between gap-3 flex-1 min-w-0">
        <SurahNumberMedallion label={surahNumberLabel} isActive={isActive} />

        {/* Surah Name */}
        <div className="flex-1 min-w-0">
          {isRTL ? (
            <div className="font-surahnames text-[26px] sm:text-[28px] text-foreground leading-none pt-0.5">
              {glyphCode}
            </div>
          ) : (
            <div className="font-medium text-[13px] text-foreground leading-tight">
              {surah.name_simple}
            </div>
          )}
        </div>

        {/* Revelation Tag */}
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium border border-border/60 bg-[hsl(var(--well)/var(--well-alpha))] text-muted-foreground leading-none shrink-0">
          {revelationLabel}
        </span>
      </div>

      {/* Recessed Footer Well: Verse Count & Starting Page Landmark */}
      <div className="px-3.5 py-1.5 border-t border-border/50 bg-[hsl(var(--well)/var(--well-alpha))] flex items-center justify-between text-[11px] text-muted-foreground/80">
        <span>{versesLabel}</span>
        <span>
          {t("page", "Page")} {toLocaleNumeral(surahStartingPage, locale)}
        </span>
      </div>
    </Link>
  );
};
