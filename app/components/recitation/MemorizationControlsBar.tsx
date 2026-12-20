"use client";

import type { CSSProperties } from "react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lightbulb,
  Loader2,
  Mic,
  RotateCcw,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Square,
  X,
} from "lucide-react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { MemorizationListeningWave } from "@/app/components/recitation/MemorizationListeningWave";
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
    mistakeCounts,
    openSessionSummary,
    fallbackAvailable,
    switchToFallbackEngine,
    subscribeAudioLevel,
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
        ? error.code === "needs-connection"
          ? error.needs === "lease"
            ? t(
                "memorization.errors.needsConnectionLease",
                "An active connection is needed to renew the Tajweed engine lease.",
              )
            : t(
                "memorization.errors.needsConnectionModel",
                "Connect to the internet to download the recitation engine for the first time.",
              )
          : t(`memorization.errors.${error.code}`, error.message)
        : blockedError
          ? t("memorization.checkWord", "Check word")
          : t("memorization.listening", "Listening");

  const totalMistakes = mistakeCounts.major + mistakeCounts.tajweed;
  const fallbackLabel = t(
    "memorization.switchToOfflineFallback",
    "Switch to offline recitation",
  );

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
          "mx-auto flex flex-row items-center justify-between gap-1.5 px-4 py-1.5",
          isListening && !blockedError
            ? "max-w-[400px]"
            : "max-w-lg md:max-w-4xl",
        )}
      >
        <div className="fq-recitation-row-lead contents">
          {/* Desktop rail top indicator */}
          <div className="fq-rail-zone fq-rail-lead hidden">
            <div
              title={statusText}
              className={cn(
                "fq-recitation-rail-reciter relative hidden size-8 items-center justify-center rounded-full text-[11px] font-medium",
                isError
                  ? "bg-destructive/15 text-destructive"
                  : isListening
                    ? "bg-transparent"
                    : isWarmingUp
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
              ) : isWarmingUp ? (
                <Loader2
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : isListening ? (
                <MemorizationListeningWave
                  active
                  compact
                  blocked={Boolean(blockedError)}
                  subscribeLevel={subscribeAudioLevel}
                />
              ) : (
                <Mic className="size-4" aria-hidden="true" />
              )}
            </div>
          </div>

          {/* Mobile & tablet compact live status: circular reactive wave while listening */}
          <div
            className={cn(
              "fq-recitation-info order-1 flex min-w-0 items-center gap-2",
              isListening && !blockedError ? "shrink-0 justify-start" : "flex-1",
            )}
          >
            {isError ? (
              <AlertCircle
                className="size-4 shrink-0 text-destructive"
                aria-hidden="true"
              />
            ) : isWarmingUp || isDownloading ? (
              <Loader2
                className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : isListening ? (
              <MemorizationListeningWave
                active
                blocked={Boolean(blockedError)}
                subscribeLevel={subscribeAudioLevel}
              />
            ) : (
              <span
                aria-hidden="true"
                className="inline-block size-2 shrink-0 rounded-full bg-[hsl(var(--control-inert))]/60"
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

          {/* Balanced utilities zone (error counter pill + calm strictness toggle) */}
          <div
            className={cn(
              "fq-rail-zone fq-rail-utils",
              isListening && !blockedError
                ? "contents"
                : "order-3 flex min-w-0 shrink-0 items-center justify-end gap-1.5",
            )}
          >
            {isListening && totalMistakes > 0 && (
              <button
                type="button"
                data-testid="memorization-error-counter"
                aria-label={tMem("errorCounterAria", {
                  major: toLocaleNumeral(mistakeCounts.major, locale),
                  tajweed: toLocaleNumeral(mistakeCounts.tajweed, locale),
                })}
                title={tMem("errorCounterAria", {
                  major: toLocaleNumeral(mistakeCounts.major, locale),
                  tajweed: toLocaleNumeral(mistakeCounts.tajweed, locale),
                })}
                onClick={() => openSessionSummary?.()}
                className={cn(
                  "fq-mem-error-counter fq-focus-ring inline-flex h-9 min-w-[36px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-border/70 bg-background/85 px-2.5 text-[11px] font-semibold tabular-nums text-foreground transition-colors hover:bg-muted/70",
                  isListening && !blockedError && "order-5",
                )}
              >
                {mistakeCounts.major > 0 && (
                  <span className="inline-flex items-center gap-1 leading-none text-destructive">
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
                    <span>{toLocaleNumeral(mistakeCounts.major, locale)}</span>
                  </span>
                )}
                {mistakeCounts.tajweed > 0 && (
                  <span className="inline-flex items-center gap-1 leading-none text-warning">
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
                    <span>{toLocaleNumeral(mistakeCounts.tajweed, locale)}</span>
                  </span>
                )}
              </button>
            )}
            {isError && fallbackAvailable && (
              <button
                type="button"
                data-testid="memorization-fallback-button"
                aria-label={fallbackLabel}
                title={fallbackLabel}
                onClick={switchToFallbackEngine}
                className="fq-mem-fallback-btn fq-focus-ring inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-warning/50 bg-warning/10 px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-warning/20"
              >
                <RotateCcw className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="fq-mem-fallback-label">{fallbackLabel}</span>
              </button>
            )}
            {isListening && (
              <button
                type="button"
                data-testid="memorization-strictness-button"
                data-strictness={strictness}
                aria-label={strictnessAria}
                title={strictnessAria}
                onClick={cycleStrictness}
                className={cn(
                  "fq-memorization-trigger fq-chrome-btn fq-focus-ring size-9 shrink-0",
                  isListening && !blockedError && "order-6",
                  strictness !== "easy" &&
                    "border border-primary/25 bg-primary/10 text-primary",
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
        <div
          className={cn(
            "fq-rail-zone fq-rail-transport",
            isListening && !blockedError
              ? "contents"
              : "order-2 flex shrink-0 items-center justify-center gap-2 md:gap-2.5",
          )}
        >
          {isListening && hideWords && (
            <button
              type="button"
              data-testid="memorization-hint-button"
              aria-label={t("memorization.hint", "Hint")}
              title={t("memorization.hint", "Hint")}
              onClick={revealHint}
              className={cn(
                "fq-memorization-trigger fq-chrome-btn-live fq-focus-ring size-9 shrink-0",
                isListening && !blockedError && "order-2",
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
                "fq-memorization-trigger fq-chrome-btn-live fq-focus-ring size-9 shrink-0",
                isListening && !blockedError && "order-3",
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
              className={cn(
                "fq-memorization-trigger fq-chrome-btn fq-focus-ring size-9 shrink-0",
                isListening && !blockedError && "order-4",
              )}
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
