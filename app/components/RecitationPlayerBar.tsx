"use client";

import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { getNextPlaybackSpeed, recitedVerseLabelParts } from "@/app/utils/recitation";
import { REPEAT_COUNT_MAX } from "@/app/constants/recitation";
import { RepeatCount } from "@/app/types/recitation";
import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  Mic,
  Pause,
  Play,
  Repeat,
  Settings as SettingsIcon,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import { useRecitation } from "@/app/contexts/RecitationContext";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import { useNavOverlay } from "@/app/contexts/NavOverlayContext";
import { useIsReaderRoute } from "@/app/hooks/use-is-reader-route";
import useTranslations from "@/app/hooks/use-translations";
import { ReciterAvatar } from "@/app/components/recitation/ReciterAvatar";
import { ReciterCombobox } from "@/app/components/recitation/ReciterCombobox";
import { MemorizationControlsBar } from "@/app/components/recitation/MemorizationControlsBar";
import { DevRecitationDiagnosticsChip } from "@/app/components/recitation/DevRecitationDiagnosticsChip";
import { MemorizationConsentDialog } from "@/app/components/recitation/MemorizationConsentDialog";
import { MemorizationSessionSummarySheet } from "@/app/components/recitation/MemorizationSessionSummarySheet";
import { MemorizationWordFeedbackPopover } from "@/app/components/recitation/MemorizationWordFeedbackPopover";
import { RailAudioWave } from "@/app/components/recitation/RailAudioWave";
import { cn } from "@/lib/utils";

// Fixed bottom bar, mounted app-wide in app/[locale]/layout.tsx. On reader
// routes (self + grant) it provides separate, clearly organized Listen (QDC
// audio) and Memorize (on-device tracking) modes without overlapping chrome.
// At >=1367px (Desktop Reading Group, all viewport heights), globals.css transforms
// fq-recitation-bar-rail into a narrow 56px vertical rail fixed to the screen-right.
export const RecitationPlayerBar = () => {
  const {
    status,
    currentVerseKey,
    recitedPage,
    chapters,
    reciters,
    settings,
    updateSettings,
    pageFirstVerseKey,
    play,
    togglePlayPause,
    stop,
    skipToNextVerse,
    skipToPreviousVerse,
    canSkipNext,
    canSkipPrevious,
    skipToNextWord,
    skipToPreviousWord,
    canSkipNextWord,
    canSkipPreviousWord,
    resetPerAyahRepeat,
    openSettings,
    playbackError,
    audioElementRef,
  } = useRecitation();
  const {
    status: memorizationStatus,
    requestStart: requestMemorizationStart,
    prewarmOnIntent: prewarmMemorizationOnIntent,
  } = useMemorization();
  const { isOverlayMode, overlayVisible } = useNavOverlay();
  const isOnReaderRoute = useIsReaderRoute();
  const locale = useLocale();
  const t = useTranslations();
  const tRich = useNextIntlTranslations("recitation");

  const isIdle = status === "idle";
  const isMemorizing = memorizationStatus !== "idle";
  const isMemorizationBarPinned =
    memorizationStatus === "downloading" ||
    memorizationStatus === "warming-up" ||
    memorizationStatus === "error";

  if (!isOnReaderRoute) return null;
  if (isIdle && !isMemorizing && !pageFirstVerseKey) return null;

  const reciter = reciters.find((r) => r.id === settings.reciterId);
  const isPlaying = status === "playing";
  const isLoading = status === "loading";

  const verseLabelParts = recitedVerseLabelParts(
    currentVerseKey,
    recitedPage,
    chapters,
    locale,
  );

  const handlePlayPause = () => {
    if (isIdle) {
      if (pageFirstVerseKey) play(pageFirstVerseKey);
      return;
    }
    togglePlayPause();
  };

  const PER_AYAH_CYCLE: RepeatCount[] = [
    ...Array.from({ length: REPEAT_COUNT_MAX }, (_, i) => i + 1),
    "infinite",
  ];
  const repeatValue = settings.perAyahRepeatCount;
  const repeatActive = repeatValue !== 1;
  const repeatLabel =
    repeatValue === "infinite"
      ? t("recitation.repeatCycleInfinite", "Repeat current ayah endlessly")
      : repeatValue === 1
        ? t("recitation.repeatCycleOff", "No ayah repetition")
        : tRich("repeatCycleTimes", {
            count: repeatValue,
            n: toLocaleNumeral(repeatValue, locale),
          });
  const handleRepeatCycle = () => {
    const idx = PER_AYAH_CYCLE.indexOf(repeatValue);
    const next = PER_AYAH_CYCLE[(idx + 1) % PER_AYAH_CYCLE.length];
    updateSettings({ perAyahRepeatCount: next });
    resetPerAyahRepeat();
  };

  const handleSpeedCycle = () => {
    updateSettings({
      playbackSpeed: getNextPlaybackSpeed(settings.playbackSpeed),
    });
  };

  const playTriggerButton = (
    <button
      type="button"
      data-state={
        playbackError
          ? "error"
          : isLoading
            ? "loading"
            : isPlaying
              ? "playing"
              : "idle"
      }
      aria-label={
        isPlaying
          ? t("recitation.pause", "Pause")
          : isIdle
            ? t("recitation.listen", "Listen")
            : t("recitation.resume", "Resume")
      }
      title={
        isPlaying
          ? t("recitation.pause", "Pause")
          : isIdle
            ? t("recitation.listen", "Listen")
            : t("recitation.resume", "Resume")
      }
      aria-pressed={isPlaying}
      onClick={() => void handlePlayPause()}
      disabled={isLoading}
      className={cn(
        "fq-focus-ring relative flex shrink-0 items-center justify-center rounded-full disabled:opacity-60",
        isIdle
          ? "fq-chrome-btn-live size-9"
          : "fq-recitation-play size-9",
      )}
    >
      {!isIdle && <span className="fq-recitation-play-ring" aria-hidden="true" />}
      {isPlaying ? (
        <Pause className="size-4 fill-current" strokeWidth={1} />
      ) : isIdle ? (
        <Headphones className="size-[18px]" strokeWidth={1.75} />
      ) : (
        <Play
          className="size-4 translate-x-px fill-current"
          strokeWidth={1}
        />
      )}
    </button>
  );

  const memorizeTriggerButton = (
    <button
      type="button"
      data-testid="memorization-start-button"
      aria-label={t("memorization.start", "Start memorization")}
      title={t("memorization.start", "Start memorization")}
      onPointerDown={prewarmMemorizationOnIntent}
      onClick={requestMemorizationStart}
      className="fq-memorization-trigger fq-chrome-btn-live fq-focus-ring size-9"
    >
      <Mic className="size-[18px]" strokeWidth={1.75} />
    </button>
  );

  const settingsButton = (
    <button
      type="button"
      aria-label={t("recitation.settingsTitle", "Recitation settings")}
      title={t("recitation.settingsTitle", "Recitation settings")}
      onClick={() => openSettings()}
      className={cn(
        "fq-focus-ring size-9",
        isIdle ? "fq-chrome-btn-live" : "fq-chrome-btn",
      )}
    >
      <SettingsIcon className="size-[18px]" strokeWidth={1.75} />
    </button>
  );

  return (
    <>
      <div
        className={cn(
          "fq-recitation-bar fq-chrome-bar fq-chrome-bar-bottom fixed inset-x-0 bottom-0 z-40",
          "fq-recitation-bar-rail",
          isOverlayMode && "transition-transform duration-300 motion-reduce:transition-none",
          isOverlayMode &&
            !overlayVisible &&
            !isMemorizationBarPinned &&
            "translate-y-full",
        )}
        style={{
          paddingBottom: "max(0.25rem, env(safe-area-inset-bottom, 0px))",
          paddingLeft: "env(safe-area-inset-left, 0px)",
          paddingRight: "env(safe-area-inset-right, 0px)",
          transitionTimingFunction: isOverlayMode
            ? "cubic-bezier(0.23, 1, 0.32, 1)"
            : undefined,
        }}
      >
        <span
          aria-hidden="true"
          className="fq-tray-grip mx-auto mt-1 mb-0 block h-[3px] w-7 rounded-full bg-foreground/20 md:mt-1.5 md:mb-0.5"
        />
        <RailAudioWave
          isPlaying={isPlaying}
          isActive={!isIdle && !isMemorizing}
          audioElementRef={audioElementRef}
        />
        {isMemorizing ? (
          <MemorizationControlsBar />
        ) : (
          <div
            className={cn(
              "mx-auto flex px-3.5 md:px-4",
              isIdle
                ? playbackError
                  ? "max-w-[340px] flex-row items-center justify-between gap-1 py-0 md:py-0.5"
                  : "max-w-[340px] flex-row items-center justify-between py-0 md:py-0.5"
                : "max-w-lg flex-col py-1 md:max-w-4xl md:flex-row md:items-center md:justify-between md:gap-3",
            )}
          >
            {/* Row 1 (active mobile) / contents (idle & tablet+): Reciter info + utilities */}
            <div
              className={cn(
                "fq-recitation-row-lead",
                isIdle
                  ? "contents"
                  : "flex items-center justify-between gap-2 border-b border-[hsl(var(--chrome-hairline))] pb-1.5 md:contents",
              )}
            >
              {/* Identity for rail (hidden on horizontal bar) */}
              <div className="fq-rail-zone fq-rail-lead">
                <ReciterCombobox
                  reciters={reciters}
                  value={settings.reciterId}
                  onChange={(id) => updateSettings({ reciterId: id })}
                  portalContainer={null}
                  contentClassName="w-64 p-0"
                  side="left"
                  trigger={({ open }) => {
                    const label = reciter
                      ? tRich("selectReciterWithName", {
                          name: reciter.translatedName,
                        })
                      : t("recitation.reciter", "Reciter");
                    return (
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={label}
                        title={label}
                        className="fq-recitation-rail-reciter fq-recitation-lead-btn fq-focus-ring relative hidden items-center justify-center rounded-full"
                      >
                        <span className="flex size-6 items-center justify-center overflow-hidden rounded-full bg-[hsl(var(--chrome-tonal))] text-[hsl(var(--control-live))] ring-1 ring-[hsl(var(--chrome-hairline))]">
                          <ReciterAvatar
                            src={reciter?.avatar}
                            className="size-full bg-transparent"
                            iconClassName="size-3.5"
                          />
                        </span>
                      </button>
                    );
                  }}
                />
              </div>

              {/* Section 1: Reciter Avatar & Active Verse Metadata */}
              <div
                className={cn(
                  "fq-recitation-info flex min-w-0 items-center gap-2 md:order-1",
                  isIdle
                    ? playbackError
                      ? "order-1 min-w-0 flex-1 justify-start"
                      : "order-1 flex-1 justify-center"
                    : "flex-1",
                )}
              >
                <ReciterCombobox
                  reciters={reciters}
                  value={settings.reciterId}
                  onChange={(id) => updateSettings({ reciterId: id })}
                  portalContainer={null}
                  contentClassName="w-64 p-0"
                  side="top"
                  trigger={({ open }) => {
                    const label = reciter
                      ? tRich("selectReciterWithName", {
                          name: reciter.translatedName,
                        })
                      : t("recitation.reciter", "Reciter");
                    return (
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={label}
                        title={label}
                        className="fq-recitation-reciter-name fq-chrome-btn-live fq-focus-ring relative size-9 shrink-0"
                      >
                        <span className="flex size-6 items-center justify-center overflow-hidden rounded-full bg-[hsl(var(--chrome-tonal))] text-[hsl(var(--control-live))] ring-1 ring-[hsl(var(--chrome-hairline))]">
                          <ReciterAvatar
                            src={reciter?.avatar}
                            className="size-full bg-transparent"
                            iconClassName="size-3.5"
                          />
                        </span>
                      </button>
                    );
                  }}
                />
                {isIdle && playbackError === "offline-unavailable" ? (
                  <p className="truncate text-xs text-destructive">
                    {t(
                      "recitation.offlineUnavailable",
                      "Not available offline",
                    )}
                  </p>
                ) : isIdle && playbackError === "playback-failed" ? (
                  <p className="truncate text-xs text-destructive">
                    {t("recitation.playbackFailed", "Playback failed")}
                  </p>
                ) : !isIdle && (verseLabelParts || currentVerseKey) ? (
                  <div className="min-w-0 space-y-0.5">
                    <p className="fq-recitation-verse-key truncate text-[11px] font-normal leading-tight text-foreground/90">
                      {verseLabelParts
                        ? tRich("recitedVerseLabel", verseLabelParts)
                        : currentVerseKey}
                    </p>
                    {reciter?.translatedName ? (
                      <p className="truncate text-[11px] font-normal leading-tight text-[hsl(var(--control-inert))]/85">
                        {reciter.translatedName}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Section 2: Utilities (End flank) */}
              <div
                className={cn(
                  "fq-rail-zone fq-rail-utils flex shrink-0 items-center gap-0.5",
                  isIdle
                    ? playbackError
                      ? "order-3 justify-end"
                      : "order-3 flex-1 justify-center"
                    : "md:order-3 md:flex-1 md:justify-end",
                )}
              >
                {settingsButton}
                {!isIdle && (
                  <button
                    type="button"
                    aria-label={t("recitation.stop", "Stop")}
                    title={t("recitation.stop", "Stop")}
                    onClick={stop}
                    className="fq-recitation-stop-bar fq-chrome-btn fq-focus-ring size-9"
                  >
                    <Square className="size-4" strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>

            {/* Center Control Cluster: icons-only Listen + Memorize when idle; harmonized transport when active */}
            <div
              className={cn(
                "fq-rail-zone fq-rail-transport flex items-center",
                isIdle
                  ? playbackError
                    ? "order-2 shrink-0 justify-center gap-1"
                    : "order-2 flex-[2] justify-around"
                  : "shrink-0 justify-between gap-1 pt-1.5 pb-0.5 md:order-2 md:justify-center md:gap-1.5 md:py-0",
              )}
            >
              {isIdle ? (
                <>
                  {playTriggerButton}
                  {memorizeTriggerButton}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-label={repeatLabel}
                    title={repeatLabel}
                    onClick={handleRepeatCycle}
                    className={cn(
                      "fq-chrome-btn fq-focus-ring relative size-9",
                      repeatActive && "fq-chrome-tonal-active",
                    )}
                  >
                    <Repeat className="size-4" strokeWidth={1.75} />
                    {repeatActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute -end-0.5 -top-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-[11px] font-medium leading-none text-primary-foreground tabular-nums"
                      >
                        {repeatValue === "infinite" ? "∞" : repeatValue}
                      </span>
                    ) : null}
                  </button>

                  <button
                    type="button"
                    aria-label={t("recitation.previousAyah", "Previous ayah")}
                    title={t("recitation.previousAyah", "Previous ayah")}
                    onClick={skipToPreviousVerse}
                    disabled={!canSkipPrevious}
                    className="fq-chrome-btn-live fq-focus-ring size-9 rtl:rotate-180 disabled:pointer-events-none disabled:opacity-30"
                  >
                    <SkipBack className="size-[17px]" strokeWidth={1.75} />
                  </button>

                  <button
                    type="button"
                    aria-label={t("recitation.previousWord", "Previous word")}
                    title={t("recitation.previousWord", "Previous word")}
                    onClick={skipToPreviousWord}
                    disabled={!canSkipPreviousWord}
                    className="fq-chrome-btn fq-focus-ring size-8 rtl:rotate-180 disabled:pointer-events-none disabled:opacity-30"
                  >
                    <ChevronLeft className="size-4" strokeWidth={1.9} />
                  </button>

                  {playTriggerButton}

                  <button
                    type="button"
                    aria-label={t("recitation.nextWord", "Next word")}
                    title={t("recitation.nextWord", "Next word")}
                    onClick={skipToNextWord}
                    disabled={!canSkipNextWord}
                    className="fq-chrome-btn fq-focus-ring size-8 rtl:rotate-180 disabled:pointer-events-none disabled:opacity-30"
                  >
                    <ChevronRight className="size-4" strokeWidth={1.9} />
                  </button>

                  <button
                    type="button"
                    aria-label={t("recitation.nextAyah", "Next ayah")}
                    title={t("recitation.nextAyah", "Next ayah")}
                    onClick={skipToNextVerse}
                    disabled={!canSkipNext}
                    className="fq-chrome-btn-live fq-focus-ring size-9 rtl:rotate-180 disabled:pointer-events-none disabled:opacity-30"
                  >
                    <SkipForward className="size-[17px]" strokeWidth={1.75} />
                  </button>

                  <button
                    type="button"
                    data-testid="recitation-speed-button"
                    aria-label={tRich("playbackSpeedWithVal", {
                      speed: `${settings.playbackSpeed}x`,
                    })}
                    title={tRich("playbackSpeedWithVal", {
                      speed: `${settings.playbackSpeed}x`,
                    })}
                    onClick={handleSpeedCycle}
                    className={cn(
                      "fq-recitation-speed-btn fq-chrome-btn fq-focus-ring relative h-8 min-w-[38px] px-1.5 text-[11px] font-semibold tabular-nums md:text-xs",
                      settings.playbackSpeed !== 1 && "fq-chrome-tonal-active",
                    )}
                  >
                    <span>{settings.playbackSpeed}x</span>
                  </button>

                  <button
                    type="button"
                    aria-label={t("recitation.stop", "Stop")}
                    title={t("recitation.stop", "Stop")}
                    onClick={stop}
                    className="fq-recitation-stop-rail fq-chrome-btn fq-focus-ring hidden size-9"
                  >
                    <Square className="size-4" strokeWidth={1.75} />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <MemorizationConsentDialog />
      <MemorizationSessionSummarySheet />
      <MemorizationWordFeedbackPopover />
      <DevRecitationDiagnosticsChip />
    </>
  );
};
