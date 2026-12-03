"use client";

import { useState } from "react";
import { ExternalLink, Trash2 } from "lucide-react";
import { TILAWA_ATTRIBUTION_URL } from "@/app/constants/recitation";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import useTranslations from "@/app/hooks/use-translations";
import {
  MEMORIZATION_STRICTNESS_ORDER,
  type MemorizationStrictness,
} from "@/app/lib/recitation-tracker";
import { cn } from "@/lib/utils";

/**
 * Settings rows under "Device & Recitation" exposing memorization strictness
 * selection plus on-device speech model cache status, cleanup, and CC BY 4.0
 * attribution (ADR 0080).
 */
export function OfflineMemorizationSection() {
  const t = useTranslations();
  const { isModelCached, status, clearCache, strictness, setStrictness } =
    useMemorization();
  const [clearing, setClearing] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);

  const strictnessDescription =
    strictness === "easy"
      ? t(
          "memorization.strictnessDescEasy",
          "Best for children & beginners — forgiving on pronunciation while catching forgotten words and verses.",
        )
      : strictness === "medium"
        ? t(
            "memorization.strictnessDescMedium",
            "Balanced for most reciters — catches word mistakes clearly with moderate pronunciation flexibility.",
          )
        : t(
            "memorization.strictnessDescStrict",
            "For fluent reciters — highest sensitivity to word mistakes and pronunciation mismatches.",
          );

  const levelLabel = (level: MemorizationStrictness): string =>
    level === "easy"
      ? t("memorization.strictnessEasy", "Easy")
      : level === "medium"
        ? t("memorization.strictnessMedium", "Medium")
        : t("memorization.strictnessStrict", "Strict");

  const handleClear = async () => {
    setClearing(true);
    setClearFailed(false);
    try {
      await clearCache();
    } catch {
      setClearFailed(true);
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <div className="fq-section-row flex-col items-stretch gap-2">
        <div className="min-w-0">
          <span className="block text-[13px] font-medium leading-tight text-foreground">
            {t("memorization.strictnessLabel", "Strictness level")}
          </span>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {strictnessDescription}
          </p>
        </div>

        <div
          role="group"
          aria-label={t("memorization.strictnessLabel", "Strictness level")}
          className="grid grid-cols-3 gap-0.5 rounded-lg border border-border/50 bg-muted/50 p-0.5"
        >
          {MEMORIZATION_STRICTNESS_ORDER.map((level) => {
            const selected = strictness === level;
            return (
              <button
                key={level}
                type="button"
                data-testid={`settings-memorization-strictness-${level}`}
                aria-pressed={selected}
                onClick={() => setStrictness(level)}
                className={cn(
                  "fq-focus-ring inline-flex h-7 items-center justify-center rounded-md border px-2 text-center text-[11px] font-medium transition-colors",
                  selected
                    ? "border-primary/35 bg-primary/15 text-primary"
                    : "border-transparent bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {levelLabel(level)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="fq-section-row flex-col items-stretch gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium leading-tight text-foreground">
              {t("memorization.settingsTitle", "Voice memorization model")}
            </span>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
              {isModelCached
                ? t(
                    "memorization.settingsCached",
                    "Saved on device for offline use",
                  )
                : t(
                    "memorization.settingsNotCached",
                    "Downloads on first use (~25 MB)",
                  )}
            </p>
          </div>

          <button
            type="button"
            data-testid="clear-memorization-model-button"
            disabled={!isModelCached || status !== "idle" || clearing}
            onClick={() => void handleClear()}
            className="fq-focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/60 bg-transparent px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-40"
          >
            <Trash2 className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span>
              {clearing
                ? t("memorization.clearing", "Clearing...")
                : t("memorization.clearModel", "Clear model")}
            </span>
          </button>
        </div>

        {clearFailed && (
          <p role="alert" className="text-[11px] leading-snug text-destructive">
            {t(
              "memorization.clearFailed",
              "Could not clear the saved model. Please try again.",
            )}
          </p>
        )}

        <a
          href={TILAWA_ATTRIBUTION_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="fq-focus-ring inline-flex w-fit items-center gap-1 rounded text-[11px] font-normal text-muted-foreground/80 transition-colors hover:text-foreground"
        >
          <span>
            {t(
              "memorization.attribution",
              "Powered by Tilawa open-source speech model (CC BY 4.0)",
            )}
          </span>
          <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
        </a>
      </div>
    </>
  );
}
