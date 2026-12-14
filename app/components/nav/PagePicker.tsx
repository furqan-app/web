"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { getLanguageDirection, toLocaleNumeral } from "@/app/utils/i18n";
import { useSidebar } from "@/app/contexts/SidebarContext";
import { useReaderNavigation } from "@/app/contexts/ReaderNavigationContext";
import { NAV_SEARCH, filterNumericPrefix, parseAyahNumber } from "@utils/nav-search";
import { cn } from "@/lib/utils";

type Props = {
  currentPage: number;
};

const ALL_PAGES = Array.from({ length: NAV_SEARCH.lastPage }, (_, i) => i + 1);

const PagePicker = ({ currentPage }: Props) => {
  const tSidebar = useNextIntlTranslations("sidebar");
  const locale = useLocale();
  const isRTL = getLanguageDirection(locale) === "rtl";
  const GoArrow = isRTL ? ArrowLeft : ArrowRight;
  const { setOpen } = useSidebar();
  const { jumpTo } = useReaderNavigation();

  const [pageRaw, setPageRaw] = useState("");
  const pageN = useMemo(() => parseAyahNumber(pageRaw), [pageRaw]);
  const pageOutOfRange =
    pageN !== null && (pageN < 1 || pageN > NAV_SEARCH.lastPage);
  const canJumpPage = !!jumpTo && pageN !== null && !pageOutOfRange;

  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const handleClear = () => setPageRaw("");
    el.addEventListener("fq:page-picker-clear", handleClear);
    return () => el.removeEventListener("fq:page-picker-clear", handleClear);
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      gridRef.current
        ?.querySelector(`[data-page-number="${currentPage}"]`)
        ?.scrollIntoView({ block: "center", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [currentPage]);

  const visiblePages = useMemo(
    () => filterNumericPrefix(ALL_PAGES, pageRaw, NAV_SEARCH.lastPage),
    [pageRaw],
  );

  const navigateToPage = (page: number) => {
    if (!jumpTo || page < 1 || page > NAV_SEARCH.lastPage) return;
    jumpTo(page);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (pageRaw.trim()) {
        e.preventDefault();
        e.stopPropagation();
        setPageRaw("");
      }
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (canJumpPage && pageN !== null) navigateToPage(pageN);
  };

  const pageRangeLabel = `${toLocaleNumeral(1, locale)}–${toLocaleNumeral(NAV_SEARCH.lastPage, locale)}`;

  return (
    <div
      ref={rootRef}
      data-page-picker-has-query={pageRaw.trim() ? "true" : undefined}
      className="flex-1 min-h-0 flex flex-col"
    >
      <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-border/70">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            {tSidebar("pageNumberLabel")}
          </span>
          <span className="text-[11px] font-medium text-muted-foreground/80 tabular-nums">
            {pageRangeLabel}
          </span>
        </div>
        <div className="relative flex items-center">
          <input
            type="text"
            inputMode="numeric"
            value={pageRaw}
            onChange={(e) => setPageRaw(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={tSidebar("pageInputPlaceholder")}
            aria-label={tSidebar("pageInputPlaceholder")}
            dir={isRTL ? "rtl" : "ltr"}
            className={cn(
              "fq-focus-ring w-full h-9 rounded-xl border bg-card ps-3.5 pe-10 text-xs text-foreground",
              "placeholder:text-muted-foreground transition-colors duration-150 outline-none",
              pageOutOfRange
                ? "border-destructive/60"
                : "border-border hover:border-primary/40 focus:border-primary/60",
            )}
          />
          <button
            type="button"
            disabled={!canJumpPage}
            onClick={() => {
              if (canJumpPage && pageN !== null) navigateToPage(pageN);
            }}
            aria-label={tSidebar("goAction")}
            className={cn(
              "fq-focus-ring absolute end-1 size-7 grid place-items-center rounded-lg transition-colors duration-150",
              canJumpPage
                ? "bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
                : "text-muted-foreground/40 pointer-events-none",
            )}
          >
            <GoArrow className="size-3.5" strokeWidth={2} />
          </button>
        </div>
        {pageOutOfRange && (
          <p className="mt-1.5 text-xs text-destructive" role="status">
            {tSidebar("ayahRangeHint", {
              max: toLocaleNumeral(NAV_SEARCH.lastPage, locale),
            })}
          </p>
        )}
      </div>

      <div
        ref={gridRef}
        className="flex-1 min-h-0 overflow-y-auto fq-scroll-nice px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] scroll-smooth"
      >
        <div
          className="grid grid-cols-5 gap-1.5"
          role="group"
          aria-label={tSidebar("tabPages")}
        >
          {visiblePages.map((page) => {
            const isCurrent = page === currentPage;
            return (
              <button
                key={page}
                type="button"
                data-page-number={page}
                disabled={!jumpTo}
                aria-label={tSidebar("pageChipLabel", {
                  n: toLocaleNumeral(page, locale),
                })}
                aria-current={isCurrent ? "page" : undefined}
                onClick={() => navigateToPage(page)}
                className={cn(
                  "fq-focus-ring h-9 rounded-lg text-xs font-medium tabular-nums border transition-colors duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100",
                  "disabled:opacity-40 disabled:pointer-events-none",
                  isCurrent
                    ? "border-primary/60 bg-primary/10 text-accent-foreground"
                    : "border-border/80 bg-card text-foreground hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:border-primary/35",
                )}
              >
                {toLocaleNumeral(page, locale)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default PagePicker;
