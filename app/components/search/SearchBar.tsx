"use client";

import { useState, useEffect, useRef } from "react";
import { useSearch } from "@hooks/use-search";
import { isSearchQueryValid } from "@/app/constants/search";
import SearchQueryResults from "./SearchQueryResults";
import useTranslations from "@hooks/use-translations";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { toLocaleNumeral } from "@utils/i18n";
import { useReaderBasePath } from "@hooks/use-reader-base-path";
import { useCloseOnBackGesture } from "@/app/hooks/use-close-on-back-gesture";
import { hardNavigateIfOffline } from "@/app/utils/platform";
import { Input } from "@/components/ui/input";
import { Loader2, Search, SearchX, ArrowLeft, ChevronLeft, ChevronRight, X } from "lucide-react";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import {
    Sheet,
    SheetContent,
    SheetTitle,
    SheetDescription,
} from "@/components/ui/sheet";

// Grant-aware search-page path: /search normally, /mushaf/[grant]/search
// under a grant (ADR 0012). The only basePath shapes useReaderBasePath ever
// returns are "/pages" and "/mushaf/<grant>/pages" — throw on anything else
// rather than silently linking somewhere wrong.
const toSearchPath = (base: string): string => {
    if (base === "/pages") return "/search";
    const grant = base.match(/^\/mushaf\/([^/]+)\/pages$/);
    if (grant) return `/mushaf/${grant[1]}/search`;
    throw new Error(`Unknown reader base path: ${base}`);
};

export const SearchBar = () => {
    const t = useTranslations();
    // Count-bearing label goes through next-intl directly with values — the
    // project wrapper calls t(key) with no values (i18n.md).
    const tSearch = useNextIntlTranslations("search");
    const locale = useLocale();
    const basePath = useReaderBasePath();
    // Hoisted: derived once per render for both the href and the offline
    // hard-nav gate below (throws on unknown bases — same as before, at render).
    const searchPath = toSearchPath(basePath);
    const [query, setQuery] = useState("");
    const [debouncedQuery, setDebouncedQuery] = useState("");
    const { verses, chapters, isLoading } = useSearch(debouncedQuery);
    const [open, setOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    // Mobile/tablet installed-PWA + Capacitor shell close-on-back guard
    // (ADR 0055): first back press closes the overlay instead of navigating
    // the underlying page. Inactive on desktop / browser tabs.
    const { notifyNavigating } = useCloseOnBackGesture(open, () => setOpen(false));

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.repeat) return;
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((prev) => !prev);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedQuery(query);
        }, 500);
        return () => clearTimeout(timer);
    }, [query]);

    const handleQueryChange = (value: string) => {
        setQuery(value);
    };

    const hasResults = (chapters.data?.results.length || 0) > 0 || (verses.data?.results.length || 0) > 0;

    return (
        <>
            {/* Icon trigger, every breakpoint — opens the same overlay below.
                Sits inside the nav's inert well (Nav.tsx), so it carries the
                grouped-control treatment rather than its own background. It
                previously had no focus style at all. */}
            <button
                className="fq-chrome-btn fq-focus-ring size-10 md:size-9"
                onClick={() => setOpen(true)}
                aria-label={t("search.placeholder", "Search the Quran...")}
            >
                <Search className="size-[19px] md:size-[18px]" strokeWidth={1.75} />
            </button>

            {/* Compact top-floating search sheet. ICB-anchored percentage
                max-height (no dvh per ADR 0044) with h-auto so it stays tight
                when idle and expands smoothly for results without fighting the
                soft keyboard. */}
            <Sheet open={open} onOpenChange={setOpen}>
                <SheetContent
                    side="top"
                    hideDefaultClose
                    overlayClassName="!z-[52]"
                    className="!z-[52] bottom-auto h-auto max-h-[80%] overflow-hidden p-0 flex flex-col gap-0 rounded-b-[24px] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-3 sm:w-[min(540px,calc(100%-2rem))] sm:rounded-[22px] sm:border"
                    onOpenAutoFocus={(e) => {
                        e.preventDefault();
                        inputRef.current?.focus();
                    }}
                >
                    <SheetTitle className="sr-only">
                        {t("search.placeholder", "Search the Quran…")}
                    </SheetTitle>
                    <SheetDescription className="sr-only">
                        {t("search.description", "Search for a surah, verse number, or words from a verse.")}
                    </SheetDescription>
                    {/* Input row — outer wrapper absorbs safe-area / PWA fullscreen
                        top clearance without compressing the inner h-14 row (#800). */}
                    <div className="fq-search-sheet-header border-b fq-chrome-divider shrink-0 pt-[env(safe-area-inset-top,0px)]">
                        <div className="flex items-center gap-2 h-14 px-3">
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                className="fq-chrome-btn-live fq-focus-ring size-9"
                                aria-label="Close search"
                            >
                                <ArrowLeft className="size-[18px] rtl:rotate-180" strokeWidth={1.8} />
                            </button>
                            <div className="relative flex-1">
                                <Search
                                    className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground"
                                    strokeWidth={1.8}
                                    aria-hidden="true"
                                />
                                {isLoading ? (
                                    <div className="absolute end-3 top-1/2 -translate-y-1/2 z-10">
                                        <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                                    </div>
                                ) : query.length > 0 ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            handleQueryChange("");
                                            inputRef.current?.focus();
                                        }}
                                        className="fq-chrome-btn fq-focus-ring absolute end-1.5 top-1/2 -translate-y-1/2 z-10 size-7"
                                        aria-label={t("search.clear", "Clear search")}
                                    >
                                        <X className="size-3.5" strokeWidth={1.8} />
                                    </button>
                                ) : null}
                                <Input
                                    ref={inputRef}
                                    type="text"
                                    value={query}
                                    onChange={(e) => handleQueryChange(e.target.value)}
                                    placeholder={t("search.placeholder", "Search the Quran…")}
                                    className="h-9 ps-9 pe-9 rounded-xl bg-[hsl(var(--chrome-tonal))] border-0 text-[13px] placeholder:text-[12px] focus-visible:ring-0"
                                />
                            </div>
                        </div>
                    </div>
                    {/* Compact top-anchored body: stays tight when idle and expands smoothly for results. */}
                    <div className="min-h-0 flex-1 overflow-y-auto fq-scroll-nice">
                        {!isSearchQueryValid(query) ? (
                            <div className="px-3 py-3 space-y-2.5">
                                <p className="px-1 text-[11px] text-muted-foreground leading-relaxed">
                                    {t(
                                        "search.idleHint",
                                        "Type a surah name, number, or words from a verse.",
                                    )}
                                </p>

                                {/* 4-up hairline-divided calligraphic surah quick-search strip */}
                                <div className="grid grid-cols-4 overflow-hidden rounded-xl border fq-chrome-divider bg-card divide-x divide-[hsl(var(--chrome-hairline))] rtl:divide-x-reverse">
                                    {[
                                        { id: 18, ar: "الكهف", en: "Al-Kahf" },
                                        { id: 32, ar: "السجدة", en: "As-Sajdah" },
                                        { id: 56, ar: "الواقعة", en: "Al-Waqi'ah" },
                                        { id: 67, ar: "الملك", en: "Al-Mulk" },
                                    ].map((surah) => {
                                        const queryText = locale === "ar" ? surah.ar : surah.en;
                                        const glyph = String(surah.id).padStart(3, "0");
                                        return (
                                            <button
                                                key={surah.id}
                                                type="button"
                                                onClick={() => {
                                                    handleQueryChange(queryText);
                                                    inputRef.current?.focus();
                                                }}
                                                className="fq-focus-ring-inset flex h-10 flex-col items-center justify-center px-1 text-foreground transition-colors duration-150 hover:bg-[hsl(var(--chrome-tonal)/0.5)] active:bg-[hsl(var(--chrome-tonal)/0.75)]"
                                            >
                                                <span
                                                    className="font-surahnames text-[18px] leading-none"
                                                    aria-hidden="true"
                                                >
                                                    {glyph}
                                                </span>
                                                <span className={locale === "ar" ? "sr-only" : "mt-0.5 truncate max-w-full text-[11px] text-muted-foreground"}>
                                                    {queryText}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Hairline-grouped frequent verse shortcuts */}
                                <div className="overflow-hidden rounded-xl border fq-chrome-divider bg-card divide-y divide-[hsl(var(--chrome-hairline))]">
                                    {(locale === "ar"
                                        ? [
                                              { query: "الله لا إله إلا هو", label: "الله لا إله إلا هو", meta: "البقرة · ٢٥٥" },
                                              { query: "آمن الرسول بما أنزل", label: "آمن الرسول بما أنزل", meta: "البقرة · ٢٨٥" },
                                          ]
                                        : [
                                              { query: "الله لا إله إلا هو", label: "الله لا إله إلا هو", meta: "Al-Baqarah · 255" },
                                              { query: "آمن الرسول بما أنزل", label: "آمن الرسول بما أنزل", meta: "Al-Baqarah · 285" },
                                          ]
                                    ).map((item) => (
                                        <button
                                            key={item.query}
                                            type="button"
                                            onClick={() => {
                                                handleQueryChange(item.query);
                                                inputRef.current?.focus();
                                            }}
                                            className="fq-focus-ring-inset flex w-full items-center justify-between gap-2 px-3 py-2 text-start transition-colors duration-150 hover:bg-[hsl(var(--chrome-tonal)/0.45)] active:bg-[hsl(var(--chrome-tonal)/0.7)]"
                                        >
                                            <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
                                                <Search className="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.8} aria-hidden="true" />
                                                <span className="truncate">{item.label}</span>
                                            </span>
                                            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                                                {item.meta}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : isLoading ? (
                            <EmptyStateCard
                                variant="plain"
                                className="py-6"
                                icon={<Loader2 className="size-5 animate-spin" strokeWidth={1.6} />}
                                title={t("search.loading", "Searching…")}
                            />
                        ) : hasResults ? (
                            <SearchQueryResults
                                setIsOpen={setOpen}
                                notifyNavigating={notifyNavigating}
                                chapters={chapters.data?.results || []}
                                verses={verses.data?.results || []}
                            />
                        ) : (
                            <EmptyStateCard
                                variant="plain"
                                className="py-6"
                                icon={<SearchX className="size-5" strokeWidth={1.6} />}
                                title={t("search.noResults", "Nothing found")}
                                hint={t(
                                    "search.noResultsHint",
                                    "Try a different spelling, or search by surah number.",
                                )}
                            />
                        )}
                    </div>
                    {/* #538 affordance: the overlay caps verses at 10 — the
                        dedicated page pages through the full total. A fixed
                        footer below the scroll container (not a row inside
                        it), so it stays visible without scrolling on phone
                        viewports. Same grant-aware derivation as the result
                        links: /search normally, /mushaf/[grant]/search under
                        a grant (ADR 0012). */}
                    {hasResults && !isLoading && (
                        <div className="shrink-0 border-t fq-chrome-divider bg-[hsl(var(--chrome))] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
                            <Link
                                href={`${searchPath}?q=${encodeURIComponent(debouncedQuery)}`}
                                onClick={(e) => {
                                    // Offline route coverage (#591): this tap is an RSC
                                    // soft-nav, which fails for a never-visited page
                                    // with no connection. Offline on the SELF path,
                                    // hard-navigate so the service worker serves the
                                    // precached shell instead of error.tsx + a Sentry
                                    // report. Grant links stay soft-nav (online-only
                                    // scope); online keeps soft nav.
                                    //
                                    // notifyNavigating() first (ADR 0055's
                                    // 2026-08-16 addendum): Next's own pushState
                                    // for the target route can land after the
                                    // guard cleanup's microtask check, which
                                    // would otherwise history.back() over the
                                    // in-flight navigation. Must stay
                                    // synchronous with setOpen(false) — no
                                    // setTimeout/rAF defer.
                                    notifyNavigating();
                                    if (searchPath !== "/search") {
                                        setOpen(false);
                                        return;
                                    }
                                    if (
                                        !hardNavigateIfOffline(
                                            e,
                                            `/${locale}/search?q=${encodeURIComponent(debouncedQuery)}`,
                                        )
                                    ) {
                                        setOpen(false);
                                    }
                                }}
                                className="fq-focus-ring flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[hsl(var(--chrome-tonal)/0.75)] px-3 text-xs font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-[hsl(var(--chrome-tonal))] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100"
                            >
                                <span>
                                    {(verses.data?.total ?? 0) > (verses.data?.results.length ?? 0)
                                        ? tSearch("viewAllCount", {
                                              count: toLocaleNumeral(verses.data?.total ?? 0, locale),
                                          })
                                        : t("search.viewAll", "View all results")}
                                </span>
                                {locale === "ar" ? (
                                    <ChevronLeft className="size-3.5 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
                                ) : (
                                    <ChevronRight className="size-3.5 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
                                )}
                            </Link>
                        </div>
                    )}
                </SheetContent>
            </Sheet>
        </>
    );
};
