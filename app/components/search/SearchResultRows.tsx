import { Link } from "@/i18n/routing";
import { SurahResult, VerseResult } from "@types";
import { useLocale } from "next-intl";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral, getLanguageDirection } from "@utils/i18n";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { MouseEvent } from "react";

// Shared surah/verse result rows — one design, two surfaces. The overlay
// (SearchQueryResults) and the full-results page (SearchResultsPage) render
// these; only the resolved href and the navigate callback differ per caller.
// Callers resolve hrefs themselves: the overlay keeps its current
// default-edition surah links untouched, while the page resolves every page
// through the active edition's verse-pages map (ADR 0033). onNavigate receives
// the click event so callers that must hard-navigate offline (the page, via
// hardNavigateIfOffline) can preventDefault; plain closers stay assignable.

export function SearchSectionHeading({
  label,
  count,
  className = "mb-1.5",
}: {
  label: string;
  count?: string;
  className?: string;
}) {
  return (
    <div className={`${className} flex items-center gap-2.5 px-1`}>
      <span className="text-[11px] font-semibold text-primary dark:text-accent-foreground">
        {label}
      </span>
      {count !== undefined ? (
        <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
          {count}
        </span>
      ) : null}
      <span className="h-px flex-1 bg-[hsl(var(--chrome-hairline))]" aria-hidden="true" />
    </div>
  );
}

type SurahRowProps = {
  chapter: SurahResult;
  href: string;
  onNavigate?: (e: MouseEvent<Element>) => void;
};

export function SearchSurahRow({ chapter, href, onNavigate }: SurahRowProps) {
  const locale = useLocale();
  const t = useTranslations();
  const isRTL = getLanguageDirection(locale) === "rtl";
  const glyphCode = String(chapter.id).padStart(3, "0");
  const startPage = chapter.pages?.split("-")[0];
  const Chevron = isRTL ? ChevronLeft : ChevronRight;

  return (
    <Link
      href={href}
      onClick={(e) => onNavigate?.(e)}
      className="fq-focus-ring-inset group flex items-center justify-between gap-3 border-b fq-chrome-divider px-3.5 py-2.5 transition-colors duration-150 last:border-b-0 hover:bg-[hsl(var(--chrome-tonal)/0.45)] active:bg-[hsl(var(--chrome-tonal)/0.7)]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-7 flex-none place-items-center rounded-lg bg-[hsl(var(--chrome-tonal)/0.7)] text-[11px] font-medium tabular-nums text-muted-foreground">
          {toLocaleNumeral(chapter.id, locale)}
        </span>
        <div className="flex min-w-0 items-baseline gap-2">
          <span
            className="font-surahnames text-[21px] leading-none text-foreground"
            aria-hidden="true"
          >
            {glyphCode}
          </span>
          <span className="sr-only">
            {isRTL ? chapter.name_arabic : chapter.name_simple}
          </span>
          {!isRTL && (
            <span className="truncate text-xs font-medium text-muted-foreground">
              {chapter.name_simple}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-none items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
        {startPage ? (
          <span className="rounded-md bg-[hsl(var(--chrome-tonal)/0.6)] px-2 py-0.5">
            {t("page", "Page")} {toLocaleNumeral(Number(startPage), locale)}
          </span>
        ) : null}
        <Chevron
          className="size-3.5 text-muted-foreground/60 transition-transform duration-150 rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5"
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

type VerseRowProps = {
  verse: VerseResult;
  href: string;
  onNavigate?: (e: MouseEvent<Element>) => void;
};

export function SearchVerseRow({ verse, href, onNavigate }: VerseRowProps) {
  const locale = useLocale();
  const t = useTranslations();
  const isRTL = getLanguageDirection(locale) === "rtl";
  const [surahIdStr, ayahStr] = verse.verse_key.split(":");
  const surahId = Number(surahIdStr);
  const ayahNumber = Number(ayahStr);
  const glyphCode = Number.isFinite(surahId) ? String(surahId).padStart(3, "0") : "";
  const verseText =
    verse.Word.length > 0
      ? verse.Word.map((w) => w.qpc_uthmani_hafs).join(" ")
      : (verse.display_uthmani ?? "");

  return (
    <Link
      href={href}
      onClick={(e) => onNavigate?.(e)}
      className="fq-focus-ring-inset group block border-b fq-chrome-divider px-3.5 py-2.5 transition-colors duration-150 last:border-b-0 hover:bg-[hsl(var(--chrome-tonal)/0.45)] active:bg-[hsl(var(--chrome-tonal)/0.7)]"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {glyphCode ? (
            <span
              className="font-surahnames text-[17px] leading-none text-primary dark:text-accent-foreground"
              aria-hidden="true"
            >
              {glyphCode}
            </span>
          ) : null}
          <span className="sr-only">
            {isRTL ? verse.chapter.name_arabic : verse.chapter.name_simple}
          </span>
          {!isRTL && (
            <span className="truncate text-[11px] font-medium text-foreground">
              {verse.chapter.name_simple}
            </span>
          )}
          <span className="text-[11px] text-muted-foreground/60" aria-hidden="true">
            ·
          </span>
          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
            {t("verse", "Verse")} {toLocaleNumeral(ayahNumber, locale)}
          </span>
        </div>

        <span className="flex-none rounded-md bg-[hsl(var(--chrome-tonal)/0.6)] px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground">
          {t("page", "Page")} {toLocaleNumeral(verse.page_number, locale)}
        </span>
      </div>

      <p
        className="font-uthmanic line-clamp-2 text-right text-[15px] leading-[2.05] text-foreground/95"
        dir="rtl"
      >
        {verseText}
      </p>
    </Link>
  );
}
