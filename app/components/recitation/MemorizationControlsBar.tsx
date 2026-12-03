"use client";

import type { CSSProperties } from "react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lightbulb,
  Mic,
  RotateCcw,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Square,
  X,
} from "lucide-react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import useTranslations from "@/app/hooks/use-translations";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { cn } from "@/lib/utils";

/**
 * Active Memorization Mode bar rendered inside `.fq-recitation-bar` when the
 * tracker is downloading, warming up, listening, or showing an error.
 * Audio playback buttons are completely hidden so listening and memorization
 * states stay cleanly separated across mobile, tablet, and desktop rail.
 */
export function MemorizationControlsBar() {
  const locale = useLocale();
  const t = useTranslations();
  const tMem = useNextIntlTranslations("memorization");
  const {
    status,
    downloadProgress,
    blockedError,
    error,
    hideWords,
    strictness,
    cycleStrictness,
    stop,
    cancelDownload,
    requestStart,
    dismissError,
    revealHint,
    toggleHideWords,
  } = useMemorization();

  const strictnessLabel =
    strictness === "easy"
      ? t("memorization.strictnessEasy", "Easy")
      : strictness === "medium"
        ? t("memorization.strictnessMedium", "Medium")
        : t("memorization.strictnessStrict", "Strict");
  const strictnessAria = tMem("strictnessAria", { level: strictnessLabel });
  const StrictnessIcon =
    strictness === "easy"
      ? SignalLow
      : strictness === "medium"
        ? SignalMedium
        : SignalHigh;

  const percent = downloadProgress
    ? Math.max(0, Math.min(100, Math.round(downloadProgress.fraction * 100)))
    : 0;

  const isDownloading = status === "downloading";
  const isWarmingUp = status === "warming-up";
  const isListening = status === "listening";
  const isError = status === "error";

  const statusText = isDownloading
    ? tMem("downloadingPercent", { percent: toLocaleNumeral(percent, locale) })
    : isWarmingUp
      ? t("memorization.preparing", "Preparing...")
      : isError && error
        ? t(`memorization.errors.${error.code}`, error.message)
        : blockedError
          ? t("memorization.checkWord", "Check word")
          : t("memorization.listening", "Listening");

  return (
    <>
      {isDownloading && (
        <span
          aria-hidden="true"
          className="fq-mem-download-progress"
          style={{ "--fq-dl-progress": `${percent}%` } as CSSProperties}
        >
          <span className="fq-mem-download-progress-fill" />
        </span>
      )}

      <div className="mx-auto flex max-w-3xl flex-row items-center justify-between gap-1.5 px-2.5 py-1 md:max-w-5xl md:gap-2">
        <div className="fq-recitation-row-lead contents">
          {/* Desktop rail top indicator */}
          <div className="fq-rail-zone fq-rail-lead">
            <div
              title={statusText}
              className={cn(
                "fq-recitation-rail-reciter relative hidden size-8 items-center justify-center rounded-full border text-[11px] font-medium",
                isError
                  ? "border-destructive/60 bg-destructive/15 text-destructive"
                  : isListening
                    ? "border-primary/70 bg-accent/40 text-primary"
                    : "border-border bg-muted/50 text-muted-foreground",
              )}
            >
              {isDownloading && (
                <span
                  aria-hidden="true"
                  className="fq-mem-rail-progress-ring"
                  style={{ "--fq-dl-progress": `${percent}%` } as CSSProperties}
                />
              )}
              {isError ? (
                <AlertCircle className="size-4" aria-hidden="true" />
              ) : isDownloading ? (
                <span className="tabular-nums">{percent}%</span>
              ) : (
                <Mic
                  className={cn(
                    "size-4",
                    isListening && "animate-pulse motion-reduce:animate-none",
                  )}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>

          {/* Mobile & tablet compact live status */}
          <div
            className={cn(
              "fq-recitation-info order-1 flex min-w-0 items-center gap-1.5",
              isListening && !blockedError ? "shrink-0 md:flex-1" : "flex-1",
            )}
          >
            {isError ? (
              <AlertCircle
                className="size-3.5 shrink-0 text-destructive"
                aria-hidden="true"
              />
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "inline-block size-2 shrink-0 rounded-full",
                  isListening
                    ? blockedError
                      ? "bg-destructive"
                      : "bg-primary animate-pulse motion-reduce:animate-none"
                    : "bg-muted-foreground/60",
                )}
              />
            )}
            {isListening && !blockedError ? (
              <span className="sr-only">{statusText}</span>
            ) : (
              <p
                className={cn(
                  "truncate text-[11px] font-medium",
                  isError
                    ? "text-destructive"
                    : blockedError
                      ? "text-destructive"
                      : "text-foreground",
                )}
              >
                {statusText}
              </p>
            )}
          </div>

          {/* Balanced desktop rail bottom zone */}
          <div className="fq-rail-zone fq-rail-utils order-3 flex shrink-0 items-center justify-end gap-1 md:flex-1">
            {isListening && (
              <button
                type="button"
                data-testid="memorization-strictness-button"
                data-strictness={strictness}
                aria-label={strictnessAria}
                title={strictnessAria}
                onClick={cycleStrictness}
                className={cn(
                  "fq-memorization-trigger fq-focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors active:scale-[0.97]",
                  strictness === "easy"
                    ? "border-border/60 bg-muted/35 text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15",
                )}
              >
                <StrictnessIcon className="size-3 shrink-0" strokeWidth={1.8} />
                <span className="fq-recitation-mem-label">
                  {strictnessLabel}
                </span>
              </button>
            )}
            {isError && (
              <button
                type="button"
                aria-label={t("memorization.dismiss", "Dismiss")}
                title={t("memorization.dismiss", "Dismiss")}
                onClick={dismissError}
                className="fq-chrome-btn fq-focus-ring size-7"
              >
                <X className="size-3.5" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>

        {/* Center primary action zone (mobile, tablet, and desktop rail) */}
        <div className="fq-rail-zone fq-rail-transport order-2 flex shrink-0 items-center justify-center gap-1 md:gap-1.5">
          {isListening && hideWords && (
            <button
              type="button"
              data-testid="memorization-hint-button"
              aria-label={t("memorization.hint", "Hint")}
              title={t("memorization.hint", "Hint")}
              onClick={revealHint}
              className={cn(
                "fq-memorization-trigger fq-focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors active:scale-[0.97]",
                blockedError
                  ? "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/15"
                  : "border-border/60 bg-muted/35 text-foreground/90 hover:border-primary/50 hover:bg-accent/40",
              )}
            >
              <Lightbulb className="size-3 shrink-0" strokeWidth={1.8} />
              <span className="fq-recitation-mem-label">
                {t("memorization.hint", "Hint")}
              </span>
            </button>
          )}

          {isListening && (
            <button
              type="button"
              data-testid="memorization-visibility-toggle"
              aria-pressed={!hideWords}
              aria-label={
                hideWords
                  ? t("memorization.showTextAria", "Show mushaf text")
                  : t("memorization.hideTextAria", "Hide mushaf text")
              }
              title={
                hideWords
                  ? t("memorization.showTextAria", "Show mushaf text")
                  : t("memorization.hideTextAria", "Hide mushaf text")
              }
              onClick={toggleHideWords}
              className={cn(
                "fq-memorization-trigger fq-focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors active:scale-[0.97]",
                hideWords
                  ? "border-border/60 bg-muted/35 text-foreground/90 hover:border-primary/50 hover:bg-accent/40"
                  : "border-primary/45 bg-primary/10 text-primary hover:bg-primary/15",
              )}
            >
              {hideWords ? (
                <Eye className="size-3 shrink-0" strokeWidth={1.8} />
              ) : (
                <EyeOff className="size-3 shrink-0" strokeWidth={1.8} />
              )}
              <span className="fq-recitation-mem-label">
                {hideWords
                  ? t("memorization.showText", "Show")
                  : t("memorization.hideText", "Hide")}
              </span>
            </button>
          )}

          {isListening && (
            <button
              type="button"
              data-testid="memorization-stop-button"
              aria-label={t("memorization.stop", "Stop")}
              title={t("memorization.stop", "Stop")}
              onClick={() => void stop()}
              className="fq-memorization-trigger fq-focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-full border border-border/60 bg-muted/45 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive active:scale-[0.97]"
            >
              <Square className="size-2.5 shrink-0 fill-current" strokeWidth={1.8} />
              <span className="fq-recitation-mem-label">
                {t("memorization.stop", "Stop")}
              </span>
            </button>
          )}

          {(isDownloading || isWarmingUp) && (
            <button
              type="button"
              data-testid="memorization-cancel-button"
              aria-label={t("memorization.cancel", "Cancel")}
              title={t("memorization.cancel", "Cancel")}
              onClick={isDownloading ? cancelDownload : () => void stop()}
              className="fq-memorization-trigger fq-focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-full border border-border/60 bg-muted/45 px-2 text-[11px] font-medium text-foreground/90 transition-colors hover:bg-accent/50 active:scale-[0.97]"
            >
              <X className="size-3 shrink-0" strokeWidth={1.8} />
              <span className="fq-recitation-mem-label">
                {t("memorization.cancel", "Cancel")}
              </span>
            </button>
          )}

          {isError && (
            <button
              type="button"
              data-testid="memorization-retry-button"
              aria-label={t("memorization.retry", "Retry")}
              title={t("memorization.retry", "Retry")}
              onClick={requestStart}
              className="fq-memorization-trigger fq-focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-full border border-primary/50 bg-primary/10 px-2 text-[11px] font-medium text-primary transition-colors hover:bg-primary/15 active:scale-[0.97]"
            >
              <RotateCcw className="size-3 shrink-0" strokeWidth={1.8} />
              <span className="fq-recitation-mem-label">
                {t("memorization.retry", "Retry")}
              </span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}
