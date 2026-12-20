"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Volume2 } from "lucide-react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MEMORIZATION_WORD_FEEDBACK_EVENT } from "@/app/components/recitation/MemorizationWordFeedbackPopover";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import { useCloseOnBackGesture } from "@/app/hooks/use-close-on-back-gesture";
import { useReaderNavigation } from "@/app/contexts/ReaderNavigationContext";
import { useVersePages } from "@/app/hooks/use-verse-pages";
import useTranslations from "@/app/hooks/use-translations";
import { useWordAudioPlayer } from "@/app/hooks/use-word-audio-player";
import type {
  ActiveMistake,
  SessionSummaryData,
} from "@/app/lib/recitation-tracker";
import {
  compareMistakesByLocation,
  formatExpressiveMistakeReason,
  mistakeRuleDescriptionFallback,
  mistakeRuleKey,
  mistakeRuleLabelFallback,
} from "@/app/lib/recitation-tracker/mistake-copy";
import {
  getCachedSurahName,
  getCachedUthmaniWordText,
  getUthmaniTextFromWordsMap,
  loadSurahNamesMap,
  loadUthmaniWordsMap,
  type SurahNamesMap,
  type WordsJsonMap,
} from "@/app/lib/recitation-tracker/uthmani-word-lookup";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { cn } from "@/lib/utils";

type MistakeCategory = "recall" | "pronunciation" | "tajweed";
type SummaryFilter = "all" | MistakeCategory;

const FILTERS: readonly SummaryFilter[] = ["all", "recall", "pronunciation", "tajweed"];
const RECALL_ERRORS = new Set(["wrong_word", "omitted_word", "added_word", "skipped_passage"]);
const PRONUNCIATION_RULE_KEYS = new Set([
  "cons_sub",
  "cons_del",
  "vowel_sub",
  "vowel_del",
  "vowel_ins",
  "short_to_long",
  "long_to_short",
  "short_vowel",
]);

function mistakeCategory(mistake: ActiveMistake): MistakeCategory {
  if (
    mistake.detail?.ruleKey &&
    PRONUNCIATION_RULE_KEYS.has(mistake.detail.ruleKey)
  ) {
    return "pronunciation";
  }
  if (RECALL_ERRORS.has(mistake.errorClass)) return "recall";
  if (mistake.severity === "tajweed") return "tajweed";
  if (mistake.errorClass === "short_vowel" || mistake.errorClass.startsWith("consonant_")) return "pronunciation";
  return "tajweed";
}

export function MemorizationSessionSummarySheet() {
  const { sessionSummary, dismissSessionSummary, status } = useMemorization();
  if (!sessionSummary) return null;
  return (
    <SessionSummarySheetDialog
      sessionSummary={sessionSummary}
      dismissSessionSummary={dismissSessionSummary}
      isLiveSession={status === "listening"}
    />
  );
}

function SessionSummarySheetDialog({
  sessionSummary,
  dismissSessionSummary,
  isLiveSession,
}: {
  sessionSummary: SessionSummaryData;
  dismissSessionSummary: () => void;
  isLiveSession: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations();
  const tMem = useNextIntlTranslations("memorization");
  const { jumpTo } = useReaderNavigation();
  const { data: versePages } = useVersePages(true);
  const [filter, setFilter] = useState<SummaryFilter>("all");
  const { playingKey: playingId, playWordAudio } = useWordAudioPlayer();
  const [wordsMap, setWordsMap] = useState<WordsJsonMap | null>(null);
  const [surahNames, setSurahNames] = useState<SurahNamesMap | null>(null);

  useCloseOnBackGesture(true, dismissSessionSummary);

  const allMistakes = useMemo(() => {
    return [
      ...sessionSummary.memorizationMistakes,
      ...sessionSummary.tajweedMistakes,
    ].sort(compareMistakesByLocation);
  }, [sessionSummary]);

  const needsWordsMap = useMemo(
    () =>
      allMistakes.some(
        (m) => !getCachedUthmaniWordText(m.location, m.expected),
      ),
    [allMistakes],
  );

  useEffect(() => {
    if (!needsWordsMap || wordsMap) return;
    let active = true;
    void loadUthmaniWordsMap().then((loaded) => {
      if (active && loaded) setWordsMap(loaded);
    });
    return () => {
      active = false;
    };
  }, [needsWordsMap, wordsMap]);

  useEffect(() => {
    if (allMistakes.length === 0 || surahNames) return;
    let active = true;
    void loadSurahNamesMap().then((loaded) => {
      if (active && loaded) setSurahNames(loaded);
    });
    return () => {
      active = false;
    };
  }, [allMistakes.length, surahNames]);

  const counts = useMemo(() => ({
    recall: allMistakes.filter((m) => mistakeCategory(m) === "recall").length,
    pronunciation: allMistakes.filter((m) => mistakeCategory(m) === "pronunciation").length,
    tajweed: allMistakes.filter((m) => mistakeCategory(m) === "tajweed").length,
  }), [allMistakes]);
  const visibleMistakes = useMemo(() =>
    FILTERS.slice(1).flatMap((category) =>
      filter === "all" || filter === category
        ? allMistakes.filter((m) => mistakeCategory(m) === category)
        : [],
    ), [allMistakes, filter]);
  const visibleMistakeIndexById = useMemo(() => {
    const map = new Map<string, number>();
    visibleMistakes.forEach((m, idx) => map.set(m.id, idx));
    return map;
  }, [visibleMistakes]);
  const recitedCount = sessionSummary.recitedWordCount;

  const playWord = (mistake: ActiveMistake) => {
    playWordAudio(mistake.id, mistake.ref);
  };

  const focusMistakeInMushaf = (mistake: ActiveMistake) => {
    const verseKey = `${mistake.ref.surah}:${mistake.ref.ayah}`;
    let domWordPage: number | undefined;
    if (typeof document !== "undefined") {
      const el = document.querySelector<HTMLElement>(
        `.fq-qword[data-fq-word="${mistake.location}"]`,
      );
      const parsed = Number(el?.getAttribute("data-fq-word-page"));
      if (Number.isFinite(parsed) && parsed > 0) {
        domWordPage = parsed;
      }
    }
    const page = mistake.pageNumber ?? domWordPage ?? versePages?.[verseKey];
    const wordText = resolveArabicWord(mistake) ?? "";
    if (typeof page === "number" && jumpTo) {
      jumpTo(page);
    }
    dismissSessionSummary();
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(
          `.fq-qword[data-fq-word="${mistake.location}"]`,
        );
        el?.scrollIntoView?.({ block: "center", inline: "nearest" });
        el?.focus?.({ preventScroll: true });
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(MEMORIZATION_WORD_FEEDBACK_EVENT, {
              detail: {
                location: mistake.location,
                text: wordText,
                mistake,
              },
            }),
          );
        }
      });
    }
  };

  const filterLabel = (value: SummaryFilter): string => {
    switch (value) {
      case "all": return t("memorization.summary.filterAll", "All");
      case "recall": return t("memorization.summary.filterRecall", "Recall");
      case "pronunciation": return t("memorization.summary.filterPronunciation", "Pronunciation");
      case "tajweed": return t("memorization.summary.filterTajweed", "Tajweed");
    }
  };
  const filterCount = (value: SummaryFilter): number =>
    value === "all" ? allMistakes.length : counts[value];

  const ruleLabel = (mistake: ActiveMistake): string =>
    t(
      `memorization.rules.${mistakeRuleKey(mistake)}`,
      mistakeRuleLabelFallback(mistake),
    );

  const ruleReason = (mistake: ActiveMistake): string => {
    const baseDesc = t(
      `memorization.rules.${mistakeRuleKey(mistake)}Desc`,
      mistakeRuleDescriptionFallback(mistake),
    );
    return formatExpressiveMistakeReason(mistake, locale, baseDesc);
  };

  const formatVerseMeta = (mistake: ActiveMistake): string => {
    const surahName = getCachedSurahName(mistake.ref.surah, locale, surahNames);
    const ayahStr = toLocaleNumeral(mistake.ref.ayah, locale);
    if (surahName) {
      return tMem("summary.ayahWithSurah", {
        surah: surahName,
        ayah: ayahStr,
      });
    }
    return tMem("summary.ayahLabel", {
      surah: toLocaleNumeral(mistake.ref.surah, locale),
      ayah: ayahStr,
    });
  };

  const resolveArabicWord = (mistake: ActiveMistake): string | null => {
    const cached = getCachedUthmaniWordText(mistake.location, mistake.expected);
    if (cached) return cached;
    return getUthmaniTextFromWordsMap(wordsMap, mistake.location);
  };

  return (
    <Dialog open onOpenChange={(next) => !next && dismissSessionSummary()}>
      <DialogContent
        className="max-h-[86dvh] max-w-lg overflow-hidden p-0 sm:max-w-lg"
        closeLabel={t("close", "Close")}
      >
        <div
          data-testid="memorization-summary-sheet"
          className="flex max-h-[86dvh] flex-col"
        >
          <DialogHeader className="px-5 pb-3 pt-5 text-start">
            <DialogTitle className="pe-8 text-start text-base font-semibold tracking-tight text-foreground">
              {isLiveSession
                ? t("memorization.summary.liveTitle", "Session mistakes")
                : t("memorization.summary.title", "Session review")}
            </DialogTitle>
            <DialogDescription className="text-start text-xs leading-relaxed text-muted-foreground">
              {isLiveSession
                ? t(
                    "memorization.summary.liveSubtitle",
                    "Recitation continues while you review detected mistakes.",
                  )
                : t(
                    "memorization.summary.subtitle",
                    "Review the words that need attention after this recitation session.",
                  )}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 px-5 pb-1">
            <div className="flex items-baseline justify-between gap-4 border-b border-border/50 pb-3">
              <span className="text-xs font-medium text-muted-foreground">
                {t("memorization.summary.wordsRecited", "Words recited")}
              </span>
              <span data-testid="memorization-summary-words" className="text-lg font-semibold tabular-nums text-foreground">
                {toLocaleNumeral(recitedCount, locale)}
              </span>
            </div>

            {allMistakes.length > 0 && (
              <div
                role="tablist"
                aria-label={t("memorization.summary.filtersAria", "Mistake filters")}
                className="grid grid-cols-2 gap-1 rounded-xl bg-muted/45 p-1 sm:grid-cols-4"
              >
                {FILTERS.map((value) => {
                  const selected = filter === value;
                  const count = filterCount(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={`memorization-summary-filter-${value}`}
                      onClick={() => setFilter(value)}
                      className={cn(
                        "fq-focus-ring inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors",
                        selected
                          ? "border-primary/25 bg-background text-primary shadow-sm"
                          : "border-transparent bg-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span>{filterLabel(value)}</span>
                      <span
                        className={cn(
                          "text-[11px] tabular-nums",
                          selected ? "text-primary/80" : "text-muted-foreground/75",
                        )}
                      >
                        {toLocaleNumeral(count, locale)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="fq-scroll-nice min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-3">
            {allMistakes.length === 0 ? (
              <div
                data-testid="memorization-summary-empty"
                className="flex flex-col items-center gap-2.5 rounded-2xl border border-primary/20 bg-primary/5 px-5 py-7 text-center"
              >
                <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                </span>
                <p className="text-sm font-medium leading-relaxed text-foreground">
                  {t(
                    "memorization.summary.empty",
                    "Well done! No mistakes were detected in this session.",
                  )}
                </p>
              </div>
            ) : visibleMistakes.length === 0 ? (
              <div
                data-testid="memorization-summary-filter-empty"
                className="rounded-2xl border border-border/50 bg-muted/25 px-4 py-6 text-center text-xs leading-relaxed text-muted-foreground"
              >
                {t(
                  "memorization.summary.filterEmpty",
                  "No mistakes in this category.",
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {(["recall", "pronunciation", "tajweed"] as const).map((category) => {
                  const group = visibleMistakes.filter((m) => mistakeCategory(m) === category);
                  if (!group.length) return null;
                  return <section key={category}>
                    <div className="flex items-center gap-2 px-1 pb-2 pt-1">
                      <span className={cn("size-2 rounded-full", category === "recall" ? "bg-destructive" : category === "pronunciation" ? "bg-primary" : "bg-warning")} aria-hidden="true" />
                      <h3 className="text-xs font-semibold text-foreground">{filterLabel(category)}</h3>
                      <span className="text-xs tabular-nums text-muted-foreground">{toLocaleNumeral(counts[category], locale)}</span>
                    </div>
                    <div className="fq-section-group overflow-hidden rounded-xl">
                    {group.map((mistake) => {
                      const index = visibleMistakeIndexById.get(mistake.id) ?? 0;
                      const arabicWord = resolveArabicWord(mistake);
                      const verseMeta = formatVerseMeta(mistake);
                      const playing = playingId === mistake.id;
                      return (
                    <div
                      data-testid={`memorization-summary-mistake-${index}`}
                      key={mistake.id}
                      className="fq-section-row !items-stretch gap-3 px-4 py-4 text-start"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "my-0.5 w-[3px] shrink-0 self-stretch rounded-full",
                          category === "recall" ? "bg-destructive/75" : category === "pronunciation" ? "bg-primary/80" : "bg-warning/80",
                          mistake.resolved && "opacity-60",
                        )}
                      />

                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex items-start justify-between gap-2.5">
                          <button
                            type="button"
                            data-testid={`memorization-summary-word-${index}`}
                            aria-label={t(
                              "memorization.summary.jumpAria",
                              "Show this word in the mushaf",
                            )}
                            onClick={() => focusMistakeInMushaf(mistake)}
                            className="fq-focus-ring group min-w-0 flex-1 rounded-md text-start transition-colors"
                          >
                            {arabicWord ? (
                              <>
                                <p
                                  lang="ar"
                                  dir="rtl"
                                  className="font-uthmanic truncate text-[26px] font-normal leading-snug text-foreground group-hover:text-primary"
                                >
                                  {arabicWord}
                                </p>
                                <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                                  {verseMeta}
                                </p>
                              </>
                            ) : (
                              <p className="text-[13px] font-semibold leading-snug text-foreground group-hover:text-primary">
                                {verseMeta}
                              </p>
                            )}
                          </button>

                          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
                            {mistake.resolved && (
                              <span
                                data-testid={`memorization-summary-corrected-${index}`}
                                className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                              >
                                <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
                                <span>{t("memorization.summary.corrected", "Corrected")}</span>
                              </span>
                            )}
                            <span
                              className={cn(
                                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                                category === "recall"
                                  ? "border-destructive/25 bg-destructive/10 text-destructive"
                                  : category === "pronunciation"
                                    ? "border-primary/25 bg-primary/10 text-primary"
                                    : "border-warning/30 bg-warning/15 text-warning",
                              )}
                            >
                              {ruleLabel(mistake)}
                            </span>
                            <button
                              type="button"
                              data-testid={`memorization-summary-listen-${index}`}
                              aria-label={t(
                                "memorization.summary.listenAria",
                                "Listen to the correct pronunciation",
                              )}
                              onClick={() => playWord(mistake)}
                              className={cn(
                                "fq-focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors",
                                playing
                                  ? "border-primary/40 bg-primary/15 text-primary"
                                  : "border-border/60 bg-background/80 text-muted-foreground hover:border-primary/35 hover:text-primary",
                              )}
                            >
                              <Volume2 className="size-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <p className="text-[13px] leading-relaxed text-foreground/85">
                          {ruleReason(mistake)}
                        </p>
                      </div>
                    </div>
                      );
                    })}
                    </div>
                  </section>;
                })}
              </div>
            )}
          </div>

          <p className="border-t border-border/40 px-5 py-2.5 text-center text-[11px] leading-relaxed text-muted-foreground">
            {t(
              "memorization.summary.nplDisclaimer",
              "Automated feedback may make mistakes and does not replace a qualified teacher.",
            )}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
