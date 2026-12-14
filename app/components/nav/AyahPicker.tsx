"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { SurahResult } from "@types";
import { getLanguageDirection, toLocaleNumeral } from "@/app/utils/i18n";
import { useVersePages } from "@hooks/use-verse-pages";
import { useSidebar } from "@/app/contexts/SidebarContext";
import { useReaderNavigation } from "@/app/contexts/ReaderNavigationContext";
import {
  filterNumericPrefix,
  parseAyahNumber,
  parseNavQuery,
  surahMatchesQuery,
} from "@utils/nav-search";
import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCloseOnBackGesture } from "@/app/hooks/use-close-on-back-gesture";

type Props = {
  // The surah the reader is currently in (Sidebar's activeSurah — pin-aware);
  // the picker's DEFAULT target. All 114 are passed so the inline list can
  // retarget (#433).
  surah: SurahResult;
  surahs: SurahResult[];
  currentPage: number;
};

// Third sidebar tab (#433): pick a surah (defaults to current), then an ayah by
// number or chip, or type any page number 1–604. The surah list swaps inline
// into the tab body (Option A) rather than a popover — no portals, no
// focus-trap container plumbing inside the Sheet. Landing reuses jumpTo for
// the instant pager swap; the highlight is then stamped onto the URL with
// history.replaceState AFTER jumpTo (jumpTo writes a bare path, so it must go
// first) — Next ≥14.1 syncs replaceState searchParams into QuranWord's
// useSearchParams, coloring the verse without new prop plumbing. The next page
// turn replaces the URL bare again, clearing the highlight naturally.
const AyahPicker = ({ surah, surahs, currentPage }: Props) => {
  const tSidebar = useNextIntlTranslations("sidebar");
  const locale = useLocale();
  const { setOpen } = useSidebar();
  const { jumpTo } = useReaderNavigation();
  const { data: versePages } = useVersePages();
  // verse_key → page map is SW-precached; until it lands there is no honest
  // page to promise any ayah, so chips stay inert instead of guessing. The
  // page field is unaffected — a page number needs no map to be an address.
  const ready = !!versePages;

  // Radix unmounts inactive TabsContent, so this useState initializer re-runs
  // on every tab/sheet open — the target always starts at the CURRENT surah,
  // and only a deliberate list pick moves it (stays put across page turns
  // while the sheet stays open).
  const [target, setTarget] = useState(surah);
  const [picking, setPicking] = useState(false);
  const [listQuery, setListQuery] = useState("");
  const pickingRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useCloseOnBackGesture(picking, () => setPicking(false));

  const wasPickingRef = useRef(picking);
  useEffect(() => {
    if (wasPickingRef.current && !picking) {
      triggerRef.current?.focus();
    }
    wasPickingRef.current = picking;
  }, [picking]);

  useEffect(() => {
    if (!picking) return;
    const el = pickingRef.current;
    if (!el) return;

    const handleEscape = () => {
      if (listQuery.trim()) {
        setListQuery("");
      } else {
        setPicking(false);
      }
    };

    el.addEventListener("fq:ayah-picker-escape", handleEscape);
    return () => el.removeEventListener("fq:ayah-picker-escape", handleEscape);
  }, [picking, listQuery]);

  // Shared grammar with tab 1's filter: hamza-folded names AND bare surah
  // numbers ("18" finds الكهف).
  const parsedList = useMemo(() => parseNavQuery(listQuery), [listQuery]);
  const filteredList = useMemo(
    () =>
      parsedList.text
        ? surahs.filter((s) => surahMatchesQuery(s, parsedList))
        : surahs,
    [surahs, parsedList],
  );

  const [raw, setRaw] = useState("");
  const n = useMemo(() => parseAyahNumber(raw), [raw]);
  const outOfRange = n !== null && (n < 1 || n > target.verses_count);
  const canJumpAyah = ready && !!jumpTo && n !== null && !outOfRange;

  const rootRef = useRef<HTMLDivElement>(null);
  const isRTL = getLanguageDirection(locale) === "rtl";
  const GoArrow = isRTL ? ArrowLeft : ArrowRight;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const handleClear = () => setRaw("");
    el.addEventListener("fq:ayah-picker-clear", handleClear);
    return () => el.removeEventListener("fq:ayah-picker-clear", handleClear);
  }, []);

  const allAyahs = useMemo(
    () => Array.from({ length: target.verses_count }, (_, i) => i + 1),
    [target.verses_count],
  );

  // Live-filter the ayah grid when the user types valid digits so typing in
  // long surahs immediately surfaces matching chips.
  const visibleAyahs = useMemo(
    () => filterNumericPrefix(allAyahs, raw, target.verses_count),
    [allAyahs, raw, target.verses_count],
  );

  const pageOfAyah = (ayah: number) => versePages?.[`${target.id}:${ayah}`];

  const getDisplayName = (s: SurahResult) =>
    locale === "ar" ? s.name_arabic : s.name_simple;

  const navigate = (page: number, highlightAyah?: number) => {
    if (!jumpTo) return;
    jumpTo(page);
    if (highlightAyah !== undefined) {
      const url = new URL(window.location.href);
      url.searchParams.set("highlight", `${target.id}:${highlightAyah}`);
      url.searchParams.set("highlight-type", "search");
      window.history.replaceState(null, "", url.toString());
    }
    setOpen(false);
  };

  const jumpToAyah = (ayah: number) => {
    if (!ready || !jumpTo) return;
    if (ayah < 1 || ayah > target.verses_count) return;
    const page = pageOfAyah(ayah);
    if (!page) {
      console.warn(`[AyahPicker] Missing page mapping for ${target.id}:${ayah}`);
      return;
    }
    navigate(page, ayah);
  };

  const pickTarget = (s: SurahResult) => {
    setTarget(s);
    setPicking(false);
    setListQuery("");
    setRaw("");
  };

  // Shared clear-first Escape contract with the #362 filter field: a non-empty
  // input clears itself before letting Radix close the sheet.
  const makeKeyDown =
    (value: string, clear: () => void, submit: () => void) =>
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        if (value.trim()) {
          e.preventDefault();
          e.stopPropagation();
          clear();
        }
        return;
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      submit();
    };

  const countText = tSidebar("ayahCount", {
    count: target.verses_count,
    n: toLocaleNumeral(target.verses_count, locale),
  });

  const ayahRangeLabel = `${toLocaleNumeral(1, locale)}–${toLocaleNumeral(target.verses_count, locale)}`;

  return (
    <div
      ref={rootRef}
      data-ayah-picker-has-query={!picking && raw.trim() ? "true" : undefined}
      className="flex-1 min-h-0 flex flex-col"
    >
      <div className="flex-1 min-h-0 overflow-y-auto fq-scroll-nice px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] scroll-smooth">
        {/* Section 1: Surah selector — styled clearly as an interactive picker */}
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            {tSidebar("ayahSurahLabel")}
          </span>
        </div>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setPicking((p) => !p)}
          aria-expanded={picking}
          className={cn(
            "fq-focus-ring w-full h-9 flex items-center justify-between gap-2 rounded-xl border bg-card px-3 text-start transition-colors duration-150",
            picking
              ? "border-primary/60 bg-[hsl(var(--well)/var(--well-alpha))]"
              : "border-border hover:border-primary/40 hover:bg-[hsl(var(--well)/var(--well-alpha))]",
          )}
        >
          <span className="text-sm font-medium truncate text-foreground" dir="auto">
            {getDisplayName(target)}
          </span>
          <span className="flex items-center gap-1.5 shrink-0 text-muted-foreground">
            <span className="text-[11px] font-medium whitespace-nowrap">{countText}</span>
            <ChevronDown
              className={cn(
                "size-4 transition-transform duration-150 motion-reduce:transition-none",
                picking && "rotate-180",
              )}
              strokeWidth={1.8}
            />
          </span>
        </button>

        {picking ? (
          <div
            ref={pickingRef}
            data-ayah-picker-picking="true"
            className="mt-2.5"
          >
            <input
              type="text"
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (listQuery.trim()) {
                    setListQuery("");
                  } else {
                    setPicking(false);
                  }
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (filteredList.length > 0) pickTarget(filteredList[0]);
                }
              }}
              placeholder={tSidebar("ayahPickSurah")}
              aria-label={tSidebar("ayahPickSurah")}
              dir={isRTL ? "rtl" : "ltr"}
              className={cn(
                "fq-focus-ring w-full h-9 rounded-xl border bg-card px-3.5 text-xs text-foreground",
                "placeholder:text-muted-foreground transition-colors duration-150 outline-none",
                "border-border hover:border-primary/40 focus:border-primary/60",
              )}
            />
            {filteredList.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground text-center" role="status">
                {tSidebar("filterNoMatches")}
              </p>
            ) : (
              <div className="mt-2 max-h-96 overflow-y-auto fq-scroll-nice rounded-xl border border-border divide-y divide-border/70">
                {filteredList.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => pickTarget(s)}
                    className={cn(
                      "fq-focus-ring-inset w-full flex items-center gap-2.5 px-3 py-2 text-start",
                      "hover:bg-[hsl(var(--well)/var(--well-alpha))] transition-colors duration-150",
                      s.id === target.id && "bg-primary/10 text-accent-foreground font-medium",
                    )}
                  >
                    <span className="text-sm truncate flex-1" dir="auto">
                      {getDisplayName(s)}
                    </span>
                    <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                      {toLocaleNumeral(s.verses_count, locale)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Ayah number input directly paired with the ayah grid */}
            <div className="flex items-center justify-between mt-3.5 mb-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {tSidebar("ayahNumberLabel")}
              </span>
              <span className="text-[11px] font-medium text-muted-foreground/80 tabular-nums">
                {ayahRangeLabel}
              </span>
            </div>
            <div className="relative flex items-center">
              <input
                type="text"
                inputMode="numeric"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                onKeyDown={makeKeyDown(raw, () => setRaw(""), () => {
                  if (n !== null && !outOfRange) jumpToAyah(n);
                })}
                placeholder={tSidebar("ayahInputPlaceholder")}
                aria-label={tSidebar("ayahInputPlaceholder")}
                dir={isRTL ? "rtl" : "ltr"}
                className={cn(
                  "fq-focus-ring w-full h-9 rounded-xl border bg-card ps-3.5 pe-10 text-xs text-foreground",
                  "placeholder:text-muted-foreground transition-colors duration-150 outline-none",
                  outOfRange
                    ? "border-destructive/60"
                    : "border-border hover:border-primary/40 focus:border-primary/60",
                )}
              />
              <button
                type="button"
                disabled={!canJumpAyah}
                onClick={() => {
                  if (n !== null && !outOfRange) jumpToAyah(n);
                }}
                aria-label={tSidebar("goAction")}
                className={cn(
                  "fq-focus-ring absolute end-1 size-7 grid place-items-center rounded-lg transition-colors duration-150",
                  canJumpAyah
                    ? "bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
                    : "text-muted-foreground/40 pointer-events-none",
                )}
              >
                <GoArrow className="size-3.5" strokeWidth={2} />
              </button>
            </div>
            {outOfRange && (
              <p className="mt-1.5 text-xs text-destructive" role="status">
                {tSidebar("ayahRangeHint", {
                  max: toLocaleNumeral(target.verses_count, locale),
                })}
              </p>
            )}

            <div
              className="mt-3 grid grid-cols-6 gap-1.5"
              role="group"
              aria-label={tSidebar("tabAyahs")}
            >
              {visibleAyahs.map((ayah) => {
                const page = ready ? pageOfAyah(ayah) : undefined;
                const here = ready && page === currentPage;
                return (
                  <button
                    key={ayah}
                    type="button"
                    aria-label={tSidebar("ayahChipLabel", {
                      n: toLocaleNumeral(ayah, locale),
                    })}
                    disabled={!ready || !jumpTo}
                    onClick={() => jumpToAyah(ayah)}
                    className={cn(
                      "fq-focus-ring h-9 rounded-lg text-xs font-medium tabular-nums border transition-colors duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100",
                      "disabled:opacity-40 disabled:pointer-events-none",
                      here
                        ? "border-primary/50 bg-primary/5 text-foreground hover:bg-[hsl(var(--well)/var(--well-alpha))]"
                        : "border-border/80 bg-card text-foreground hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:border-primary/35",
                    )}
                  >
                    {toLocaleNumeral(ayah, locale)}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AyahPicker;
