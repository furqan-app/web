"use client";

import { useState } from "react";
import { KeyRound, Copy, Check, Loader2, Plus } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import {
  ShareCodeResult,
  requestShareCode,
} from "@/app/server/actions/mushaf/accessGrants";
import {
  ALL_GRANT_PERMISSIONS,
  DEFAULT_NEW_CODE_PERMISSIONS,
  GrantPermissions,
  hasAnyPermission,
} from "@/app/lib/mushaf/permissions";
import { SectionCard } from "./SectionCard";
import { PermissionsMatrix } from "./PermissionsMatrix";
import { PermissionChips } from "./PermissionChips";
import { SegmentedTabs } from "@/app/components/ui/SegmentedTabs";

type PresetKey = "marksOnly" | "fullAccess" | "custom";

export const GenerateCodeCard = () => {
  const t = useTranslations();
  const [preset, setPreset] = useState<PresetKey>("marksOnly");
  const [customPermissions, setCustomPermissions] = useState<GrantPermissions>({
    ...DEFAULT_NEW_CODE_PERMISSIONS,
  });
  const [generated, setGenerated] = useState<ShareCodeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);

  const selectedPermissions: GrantPermissions =
    preset === "marksOnly"
      ? DEFAULT_NEW_CODE_PERMISSIONS
      : preset === "fullAccess"
      ? ALL_GRANT_PERMISSIONS
      : customPermissions;

  const canGenerate = hasAnyPermission(selectedPermissions);

  const handlePresetChange = (nextPreset: PresetKey) => {
    setPreset(nextPreset);
    if (nextPreset === "custom") {
      setCustomPermissions((prev) =>
        hasAnyPermission(prev) ? prev : { ...DEFAULT_NEW_CODE_PERMISSIONS }
      );
    }
  };

  const generate = async () => {
    if (!canGenerate) return;
    setLoading(true);
    setError(false);
    setCopied(false);
    const result = await requestShareCode(selectedPermissions);
    setLoading(false);
    if (result) {
      setGenerated(result);
    } else {
      setError(true);
    }
  };

  const copy = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable (insecure context); code is still visible.
    }
  };

  return (
    <SectionCard
      hero
      icon={KeyRound}
      title={t("mushaf.generate.title", "Share my mushaf")}
      description={t(
        "mushaf.generate.description",
        "Choose what to share and generate a one-time code. You can adjust or remove access anytime.",
      )}
    >
      <div className="flex flex-col gap-3">
        <SegmentedTabs<PresetKey>
          value={preset}
          onChange={handlePresetChange}
          ariaLabel={t("mushaf.generate.presetLabel", "Access preset")}
          items={[
            {
              value: "marksOnly",
              label: t("mushaf.generate.preset.marksOnly", "Marks only"),
            },
            {
              value: "fullAccess",
              label: t("mushaf.generate.preset.fullAccess", "Full access"),
            },
            {
              value: "custom",
              label: t("mushaf.generate.preset.custom", "Custom"),
            },
          ]}
        />

        {preset === "custom" ? (
          <PermissionsMatrix
            value={customPermissions}
            onChange={setCustomPermissions}
            disabled={loading}
          />
        ) : null}

        {!canGenerate ? (
          <p className="text-xs text-muted-foreground">
            {t(
              "mushaf.generate.selectOneHint",
              "Select at least one permission to generate a code.",
            )}
          </p>
        ) : null}

        {generated ? (
          <div className="flex flex-col gap-2">
            {/* A generated code is a VALUE the user reads and copies — evidence,
                not a live control. It carried --primary on its border and fill,
                which claimed something was happening. The copy action beside it
                keeps the accent, because that one does something. */}
            <div className="flex items-center gap-2 rounded-xl border border-border bg-[hsl(var(--well)/var(--well-alpha))] px-4 py-3">
              <span
                className="flex-1 font-mono text-base font-semibold tracking-[0.2em] text-foreground select-all"
                dir="ltr"
              >
                {generated.code}
              </span>
              <button
                type="button"
                onClick={copy}
                aria-label={t("mushaf.generate.copy", "Copy code")}
                className="flex-none flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-accent-foreground hover:bg-accent/60 active:scale-95 transition-[background-color,transform] duration-150"
              >
                {copied ? (
                  <Check className="size-4" strokeWidth={2} />
                ) : (
                  <Copy className="size-4" strokeWidth={1.8} />
                )}
                {copied
                  ? t("mushaf.generate.copied", "Copied")
                  : t("mushaf.generate.copy", "Copy")}
              </button>
            </div>
            <PermissionChips permissions={generated.permissions} />
            <button
              type="button"
              onClick={generate}
              disabled={loading || !canGenerate}
              className="fq-focus-ring self-start flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[hsl(var(--control-inert))] transition-[background-color,color,transform] duration-150 hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:text-[hsl(var(--control-live))] active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
            >
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Plus className="size-3.5" strokeWidth={2} />
              )}
              {t("mushaf.generate.another", "Generate another code")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={generate}
            disabled={loading || !canGenerate}
            className="w-full sm:w-auto self-start flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium bg-primary text-primary-foreground active:scale-[0.98] transition-transform duration-150 disabled:opacity-60 disabled:pointer-events-none"
          >
            {loading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <KeyRound className="size-4" strokeWidth={1.8} />
            )}
            {t("mushaf.generate.button", "Generate code")}
          </button>
        )}
      </div>
      {error ? (
        <p className="mt-2 text-xs text-destructive">
          {t("mushaf.generate.error", "Couldn't generate a code. Try again.")}
        </p>
      ) : null}
    </SectionCard>
  );
};
