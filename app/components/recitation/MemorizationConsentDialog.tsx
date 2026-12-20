"use client";

import { Download, ExternalLink, Info, Mic } from "lucide-react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  QURANLAB_ATTRIBUTION_URL,
  TILAWA_ATTRIBUTION_URL,
} from "@/app/constants/recitation";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import { useCloseOnBackGesture } from "@/app/hooks/use-close-on-back-gesture";
import useTranslations from "@/app/hooks/use-translations";
import {
  getModelTierApproxSizeMb,
  type ResolvedModelTier,
} from "@/app/lib/recitation-tracker";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { cn } from "@/lib/utils";

const CONSENT_TIER_CHOICES: readonly ResolvedModelTier[] = ["lite", "full"];

/**
 * First-use confirmation gate before downloading the on-device `@tilawa/core`
 * speech model (~25 MB lite or ~68 MB full) and opening the microphone (ADR 0080).
 */
export function MemorizationConsentDialog() {
  const locale = useLocale();
  const t = useTranslations();
  const tMem = useNextIntlTranslations("memorization");
  const {
    consentOpen,
    setConsentOpen,
    confirmDownloadAndStart,
    resolvedModelTier,
    setModelTier,
    activeEngine,
  } = useMemorization();

  useCloseOnBackGesture(consentOpen, () => setConsentOpen(false));

  const activeTier: ResolvedModelTier = resolvedModelTier ?? "lite";
  const isTajweedFormer = activeEngine === "tajweedformer";
  const sizeMb = isTajweedFormer ? 56 : getModelTierApproxSizeMb(activeTier);
  const description = isTajweedFormer
    ? tMem("consentDescriptionTajweedformerSize", {
        size: toLocaleNumeral(sizeMb, locale),
      })
    : tMem("consentDescriptionSize", {
        size: toLocaleNumeral(sizeMb, locale),
      });

  return (
    <Dialog open={consentOpen} onOpenChange={setConsentOpen}>
      <DialogContent
        className="sm:max-w-sm"
        closeLabel={t("close", "Close")}
      >
        <DialogHeader className="px-10">
          <DialogTitle className="flex items-center justify-center gap-2 text-[15px] font-semibold text-foreground">
            <Mic className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {t("memorization.consentTitle", "Download voice memorization model")}
            </span>
          </DialogTitle>
          <DialogDescription className="pt-1 text-xs leading-relaxed text-muted-foreground">
            {description}
          </DialogDescription>
        </DialogHeader>

        {!isTajweedFormer && (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">
              {t("memorization.consentTierLabel", "Choose model quality")}
            </span>
            <div
              role="group"
              aria-label={t("memorization.consentTierLabel", "Choose model quality")}
              className="grid grid-cols-2 gap-2"
            >
            {CONSENT_TIER_CHOICES.map((tier) => {
              const selected = activeTier === tier;
              const tierSize = getModelTierApproxSizeMb(tier);
              const title =
                tier === "lite"
                  ? t("memorization.consentTierLiteTitle", "Lite")
                  : t("memorization.consentTierFullTitle", "Full");
              const hint =
                tier === "lite"
                  ? t("memorization.consentTierLiteHint", "Faster & lighter")
                  : t("memorization.consentTierFullHint", "Higher accuracy");

              return (
                <button
                  key={tier}
                  type="button"
                  data-testid={`memorization-consent-tier-${tier}`}
                  aria-pressed={selected}
                  onClick={() => setModelTier(tier)}
                  className={cn(
                    "fq-focus-ring flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-start transition-colors active:scale-[0.98]",
                    selected
                      ? "border-primary/55 bg-primary/10 text-foreground"
                      : "border-border/60 bg-muted/30 text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        "text-xs font-semibold",
                        selected ? "text-primary" : "text-foreground",
                      )}
                    >
                      {title}
                    </span>
                    <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                      {tMem("consentTierSizeMb", {
                        size: toLocaleNumeral(tierSize, locale),
                      })}
                    </span>
                  </div>
                  <span className="text-[11px] leading-snug text-muted-foreground">
                    {hint}
                  </span>
                </button>
              );
            })}
            </div>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.8} aria-hidden="true" />
          <p>
            {isTajweedFormer
              ? t(
                  "memorization.tajweedDisclaimer",
                  "Note: Tajweed feedback uses AI and may make mistakes. It does not replace a qualified teacher.",
                )
              : t(
                  "memorization.aiDisclaimer",
                  "Note: Memorization tracking uses AI and may make mistakes. It checks word recall only — it does not detect tajweed or tashkeel (diacritics) errors and does not replace a qualified teacher.",
                )}
          </p>
        </div>

        <div className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2">
          <a
            href={isTajweedFormer ? QURANLAB_ATTRIBUTION_URL : TILAWA_ATTRIBUTION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="fq-focus-ring inline-flex items-center gap-1.5 rounded text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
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

        <DialogFooter className="mt-1 flex-row items-center justify-end gap-2 border-t border-border/40 pt-3 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="memorization-consent-cancel"
            onClick={() => setConsentOpen(false)}
            className="h-9 rounded-xl px-4 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {t("memorization.cancel", "Cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            data-testid="memorization-consent-confirm"
            onClick={confirmDownloadAndStart}
            className="h-9 gap-1.5 rounded-xl px-4 text-xs font-medium"
          >
            <Download className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("memorization.consentConfirm", "Download")}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
