"use client";

import { useCallback, useEffect, useState } from "react";
import { Volume2, X } from "lucide-react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import useTranslations from "@/app/hooks/use-translations";
import { useWordAudioPlayer } from "@/app/hooks/use-word-audio-player";
import type { ActiveMistake } from "@/app/lib/recitation-tracker";
import {
  formatExpressiveMistakeReason,
  mistakeRuleDescriptionFallback,
  mistakeRuleKey,
  mistakeRuleLabelFallback,
} from "@/app/lib/recitation-tracker/mistake-copy";
import {
  getCachedSurahName,
  getCachedUthmaniWordText,
  loadSurahNamesMap,
  type SurahNamesMap,
} from "@/app/lib/recitation-tracker/uthmani-word-lookup";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { cn } from "@/lib/utils";

type FeedbackEventDetail = {
  location?: string;
  text?: string;
  mistake?: ActiveMistake;
};

export const MEMORIZATION_WORD_FEEDBACK_EVENT = "fq:memorization-word-feedback";

function findMistakeForLocation(
  location: string | undefined,
  getMistakeAtLocation: ((loc: string) => ActiveMistake | null) | undefined,
  latestMistake: ActiveMistake | null | undefined,
  sessionSummary: { memorizationMistakes: ActiveMistake[]; tajweedMistakes: ActiveMistake[] } | null | undefined,
  fallbackMistake?: ActiveMistake,
): ActiveMistake | null {
  if (!location) return null;
  const fromLedger = getMistakeAtLocation?.(location);
  if (fromLedger) return fromLedger;
  if (latestMistake?.location === location) return latestMistake;
  const all = [
    ...(sessionSummary?.memorizationMistakes ?? []),
    ...(sessionSummary?.tajweedMistakes ?? []),
  ];
  return (
    all.find((mistake) => mistake.location === location) ??
    fallbackMistake ??
    null
  );
}

export function MemorizationWordFeedbackPopover() {
  const locale = useLocale();
  const t = useTranslations();
  const tMem = useNextIntlTranslations("memorization");
  const { getMistakeAtLocation, latestMistake, sessionSummary } = useMemorization();
  const [selected, setSelected] = useState<{
    location: string;
    text: string;
    mistake?: ActiveMistake;
  } | null>(null);
  const [surahNames, setSurahNames] = useState<SurahNamesMap | null>(null);
  const { playingKey, playWordAudio, stopWordAudio } = useWordAudioPlayer();

  const close = useCallback(() => {
    stopWordAudio();
    setSelected(null);
  }, [stopWordAudio]);

  useEffect(() => {
    if (!selected || surahNames) return;
    let active = true;
    void loadSurahNamesMap().then((loaded) => {
      if (active && loaded) setSurahNames(loaded);
    });
    return () => {
      active = false;
    };
  }, [selected, surahNames]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<FeedbackEventDetail>).detail;
      if (!detail?.location) return;
      setSelected({
        location: detail.location,
        text: detail.text ?? "",
        mistake: detail.mistake,
      });
    };
    window.addEventListener(MEMORIZATION_WORD_FEEDBACK_EVENT, handler);
    return () => {
      window.removeEventListener(MEMORIZATION_WORD_FEEDBACK_EVENT, handler);
    };
  }, []);

  useEffect(() => {
    if (!selected || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, selected]);

  if (!selected) return null;
  const mistake = findMistakeForLocation(
    selected.location,
    getMistakeAtLocation,
    latestMistake,
    sessionSummary,
    selected.mistake,
  );
  if (!mistake) return null;

  const playing = playingKey === mistake.id;

  const isTajweed = mistake.severity === "tajweed";
  const ruleKey = mistakeRuleKey(mistake);
  const ruleLabel = t(
    `memorization.rules.${ruleKey}`,
    mistakeRuleLabelFallback(mistake),
  );
  const baseReason = t(
    `memorization.rules.${ruleKey}Desc`,
    mistakeRuleDescriptionFallback(mistake),
  );
  const reason = formatExpressiveMistakeReason(mistake, locale, baseReason);
  const arabicWord = getCachedUthmaniWordText(
    mistake.location,
    selected.text || mistake.expected,
  );
  const surahName = getCachedSurahName(mistake.ref.surah, locale, surahNames);
  const ayahStr = toLocaleNumeral(mistake.ref.ayah, locale);
  const ayahMeta = surahName
    ? tMem("summary.ayahWithSurah", { surah: surahName, ayah: ayahStr })
    : tMem("summary.ayahLabel", {
        surah: toLocaleNumeral(mistake.ref.surah, locale),
        ayah: ayahStr,
      });

  const play = () => {
    playWordAudio(mistake.id, mistake.ref);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] z-50 flex justify-center px-3">
      <div
        role="dialog"
        aria-label={t("memorization.feedback.dialogAria", "Word feedback")}
        data-testid="memorization-word-feedback-popover"
        className="fq-panel-cast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-border/70 bg-popover p-3.5 text-start text-popover-foreground"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                isTajweed
                  ? "border-warning/30 bg-warning/15 text-warning"
                  : "border-destructive/30 bg-destructive/15 text-destructive",
              )}
            >
              {ruleLabel}
            </span>
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              {ayahMeta}
            </span>
          </div>
          {arabicWord && (
            <p
              lang="ar"
              dir="rtl"
              className="font-uthmanic mt-1.5 truncate text-xl font-medium leading-normal text-foreground"
            >
              {arabicWord}
            </p>
          )}
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {reason}
          </p>
          <button
            type="button"
            data-testid="memorization-word-feedback-listen"
            onClick={play}
            className="fq-focus-ring mt-2.5 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Volume2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {playing
                ? t("memorization.summary.playing", "Playing...")
                : t("memorization.summary.listen", "Listen")}
            </span>
          </button>
        </div>
        <button
          type="button"
          data-testid="memorization-word-feedback-close"
          aria-label={t("close", "Close")}
          onClick={close}
          className="fq-chrome-btn fq-focus-ring inline-flex size-8 shrink-0 items-center justify-center rounded-full"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
