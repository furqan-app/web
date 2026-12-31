"use client";

import { useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronsUpDown, BookOpen, FileText, Lock } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { fetchChapters } from "@/app/utils/recitation-api";
import type { SurahResult } from "@/app/types";
import { MUSHAF_FIRST_PAGE, MUSHAF_LAST_PAGE } from "@/app/constants/plans";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { choiceChipClassName } from "@/app/components/ui/choice-chip";

type PickerMode = "page" | "surah";

const PAGES = Array.from(
  { length: MUSHAF_LAST_PAGE - MUSHAF_FIRST_PAGE + 1 },
  (_, i) => MUSHAF_FIRST_PAGE + i
);

type Props = {
  value: number; // Page number 1–604
  onChange: (page: number) => void;
  portalContainer?: HTMLElement | null;
  disabled?: boolean;
};

// Find the surah that corresponds to the current value:
// 1. Explicitly selected surah if it still matches `value`
// 2. Surah that starts on `value`
// 3. Fallback to surah spanning `value`
export const resolveActiveSurah = (
  chapters: SurahResult[],
  value: number,
  selectedSurahId: number | null
): SurahResult | null => {
  if (selectedSurahId != null) {
    const explicit = chapters.find((c) => c.id === selectedSurahId);
    if (explicit) {
      const [start, end] = explicit.pages.split("-").map(Number);
      if (value >= start && value <= (end ?? start)) {
        return explicit;
      }
    }
  }

  const starting = chapters.find((c) => Number(c.pages.split("-")[0]) === value);
  if (starting) return starting;

  return (
    chapters.find((c) => {
      const [start, end] = c.pages.split("-").map(Number);
      return value >= start && value <= (end ?? start);
    }) ?? null
  );
};

export const StartPointPicker = ({
  value,
  onChange,
  portalContainer,
  disabled = false,
}: Props) => {
  const t = useTranslations();
  const locale = useLocale();
  const [expanded, setExpanded] = useState(value > 1);
  const [mode, setMode] = useState<PickerMode>("page");
  const [openPage, setOpenPage] = useState(false);
  const [openSurah, setOpenSurah] = useState(false);
  const [selectedSurahId, setSelectedSurahId] = useState<number | null>(null);

  const { data: chapters = [] } = useQuery({
    queryKey: ["quran-chapters"],
    queryFn: fetchChapters,
    staleTime: Infinity,
  });

  const surahName = (c: SurahResult) => (locale === "ar" ? c.name_arabic : c.name_simple);

  const currentSurah = useMemo(
    () => resolveActiveSurah(chapters, value, selectedSurahId),
    [chapters, value, selectedSurahId]
  );

  const handlePageSelect = (page: number) => {
    setSelectedSurahId(null);
    onChange(page);
    setOpenPage(false);
  };

  const handleSurahSelect = (chapter: SurahResult) => {
    const startPage = Number(chapter.pages.split("-")[0]);
    setSelectedSurahId(chapter.id);
    onChange(startPage);
    setOpenSurah(false);
  };

  const valueLabel =
    value === 1
      ? t("plans.startPoint.fromBeginning", "From page 1")
      : `${t("plans.startPoint.pagePrefix", "Page")} ${toLocaleNumeral(value, locale)}`;

  return (
    <div className="border-t border-border pt-2">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="fq-focus-ring flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-1 text-start transition-colors"
      >
        <span className="text-xs font-medium text-foreground">
          {t("plans.startPoint.label", "Start point (optional)")}
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className={cn(
              "text-xs tabular-nums",
              value > 1 ? "font-medium text-accent-foreground" : "text-muted-foreground"
            )}
          >
            {valueLabel}
          </span>
          <ChevronDown
            className={cn(
              "size-4 text-muted-foreground transition-transform duration-150",
              expanded && "rotate-180"
            )}
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </span>
      </button>

      {expanded ? (
        <div className="mt-2 flex flex-col gap-2.5 pb-0.5">
          {disabled ? (
            <div className="flex items-center gap-2 rounded-xl bg-foreground/[0.04] dark:bg-foreground/[0.06] px-3 py-2 text-xs text-muted-foreground">
              <Lock className="size-3.5 flex-none" />
              <span>
                {t(
                  "plans.startPoint.lockedNotice",
                  "Wird is already active — reading resumes from where you left off"
                )}
              </span>
            </div>
          ) : (
            <>
              {/* Compact tonal choice chips matching the rest of CustomWirdForm */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={mode === "page"}
                  onClick={() => setMode("page")}
                  className={choiceChipClassName(mode === "page", { size: "sm" })}
                >
                  <FileText className="size-3.5 shrink-0" strokeWidth={1.8} />
                  <span>{t("plans.startPoint.byPage", "By page")}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "surah"}
                  onClick={() => setMode("surah")}
                  className={choiceChipClassName(mode === "surah", { size: "sm" })}
                >
                  <BookOpen className="size-3.5 shrink-0" strokeWidth={1.8} />
                  <span>{t("plans.startPoint.bySurah", "By surah")}</span>
                </button>
              </div>

              {/* Mode 1: By page searchable dropdown */}
              {mode === "page" ? (
                <div className="flex flex-col gap-1">
                  <Popover open={openPage} onOpenChange={setOpenPage}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-expanded={openPage}
                        className="fq-focus-ring min-h-[44px] flex w-full items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-start text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.04]"
                      >
                        <span className="truncate">
                          {value
                            ? `${t("plans.startPoint.pagePrefix", "Page")} ${toLocaleNumeral(value, locale)}`
                            : t("plans.startPoint.choosePage", "Choose a page")}
                        </span>
                        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground opacity-60" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-[--radix-popover-trigger-width] p-0"
                      align="start"
                      container={portalContainer}
                    >
                      <Command>
                        <CommandInput
                          placeholder={t("plans.startPoint.searchPages", "Search pages…")}
                        />
                        <CommandList className="fq-scroll-nice max-h-60">
                          <CommandEmpty>
                            {t("plans.startPoint.noPageFound", "No page found.")}
                          </CommandEmpty>
                          <CommandGroup>
                            {PAGES.map((p) => {
                              const isSelected = value === p;
                              return (
                                <CommandItem
                                  key={p}
                                  value={`${p} ${toLocaleNumeral(p, locale)}`}
                                  onSelect={() => handlePageSelect(p)}
                                  className="min-h-[44px] cursor-pointer text-xs flex items-center justify-between"
                                >
                                  <div className="flex items-center gap-2">
                                    <Check
                                      className={cn(
                                        "size-3.5",
                                        isSelected
                                          ? "text-accent-foreground opacity-100"
                                          : "opacity-0"
                                      )}
                                    />
                                    <span className="font-medium text-foreground">
                                      {t("plans.startPoint.pagePrefix", "Page")}{" "}
                                      {toLocaleNumeral(p, locale)}
                                    </span>
                                  </div>
                                </CommandItem>
                              );
                            })}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>

                  {currentSurah ? (
                    <span className="px-1 text-[11px] text-muted-foreground">
                      {toLocaleNumeral(value, locale)} — {surahName(currentSurah)}
                    </span>
                  ) : null}
                </div>
              ) : (
                /* Mode 2: By surah combobox */
                <Popover open={openSurah} onOpenChange={setOpenSurah}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-expanded={openSurah}
                      className="fq-focus-ring min-h-[44px] flex w-full items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-start text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.04]"
                    >
                      <span className="truncate">
                        {currentSurah
                          ? `${surahName(currentSurah)} (${t("plans.startPoint.pagePrefix", "Page")} ${toLocaleNumeral(Number(currentSurah.pages.split("-")[0]), locale)})`
                          : t("plans.startPoint.chooseSurah", "Choose a surah")}
                      </span>
                      <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground opacity-60" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="w-[--radix-popover-trigger-width] p-0"
                    align="start"
                    container={portalContainer}
                  >
                    <Command>
                      <CommandInput
                        placeholder={t("plans.startPoint.searchSurahs", "Search surahs…")}
                      />
                      <CommandList className="fq-scroll-nice max-h-60">
                        <CommandEmpty>
                          {t("plans.startPoint.noSurahFound", "No surah found.")}
                        </CommandEmpty>
                        <CommandGroup>
                          {chapters.map((chapter) => {
                            const chapterStartPage = Number(chapter.pages.split("-")[0]);
                            const isSelected = currentSurah?.id === chapter.id;
                            return (
                              <CommandItem
                                key={chapter.id}
                                value={`${surahName(chapter)} ${chapter.id} ${chapter.name_arabic} ${chapter.name_simple}`}
                                onSelect={() => handleSurahSelect(chapter)}
                                className="min-h-[44px] cursor-pointer text-xs flex items-center justify-between"
                              >
                                <div className="flex items-center gap-2">
                                  <Check
                                    className={cn(
                                      "size-3.5",
                                      isSelected
                                        ? "text-accent-foreground opacity-100"
                                        : "opacity-0"
                                    )}
                                  />
                                  <span className="font-medium text-foreground">
                                    {surahName(chapter)}
                                  </span>
                                </div>
                                <span className="text-[11px] text-muted-foreground">
                                  {t("plans.startPoint.pagePrefix", "Page")}{" "}
                                  {toLocaleNumeral(chapterStartPage, locale)}
                                </span>
                              </CommandItem>
                            );
                          })}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
};
