"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BookOpen, FileText, Search, SearchX, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/routing";
import { SurahResult } from "@types";
import { useReaderBasePath } from "@hooks/use-reader-base-path";
import { useReaderNavigation, handleReaderJump } from "@contexts/ReaderNavigationContext";
import { useVersePages } from "@hooks/use-verse-pages";
import { useJuzStarts } from "@hooks/use-juz-starts";
import {
  jumpRows,
  NAV_SEARCH,
  pageOfVerseKey,
  parseNavQuery,
  rangeHint,
  surahMatchesQuery,
} from "@utils/nav-search";
import { toLocaleNumeral } from "@utils/i18n";
import { SurahList } from "@components/SurahList";

type Props = {
  surahs: SurahResult[];
  query: string;
  onQueryChange: (value: string) => void;
};

// Navigation search for the home page: filters the surah index by name/number
// and offers Juz/Page jump rows. Verse-text search stays in the global nav
// SearchBar — this surface never queries an API.
export const HomeSearch = ({ surahs, query, onQueryChange }: Props) => {
  const t = useTranslations("home");
  const locale = useLocale();
  const router = useRouter();
  const basePath = useReaderBasePath();
  const { jumpTo } = useReaderNavigation();

  // Lazy: the ~73KB verse-pages map is only fetched once a juz intent
  // appears; page jumps need no data at all.
  const parsed = useMemo(() => parseNavQuery(query), [query]);
  const needsJuzData =
    parsed.number !== null &&
    parsed.number >= 1 &&
    parsed.number <= NAV_SEARCH.juzCount &&
    (parsed.prefix === "juz" || parsed.prefix === null);
  const { data: juzStarts } = useJuzStarts(needsJuzData);
  const { data: versePages } = useVersePages(needsJuzData);

  const rows = useMemo(() => jumpRows(parsed), [parsed]);
  const filtered = useMemo(
    () => (parsed.text ? surahs.filter((s) => surahMatchesQuery(s, parsed)) : surahs),
    [surahs, parsed],
  );
  const hint = rangeHint(parsed);
  const isFiltering = parsed.text.length > 0;

  // null = not resolvable yet (juz data still loading) — rows render without
  // a page and Enter skips them rather than navigating to a wrong target.
  const rowPage = (kind: "juz" | "page", n: number): number | null => {
    if (kind === "page") return n;
    const start = juzStarts?.find((j) => j.juz === n);
    if (!start) return null;
    return pageOfVerseKey(versePages, start.verse_key, start.defaultPage);
  };

  const navigateToPage = (page: number) => router.push(`${basePath}/${page}`);

  // Enter activates the most specific target: first jump row, else first surah.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      onQueryChange("");
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const firstRow = rows[0];
    if (firstRow) {
      const page = rowPage(firstRow.kind, firstRow.n);
      if (page !== null) navigateToPage(page);
      return;
    }
    const firstSurah = filtered[0];
    if (firstSurah) navigateToPage(Number(firstSurah.pages.split("-")[0]));
  };

  const showIndex = !isFiltering || filtered.length > 0 || rows.length === 0;

  return (
    <section aria-label={t("searchLabel")} className="min-w-0">
      <div className="space-y-3">
        <div className="space-y-3 lg:space-y-4">
          <header className="flex min-h-8 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold text-foreground">{t("indexTitle")}</h2>
            <p className="text-xs tabular-nums text-muted-foreground">{t("indexCount", { count: toLocaleNumeral(surahs.length, locale) })}</p>
          </header>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute start-3 size-4 text-muted-foreground"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchInputLabel")}
              dir={query ? "auto" : undefined}
              className="fq-focus-ring min-h-12 w-full rounded-xl border border-border bg-secondary ps-10 pe-12 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {isFiltering && (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                aria-label={t("searchClear")}
                className="fq-focus-ring absolute end-0 grid size-12 place-items-center rounded-xl text-muted-foreground"
              >
                <X className="size-4" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>

        {/* Live result count */}
        {isFiltering && filtered.length > 0 && (
          <p className="mt-1.5 text-xs text-muted-foreground" role="status">
            {t("resultsCount", {
              count: filtered.length,
              n: toLocaleNumeral(filtered.length, locale),
            })}
          </p>
        )}

        {/* Out-of-range hint ("page 999" → Pages 1–604) */}
        {hint && (
          <p className="mt-1.5 text-xs text-muted-foreground" role="status">
            {hint === "juz"
              ? t("juzRangeHint", {
                  min: toLocaleNumeral(1, locale),
                  max: toLocaleNumeral(NAV_SEARCH.juzCount, locale),
                })
              : t("pageRangeHint", {
                  min: toLocaleNumeral(1, locale),
                  max: toLocaleNumeral(NAV_SEARCH.lastPage, locale),
                })}
          </p>
        )}

        {/* Bare prefix guidance prompt ("جزء" → اكتب رقم الجزء (١–٣٠) للانتقال) */}
        {parsed.barePrefix && (
          <p className="mt-1.5 text-xs text-accent-foreground font-medium" role="status">
            {parsed.barePrefix === "juz"
              ? t("juzPrompt", {
                  min: toLocaleNumeral(1, locale),
                  max: toLocaleNumeral(NAV_SEARCH.juzCount, locale),
                })
              : t("pagePrompt", {
                  min: toLocaleNumeral(1, locale),
                  max: toLocaleNumeral(NAV_SEARCH.lastPage, locale),
                })}
          </p>
        )}

        {/* Jump rows — suggestions only, never auto-committed */}
        {rows.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1.5">
            {rows.map((row) => {
              const isJuz = row.kind === "juz";
              const Icon = isJuz ? BookOpen : FileText;
              const page = rowPage(row.kind, row.n);
              return (
                <li key={row.kind}>
                  <Link
                    href={`${basePath}/${page ?? 1}`}
                    locale={locale}
                    aria-disabled={page === null}
                    onClick={(e) => {
                      // Juz data still loading — inert rather than wrong.
                      if (page === null) {
                        e.preventDefault();
                        return;
                      }
                      handleReaderJump(e, jumpTo, page);
                    }}
                    className="fq-focus-ring fq-hover-lift flex min-h-11 items-center gap-2.5 px-3 py-2 rounded-xl border border-border bg-card text-sm text-foreground"
                  >
                    <Icon className="size-4 shrink-0 text-accent-foreground" strokeWidth={1.7} aria-hidden="true" />
                    {isJuz
                      ? page !== null
                        ? t("juzRow", {
                            n: toLocaleNumeral(row.n, locale),
                            page: toLocaleNumeral(page, locale),
                          })
                        : t("juzRowShort", { n: toLocaleNumeral(row.n, locale) })
                      : t("pageRow", { n: toLocaleNumeral(row.n, locale) })}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!showIndex ? null : filtered.length > 0 ? (
        <SurahList surahs={filtered} className="mt-3" />
      ) : (
        isFiltering && !parsed.barePrefix && (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="fq-well grid size-12 place-items-center rounded-2xl text-muted-foreground">
              <SearchX className="size-6" strokeWidth={1.6} />
            </span>
            <p className="text-sm font-medium text-foreground">{t("noMatches")}</p>
            <p className="max-w-xs text-xs text-muted-foreground">{t("verseSearchHint")}</p>
          </div>
        )
      )}
    </section>
  );
};
