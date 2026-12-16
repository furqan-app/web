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

      <div
        className={cn(
          "mx-auto flex flex-row items-center justify-between gap-2 px-4 py-1",
          isListening && !blockedError ? "max-w-[380px]" : "max-w-lg md:max-w-4xl",
        )}
      >
        <div className="fq-recitation-row-lead contents">
          {/* Desktop rail top indicator */}
          <div className="fq-rail-zone fq-rail-lead">
            <div
              title={statusText}
              className={cn(
                "fq-recitation-rail-reciter relative hidden size-8 items-center justify-center rounded-full text-[11px] font-medium",
                isError
                  ? "bg-destructive/15 text-destructive"
                  : isListening
                    ? "fq-chrome-tonal-active"
                    : "bg-[hsl(var(--chrome-tonal))] text-[hsl(var(--control-inert))]",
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

          {/* Mobile & tablet compact live status: dot-only while listening */}
          <div
            className={cn(
              "fq-recitation-info order-1 flex min-w-0 items-center gap-2",
              isListening && !blockedError ? "shrink-0" : "flex-1",
            )}
          >
            {isError ? (
              <AlertCircle
                className="size-4 shrink-0 text-destructive"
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
                    : "bg-[hsl(var(--control-inert))]/60",
                )}
              />
            )}
            {isListening && !blockedError ? (
              <span className="sr-only">{statusText}</span>
            ) : (
              <p
                className={cn(
                  "truncate text-xs font-medium",
                  isError || blockedError ? "text-destructive" : "text-foreground",
                )}
              >
                {statusText}
              </p>
            )}
          </div>

          {/* Balanced utilities zone (strictness icon + error dismiss) */}
          <div className="fq-rail-zone fq-rail-utils order-3 flex shrink-0 items-center justify-end gap-1">
            {isListening && (
              <button
                type="button"
                data-testid="memorization-strictness-button"
                data-strictness={strictness}
                aria-label={strictnessAria}
                title={strictnessAria}
                onClick={cycleStrictness}
                className={cn(
                  "fq-memorization-trigger fq-chrome-btn fq-focus-ring size-10",
                  strictness !== "easy" && "fq-chrome-tonal-active",
                )}
              >
                <StrictnessIcon className="size-[18px] shrink-0" strokeWidth={1.75} />
              </button>
            )}
            {isError && (
              <button
                type="button"
                aria-label={t("memorization.dismiss", "Dismiss")}
                title={t("memorization.dismiss", "Dismiss")}
                onClick={dismissError}
                className="fq-chrome-btn fq-focus-ring size-10"
              >
                <X className="size-[18px]" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Center icons-only primary action zone (calm neutral Stop icon — ADR 0083) */}
        <div className="fq-rail-zone fq-rail-transport order-2 flex shrink-0 items-center justify-center gap-2 md:gap-2.5">
          {isListening && hideWords && (
            <button
              type="button"
              data-testid="memorization-hint-button"
              aria-label={t("memorization.hint", "Hint")}
              title={t("memorization.hint", "Hint")}
              onClick={revealHint}
              className={cn(
                "fq-memorization-trigger fq-chrome-btn-live fq-focus-ring size-10",
                blockedError && "bg-destructive/15 text-destructive",
              )}
            >
              <Lightbulb className="size-[18px] shrink-0" strokeWidth={1.75} />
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
                "fq-memorization-trigger fq-chrome-btn-live fq-focus-ring size-10",
                !hideWords && "fq-chrome-tonal-active",
              )}
            >
              {hideWords ? (
                <Eye className="size-[18px] shrink-0" strokeWidth={1.75} />
              ) : (
                <EyeOff className="size-[18px] shrink-0" strokeWidth={1.75} />
              )}
            </button>
          )}

          {isListening && (
            <button
              type="button"
              data-testid="memorization-stop-button"
              aria-label={t("memorization.stop", "Stop")}
              title={t("memorization.stop", "Stop")}
              onClick={() => void stop()}
              className="fq-memorization-trigger fq-chrome-btn fq-focus-ring size-10"
            >
              <Square className="size-4 shrink-0" strokeWidth={1.75} />
            </button>
          )}

          {(isDownloading || isWarmingUp) && (
            <button
              type="button"
              data-testid="memorization-cancel-button"
              aria-label={t("memorization.cancel", "Cancel")}
              title={t("memorization.cancel", "Cancel")}
              onClick={isDownloading ? cancelDownload : () => void stop()}
              className="fq-memorization-trigger fq-chrome-btn fq-focus-ring size-10"
            >
              <X className="size-[18px] shrink-0" strokeWidth={1.75} />
            </button>
          )}

          {isError && (
            <button
              type="button"
              data-testid="memorization-retry-button"
              aria-label={t("memorization.retry", "Retry")}
              title={t("memorization.retry", "Retry")}
              onClick={requestStart}
              className="fq-memorization-trigger fq-chrome-btn fq-chrome-tonal-active fq-focus-ring size-10"
            >
              <RotateCcw className="size-[18px] shrink-0" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
