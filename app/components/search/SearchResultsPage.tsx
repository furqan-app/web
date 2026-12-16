"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { Loader2, Search, SearchX, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { highlight } from "@utils/highlight";
import { isSearchQueryValid } from "@/app/constants/search";
import { useSearchChapters } from "@hooks/use-search";
import { useSearchInfiniteVerses } from "@hooks/use-search-infinite";
import { useVersePages } from "@hooks/use-verse-pages";
import { useReaderBasePath } from "@hooks/use-reader-base-path";
import { hardNavigateIfOffline } from "@/app/utils/platform";
import { SearchSectionHeading, SearchSurahRow, SearchVerseRow } from "./SearchResultRows";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import type { MouseEvent, ReactNode } from "react";

// Same shape for idle, loading, empty and error so the page never
// restructures itself as the query changes — only its contents do
// (mirrors the overlay's SearchState in SearchBar.tsx).
const ResultsState = ({
  icon,
  title,
  hint,
  action,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) => (
  <EmptyStateCard
    variant="plain"
    icon={icon}
    title={title}
    hint={hint}
    action={action}
  />
);

// Skeleton mirrors a verse row's two lines so the loading state does not
// restructure the list the moment a chunk lands.
const VerseRowSkeleton = () => (
  <div className="border-b border-border/70 px-4 py-2 animate-pulse" aria-hidden="true">
    <div className="h-3 w-28 rounded bg-muted" />
    <div className="mt-2 h-5 w-3/4 rounded bg-muted ms-auto" />
  </div>
);

export default function SearchResultsPage() {
  const t = useTranslations();
  // Placeholder-bearing count copy goes through next-intl directly with
  // values — the project wrapper calls t(key) with no values (i18n.md).
  const tSearch = useNextIntlTranslations("search");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const basePath = useReaderBasePath();
  // The surah section waits on this map too: rendering surah links before it
  // resolves would fall back to the raw default-edition chapter.pages range
  // (ADR 0033 — 56 verses paginate differently per edition), so the map
  // pending joins the loading state and a map failure joins the error state.
  const {
    data: versePages,
    isLoading: isVersePagesLoading,
    isError: isVersePagesError,
    refetch: refetchVersePages,
  } = useVersePages();

  // Seeded client-side from ?q= so the server route stays static (no
  // searchParams read at SSR — that would force dynamic rendering).
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(() => urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(() => urlQuery);
  const lastSyncedUrlQueryRef = useRef(urlQuery);

  // Sync incoming ?q= changes when navigating from the persistent Nav SearchBar
  // while already mounted on /search (soft navigation updates searchParams
  // without remounting this page).
  useEffect(() => {
    if (urlQuery === lastSyncedUrlQueryRef.current) return;
    lastSyncedUrlQueryRef.current = urlQuery;
    setQuery(urlQuery);
    setDebouncedQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 500);
    return () => clearTimeout(timer);
  }, [query]);

  // Keep ?q= shareable across refresh without growing browser history —
  // replaceState adds no entry, so back-button stepping through refinements
  // is explicitly not promised.
  useEffect(() => {
    lastSyncedUrlQueryRef.current = debouncedQuery;
    const path = window.location.pathname;
    window.history.replaceState(
      null,
      "",
      debouncedQuery ? `${path}?q=${encodeURIComponent(debouncedQuery)}` : path,
    );
  }, [debouncedQuery]);

  const chapters = useSearchChapters(debouncedQuery);
  const verses = useSearchInfiniteVerses(debouncedQuery);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = verses;
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        fetchNextPage();
      }
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const queryValid = isSearchQueryValid(debouncedQuery);
  const isLoading = chapters.isLoading || verses.isLoading || isVersePagesLoading;
  const isError = chapters.isError || verses.isError || isVersePagesError;
  const surahs = chapters.data?.results ?? [];
  const items = (verses.data?.pages ?? []).flatMap((page) => page.results);
  const total = verses.data?.pages[0]?.total ?? 0;

  const retry = () => {
    if (chapters.isError) chapters.refetch();
    if (verses.isError) verses.refetch();
    if (isVersePagesError) refetchVersePages();
  };

  // Offline taps are RSC soft-navs, which fail for pages whose payload was
  // never cached — hard-navigate so the SW serves the precached shell instead
  // of error.tsx (platform.ts contract, same as the overlay's More-results
  // link). SELF entry only: grant links stay online-only soft nav (ADR 0012).
  const hardNavIfSelf = (href: string) =>
    basePath === "/pages"
      ? (e: MouseEvent<Element>) => hardNavigateIfOffline(e, `/${locale}${href}`)
      : undefined;

  return (
    <PageShell>
      <PageHeader title={t("search.pageTitle", "Search results")} />

      <div className="relative mb-5">
        <Search
          className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        {isLoading ? (
          <div className="absolute end-3 top-1/2 -translate-y-1/2 z-10">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : query.length > 0 ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="fq-chrome-btn fq-focus-ring absolute end-1.5 top-1/2 -translate-y-1/2 z-10 size-7"
            aria-label={t("search.clear", "Clear search")}
          >
            <X className="size-3.5" strokeWidth={1.8} />
          </button>
        ) : null}
        <Input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("search.pagePlaceholder", "Search the Quran…")}
          aria-label={t("search.pagePlaceholder", "Search the Quran…")}
          className="h-10 ps-10 pe-10 rounded-xl bg-card border fq-chrome-divider text-[13px] placeholder:text-[12px] focus-visible:ring-1 focus-visible:ring-primary/40"
        />
      </div>

      {!queryValid ? (
        <ResultsState
          icon={<Search className="size-6" strokeWidth={1.6} />}
          title={t("search.idleTitle", "Search the Quran")}
          hint={t("search.idleHint", "Type a surah name, number, or words from a verse.")}
        />
      ) : isError ? (
        <ResultsState
          icon={<SearchX className="size-6" strokeWidth={1.6} />}
          title={t("search.errorTitle", "Search failed")}
          hint={t("search.errorHint", "Check your connection and try again.")}
          action={
            <button
              onClick={retry}
              className="fq-chrome-btn fq-focus-ring rounded-lg px-4 py-2 min-h-11 text-sm font-medium"
            >
              {t("search.retry", "Retry")}
            </button>
          }
        />
      ) : isLoading ? (
        <div
          aria-hidden="true"
          className="overflow-hidden rounded-2xl border fq-chrome-divider bg-card"
        >
          <VerseRowSkeleton />
          <VerseRowSkeleton />
          <VerseRowSkeleton />
          <VerseRowSkeleton />
          <VerseRowSkeleton />
        </div>
      ) : surahs.length === 0 && items.length === 0 ? (
        <ResultsState
          icon={<SearchX className="size-6" strokeWidth={1.6} />}
          title={t("search.noResults", "Nothing found")}
          hint={t("search.noResultsHint", "Try a different spelling, or search by surah number.")}
        />
      ) : (
        <div className="space-y-5">
          {surahs.length > 0 && (
            <section aria-label={t("surahs", "Surahs")}>
              <SearchSectionHeading
                className="mb-2"
                label={t("surahs", "Surahs")}
                count={toLocaleNumeral(surahs.length, locale)}
              />
              <div className="overflow-hidden rounded-2xl border fq-chrome-divider bg-card">
                {surahs.map((chapter) => {
                  // Edition-resolved first page (ADR 0033). The section only
                  // renders once the map is loaded (skeletons until then, the
                  // error state when it fails), so no default-edition fallback;
                  // the generated map covers all 114 chapters, so the key below
                  // is always present when this renders.
                  const href = `${basePath}/${versePages?.[`${chapter.id}:1`]}`;
                  return (
                    <SearchSurahRow
                      key={chapter.id}
                      chapter={chapter}
                      href={href}
                      onNavigate={hardNavIfSelf(href)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {items.length > 0 && (
            <section aria-label={t("verses", "Verses")}>
              <SearchSectionHeading
                className="mb-2"
                label={tSearch("resultsCount", {
                  count: total,
                  n: toLocaleNumeral(total, locale),
                })}
              />
              <div className="overflow-hidden rounded-2xl border fq-chrome-divider bg-card">
                {items.map((verse) => {
                  const href = highlight.addToUrl({
                    verseKey: verse.verse_key,
                    pageNumber: verse.page_number,
                    basePath,
                  });
                  return (
                    <SearchVerseRow
                      key={verse.verse_key}
                      verse={verse}
                      href={href}
                      onNavigate={hardNavIfSelf(href)}
                    />
                  );
                })}
                {hasNextPage && isFetchingNextPage ? (
                  <div aria-hidden="true">
                    <VerseRowSkeleton />
                    <VerseRowSkeleton />
                  </div>
                ) : null}
              </div>
              {hasNextPage ? (
                <div ref={sentinelRef} className="h-4" />
              ) : (
                <p className="px-4 py-5 text-center text-[11px] text-muted-foreground">
                  {t("search.endOfResults", "No more results")}
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </PageShell>
  );
}
