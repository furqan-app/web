"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Trash2 } from "lucide-react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import {
  QURANLAB_ATTRIBUTION_URL,
  TILAWA_ATTRIBUTION_URL,
} from "@/app/constants/recitation";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import useTranslations from "@/app/hooks/use-translations";
import {
  getModelTierApproxSizeMb,
  MEMORIZATION_ENGINE_ORDER,
  MEMORIZATION_SCOPE_ORDER,
  MEMORIZATION_STRICTNESS_ORDER,
  MODEL_TIER_ORDER,
  type MemorizationEngineId,
  type MemorizationScope,
  type MemorizationStrictness,
  type ModelTierPreference,
} from "@/app/lib/recitation-tracker";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { cn } from "@/lib/utils";

/**
 * Settings rows under "Device & Recitation" exposing memorization strictness,
 * tracking scope (`free` vs `page`), model tier quality (`auto` / `lite` / `full`),
 * plus on-device speech model cache status, cleanup, and CC BY 4.0 attribution (ADR 0080).
 */
export function OfflineMemorizationSection() {
  const locale = useLocale();
  const t = useTranslations();
  const tMem = useNextIntlTranslations("memorization");
  const {
    isModelCached,
    status,
    clearCache,
    strictness,
    setStrictness,
    scope,
    setScope,
    modelTier,
    resolvedModelTier,
    setModelTier,
    activeEngine,
    tajweedFormerAvailable,
    setEngine,
    sharingAvailability,
    sharingOn,
    refreshSharing,
    setSharing,
    deleteSharedRecordings,
  } = useMemorization();
  const [clearing, setClearing] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [sharingFailed, setSharingFailed] = useState(false);

  const isSessionIdle = status === "idle";
  const isTajweedFormer = activeEngine === "tajweedformer";

  useEffect(() => {
    if (!isTajweedFormer || sharingAvailability !== "unknown") return;
    void refreshSharing?.();
  }, [isTajweedFormer, refreshSharing, sharingAvailability]);
  const resolvedSizeMb = isTajweedFormer
    ? 56
    : getModelTierApproxSizeMb(resolvedModelTier ?? "lite");
  const activeScope = scope ?? "free";
  const activeTier = modelTier ?? "auto";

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

  const scopeDescription =
    activeScope === "page"
      ? t(
          "memorization.scopeDescPage",
          "Locks tracking to the current page for stronger error detection on single-surah pages.",
        )
      : t(
          "memorization.scopeDescFree",
          "Follows your voice anywhere in the Quran and jumps to matching pages automatically.",
        );

  const scopeLabel = (nextScope: MemorizationScope): string =>
    nextScope === "page"
      ? t("memorization.scopePage", "Current page")
      : t("memorization.scopeFree", "Free recitation");

  const modelTierDescription =
    activeTier === "full"
      ? t(
          "memorization.modelTierDescFull",
          "Higher accuracy for detecting mistakes (~68 MB). May take longer to warm up on older phones.",
        )
      : activeTier === "lite"
        ? t(
            "memorization.modelTierDescLite",
            "Faster startup and lower memory usage (~25 MB) — recommended for phones and tablets.",
          )
        : tMem("modelTierDescAuto", {
            size: toLocaleNumeral(resolvedSizeMb, locale),
          });

  const modelTierLabel = (tier: ModelTierPreference): string =>
    tier === "auto"
      ? t("memorization.modelTierAuto", "Auto")
      : tier === "lite"
        ? tMem("modelTierLite", { size: toLocaleNumeral(25, locale) })
        : tMem("modelTierFull", { size: toLocaleNumeral(68, locale) });

  const engineLabel = (id: MemorizationEngineId): string =>
    id === "tajweedformer"
      ? t("memorization.engineTajweedformer", "Live Tajweed")
      : t("memorization.engineTilawa", "Tilawa");

  const engineDescription = isTajweedFormer
    ? t(
        "memorization.engineDescTajweedformer",
        "Live recitation tracking with Tajweed rule feedback on this device (~56 MB).",
      )
    : t(
        "memorization.engineDescTilawa",
        "Word-recall memorization tracking with lightweight Lite/Full models.",
      );

  const handleSharingToggle = async () => {
    if (sharingBusy) return;
    setSharingBusy(true);
    setSharingFailed(false);
    try {
      await setSharing(!sharingOn);
    } catch {
      setSharingFailed(true);
    } finally {
      setSharingBusy(false);
    }
  };

  const handleDeleteShared = async () => {
    if (sharingBusy) return;
    setSharingBusy(true);
    setSharingFailed(false);
    try {
      await deleteSharedRecordings();
    } catch {
      setSharingFailed(true);
    } finally {
      setSharingBusy(false);
    }
  };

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
            {t("memorization.engineLabel", "Recitation engine")}
          </span>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {engineDescription}
          </p>
        </div>
        <div
          role="group"
          aria-label={t("memorization.engineLabel", "Recitation engine")}
          className="grid grid-cols-2 gap-0.5 rounded-lg border border-border/50 bg-muted/50 p-0.5"
        >
          {MEMORIZATION_ENGINE_ORDER.map((id) => {
            const selected = activeEngine === id;
            const unavailable =
              id === "tajweedformer" && tajweedFormerAvailable === false;
            return (
              <button
                key={id}
                type="button"
                data-testid={`settings-memorization-engine-${id}`}
                aria-pressed={selected}
                disabled={!isSessionIdle || unavailable}
                onClick={() => setEngine(id)}
                className={cn(
                  "fq-focus-ring inline-flex h-7 items-center justify-center rounded-md border px-2 text-center text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
                  selected
                    ? "border-primary/35 bg-primary/15 text-primary"
                    : "border-transparent bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {engineLabel(id)}
              </button>
            );
          })}
        </div>
      </div>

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

      <div className="fq-section-row flex-col items-stretch gap-2">
        <div className="min-w-0">
          <span className="block text-[13px] font-medium leading-tight text-foreground">
            {t("memorization.scopeLabel", "Tracking scope")}
          </span>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {scopeDescription}
          </p>
        </div>

        <div
          role="group"
          aria-label={t("memorization.scopeLabel", "Tracking scope")}
          className="grid grid-cols-2 gap-0.5 rounded-lg border border-border/50 bg-muted/50 p-0.5"
        >
          {MEMORIZATION_SCOPE_ORDER.map((nextScope) => {
            const selected = activeScope === nextScope;
            return (
              <button
                key={nextScope}
                type="button"
                data-testid={`settings-memorization-scope-${nextScope}`}
                aria-pressed={selected}
                disabled={!isSessionIdle}
                onClick={() => setScope(nextScope)}
                className={cn(
                  "fq-focus-ring inline-flex h-7 items-center justify-center rounded-md border px-2 text-center text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
                  selected
                    ? "border-primary/35 bg-primary/15 text-primary"
                    : "border-transparent bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {scopeLabel(nextScope)}
              </button>
            );
          })}
        </div>
      </div>

      {!isTajweedFormer && (
      <div className="fq-section-row flex-col items-stretch gap-2">
        <div className="min-w-0">
          <span className="block text-[13px] font-medium leading-tight text-foreground">
            {t("memorization.modelTierLabel", "Model quality")}
          </span>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {modelTierDescription}
          </p>
        </div>

        <div
          role="group"
          aria-label={t("memorization.modelTierLabel", "Model quality")}
          className="grid grid-cols-3 gap-0.5 rounded-lg border border-border/50 bg-muted/50 p-0.5"
        >
          {MODEL_TIER_ORDER.map((tier) => {
            const selected = activeTier === tier;
            return (
              <button
                key={tier}
                type="button"
                data-testid={`settings-memorization-tier-${tier}`}
                aria-pressed={selected}
                disabled={!isSessionIdle}
                onClick={() => setModelTier(tier)}
                className={cn(
                  "fq-focus-ring inline-flex h-7 items-center justify-center rounded-md border px-2 text-center text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
                  selected
                    ? "border-primary/35 bg-primary/15 text-primary"
                    : "border-transparent bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {modelTierLabel(tier)}
              </button>
            );
          })}
        </div>
      </div>

      )}

      {isTajweedFormer && (
        <div className="fq-section-row flex-col items-stretch gap-2">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium leading-tight text-foreground">
                {t(
                  "memorization.sharingLabel",
                  "Share recitation recordings with Quran Lab",
                )}
              </span>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                {t(
                  "memorization.sharingDesc",
                  "Optional. A recording leaves this device only after you agree through Quran Lab's consent flow. You can turn sharing off or delete what you shared at any time.",
                )}
              </p>
              {sharingAvailability === "unknown" && (
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                  {t(
                    "memorization.sharingCheckOnChange",
                    "Availability is checked with Quran Lab when you change this setting.",
                  )}
                </p>
              )}
            </div>
            <button
              type="button"
              role="switch"
              data-testid="settings-quranlab-sharing-toggle"
              aria-checked={sharingOn}
              aria-label={t(
                "memorization.sharingLabel",
                "Share recitation recordings with Quran Lab",
              )}
              aria-busy={sharingBusy || sharingAvailability === "unknown"}
              disabled={
                !isSessionIdle ||
                sharingBusy ||
                sharingAvailability === "unknown" ||
                (sharingAvailability === "unavailable" && !sharingOn)
              }
              onClick={() => void handleSharingToggle()}
              className={cn(
                "fq-focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-40",
              )}
            >
              <span
                className={cn(
                  "relative inline-flex h-6 w-11 items-center rounded-full border transition-colors",
                  sharingOn
                    ? "border-primary/40 bg-primary/70"
                    : "border-border/60 bg-muted",
                )}
              >
                <span
                  className={cn(
                    "inline-block size-4 rounded-full bg-background shadow-sm transition-transform",
                    sharingOn
                      ? "translate-x-5 rtl:-translate-x-5"
                      : "translate-x-1 rtl:-translate-x-1",
                  )}
                />
              </span>
            </button>
          </div>
          <button
            type="button"
            data-testid="settings-quranlab-sharing-delete"
            disabled={!isSessionIdle || sharingBusy}
            onClick={() => void handleDeleteShared()}
            className="fq-focus-ring inline-flex h-11 w-fit items-center gap-1 rounded-md border border-border/60 bg-transparent px-3 text-[11px] font-medium text-muted-foreground transition-colors hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-40"
          >
            <Trash2 className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span>
              {t("memorization.sharingDelete", "Delete what I shared")}
            </span>
          </button>
          {sharingAvailability === "unavailable" && (
            <p
              role="alert"
              data-testid="settings-quranlab-sharing-unavailable"
              className="text-[11px] leading-snug text-destructive"
            >
              {t(
                "memorization.sharingUnavailable",
                "Quran Lab is not offering recitation sharing on this device right now.",
              )}
            </p>
          )}
          {(sharingFailed || sharingAvailability === "error") &&
            sharingAvailability !== "unavailable" && (
              <p role="alert" className="text-[11px] leading-snug text-destructive">
                {t(
                  "memorization.sharingFailed",
                  "Could not load or update Quran Lab sharing. Please try again.",
                )}
              </p>
            )}
        </div>
      )}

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
                : tMem("settingsNotCachedSize", {
                    size: toLocaleNumeral(resolvedSizeMb, locale),
                  })}
            </p>
          </div>

          <button
            type="button"
            data-testid="clear-memorization-model-button"
            disabled={!isModelCached || !isSessionIdle || clearing}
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
          href={isTajweedFormer ? QURANLAB_ATTRIBUTION_URL : TILAWA_ATTRIBUTION_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="fq-focus-ring inline-flex w-fit items-center gap-1 rounded text-[11px] font-normal text-muted-foreground/80 transition-colors hover:text-foreground"
        >
          <span>
            {isTajweedFormer
              ? t(
                  "memorization.attributionQuranLab",
                  "Powered by Quran Lab TajweedFormer (NPL-1.3) · quranlab.ai",
                )
              : t(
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
