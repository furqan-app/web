"use client";

import { useState, useEffect } from "react";
import { useLocale } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { READY_MADE_PRESETS, type PlanPreset } from "@/app/constants/plan-presets";
import { bindDedicatedReminderSafe } from "@/app/lib/plans/custom-wird-form-helpers";
import useTranslations from "@hooks/use-translations";
import { PLAN_TEMPLATE_UI } from "@constants/plan-ui";
import { usePlans } from "@hooks/use-plans";
import { useMemorizationMap } from "@/app/hooks/use-memorization-map";
import type { UserPlanListItem } from "@/app/server/actions/plans";
import { PlanEnrollForm } from "./PlanEnrollForm";
import { CustomWirdForm } from "./CustomWirdForm";
import { HeartPulsePlanDialog } from "./HeartPulsePlanDialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type PlansBrowseView =
  | "list"
  | "daily-wird"
  | "listening-wird"
  | "memorizing-wird"
  | "reviewing-wird"
  | "husun-overview"
  | "husun-settings"
  | "custom";
type View = PlansBrowseView;

// Matches a ready-made preset against the user's currently active custom plans
// so presets the user is already enrolled in display a calm "Active" indicator
// instead of another competing "Enroll" CTA.
const isPresetCurrentlyActive = (
  preset: PlanPreset,
  plans: UserPlanListItem[] | undefined
): boolean => {
  if (!plans) return false;
  const activeCustom = plans.filter(
    (p) => p.status === "active" && p.template_key === "custom" && p.definition
  );
  return activeCustom.some((p) => {
    const def = p.definition;
    if (!def || def.activity !== preset.payload.activity || def.unit !== "page") return false;
    if (preset.id === "mulk-daily") {
      return def.cadence.type === "daily" && def.rangeStart === 562 && def.rangeEnd === 564;
    }
    if (preset.id === "kahf-weekly") {
      return (
        def.cadence.type === "weekly" &&
        def.cadence.weekday === 5 &&
        def.rangeStart === 293 &&
        def.rangeEnd === 304
      );
    }
    if (preset.id === "monthly-khatma") {
      return (
        def.cadence.type === "pace" &&
        def.cadence.unitsPerDay === 20 &&
        def.cadence.repeat === true &&
        def.rangeStart === 1 &&
        def.rangeEnd === 604
      );
    }
    if (preset.id === "tayseer-khatma") {
      return (
        def.cadence.type === "pace" &&
        def.cadence.unitsPerDay === 0.5 &&
        def.cadence.repeat === true &&
        def.rangeStart === 1 &&
        def.rangeEnd === 604
      );
    }
    return false;
  });
};

// Single compact header row aligning optional Back (start), centered title, and
// DialogContent's close button (end) on one baseline.
const ViewHeader = ({
  title,
  srDescription,
  onBack,
  backLabel,
}: {
  title: string;
  srDescription: string;
  onBack?: () => void;
  backLabel?: string;
}) => (
  <DialogHeader className="relative flex min-h-8 flex-row items-center justify-center space-y-0 px-12">
    {onBack ? (
      <button
        type="button"
        onClick={onBack}
        className="fq-focus-ring absolute start-0 inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4 rtl:rotate-180" strokeWidth={1.9} />
        <span>{backLabel ?? ""}</span>
      </button>
    ) : null}
    <DialogTitle className="truncate text-[15px] font-semibold">{title}</DialogTitle>
    <DialogDescription className="sr-only">{srDescription}</DialogDescription>
  </DialogHeader>
);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialView?: View;
  initialPlan?: UserPlanListItem;
  grantId?: string;
  canManageHeartPulse?: boolean;
};

export const PlansBrowseDialog = ({
  open,
  onOpenChange,
  initialView = "list",
  initialPlan,
  grantId,
  canManageHeartPulse = false,
}: Props) => {
  const t = useTranslations();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const allowHeartPulse = !grantId || canManageHeartPulse;
  const { data: plans, enrollCustom } = usePlans({ grantId });
  const [heartPulseDialogOpen, setHeartPulseDialogOpen] = useState(false);
  const { memorizationMap, isLoading: isLoadingMap } = useMemorizationMap({
    enabled: heartPulseDialogOpen && allowHeartPulse,
    grantId,
  });
  const [view, setView] = useState<View>(initialView);
  const [enrollingPresetId, setEnrollingPresetId] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<PlanPreset | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      if (
        initialView === "daily-wird" ||
        initialView === "listening-wird" ||
        initialView === "memorizing-wird" ||
        initialView === "reviewing-wird"
      ) {
        setView("custom");
      } else {
        setView(initialView);
      }
    }
  }, [open, initialView]);

  const activePlanFor = (templateKey: string): UserPlanListItem | undefined =>
    plans?.find((p) => p.template_key === templateKey && p.status === "active");

  const close = () => {
    onOpenChange(false);
    setView(initialView);
    setSelectedPreset(null);
    setEnrollingPresetId(null);
    setError(null);
  };

  const backLabel = t("plans.browse.back", "Back");

  const renderList = () => (
    <>
      <ViewHeader
        title={t("plans.browse.title", "New wird or plan")}
        srDescription={
          grantId
            ? t("plans.student.browse.description", "Add a new plan for the student, or edit an active one.")
            : t("plans.browse.description", "Enroll in a template, or edit an active one.")
        }
      />
      {error ? (
        <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-2.5 text-center text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {/* Group 1: Core Plan Builders (single hairline Group card, neutral icon chips) */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border">
        {/* 1. New custom wird */}
        <button
          type="button"
          onClick={() => {
            setSelectedPreset(null);
            setView("custom");
          }}
          className="fq-focus-ring-inset flex min-h-[56px] w-full items-center gap-3 px-3.5 py-3 text-start"
        >
          <span className="grid size-8 flex-none place-items-center rounded-full bg-foreground/[0.06] text-muted-foreground dark:bg-foreground/10">
            <BookOpen className="size-4" strokeWidth={1.8} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-foreground">
              {t("plans.browse.customWirdType.title", "New wird")}
            </div>
            <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
              {t(
                "plans.browse.customWirdType.description",
                "Choose a full khatma, surah, or custom range at your own pace"
              )}
            </div>
          </div>
          <ChevronRight
            className="size-4 flex-none text-muted-foreground rtl:rotate-180"
            strokeWidth={1.8}
          />
        </button>

        {/* 2. Al-Husun Al-Khamsa */}
        {(() => {
          const husunUi = PLAN_TEMPLATE_UI.husun;
          const HusunIcon = husunUi.icon;
          const activeHusun = activePlanFor("husun");
          return (
            <button
              type="button"
              onClick={() => setView("husun-overview")}
              className="fq-focus-ring-inset flex min-h-[56px] w-full items-center gap-3 px-3.5 py-3 text-start"
            >
              <span className="grid size-8 flex-none place-items-center rounded-full bg-foreground/[0.06] text-muted-foreground dark:bg-foreground/10">
                <HusunIcon className="size-4" strokeWidth={1.8} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-foreground">
                  {t(husunUi.labelKey, husunUi.defaultLabel)}
                </div>
                <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
                  {t(husunUi.descriptionKey, husunUi.defaultDescription)}
                </div>
              </div>
              {activeHusun ? (
                <span className="inline-flex flex-none items-center gap-1 text-xs font-medium text-accent-foreground">
                  <Check className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                  {t("plans.status.active", "Active")}
                </span>
              ) : (
                <ChevronRight
                  className="size-4 flex-none text-muted-foreground rtl:rotate-180"
                  strokeWidth={1.8}
                />
              )}
            </button>
          );
        })()}

        {/* 3. Heart Pulse Wird */}
        {allowHeartPulse
          ? (() => {
              const heartPulseUi = PLAN_TEMPLATE_UI["heart-pulse"];
              const HeartPulseIcon = heartPulseUi.icon;
              const activeHeartPulse = activePlanFor("heart-pulse");
              return (
                <button
                  type="button"
                  onClick={() => {
                    setHeartPulseDialogOpen(true);
                    onOpenChange(false);
                  }}
                  className="fq-focus-ring-inset flex min-h-[56px] w-full items-center gap-3 px-3.5 py-3 text-start"
                >
                  <span className="grid size-8 flex-none place-items-center rounded-full bg-foreground/[0.06] text-muted-foreground dark:bg-foreground/10">
                    <HeartPulseIcon className="size-4" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-foreground">
                      {t(heartPulseUi.labelKey, heartPulseUi.defaultLabel)}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
                      {grantId
                        ? t(
                            "plans.student.templates.heartPulse.description",
                            "A smart multi-track wird based on the student's memorization state."
                          )
                        : t(heartPulseUi.descriptionKey, heartPulseUi.defaultDescription)}
                    </div>
                  </div>
                  {activeHeartPulse ? (
                    <span className="inline-flex flex-none items-center gap-1 text-xs font-medium text-accent-foreground">
                      <Check className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                      {t("plans.status.active", "Active")}
                    </span>
                  ) : (
                    <ChevronRight
                      className="size-4 flex-none text-muted-foreground rtl:rotate-180"
                      strokeWidth={1.8}
                    />
                  )}
                </button>
              );
            })()
          : null}
      </div>

      {/* Group 2: Ready-made Presets (single unified hairline Group card) */}
      <div className="flex flex-col gap-2">
        <div className="px-1 text-xs font-medium text-muted-foreground">
          {grantId
            ? t("plans.student.presets.sectionTitle", "Quick-add preset plans")
            : t("plans.presets.sectionTitle", "أوراد جاهزة للاشتراك السريع")}
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border">
          {READY_MADE_PRESETS.map((preset) => {
            const isEnrolling = enrollingPresetId === preset.id;
            const isAnyEnrolling = enrollingPresetId !== null;
            const isActive = isPresetCurrentlyActive(preset, plans);
            const PresetIcon = preset.icon;
            const title = t(preset.titleKey, preset.defaultTitle);
            const description = t(preset.descriptionKey, preset.defaultDescription);
            return (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-start"
              >
                <button
                  type="button"
                  disabled={isAnyEnrolling}
                  onClick={() => {
                    setSelectedPreset(preset);
                    setView("custom");
                  }}
                  className="fq-focus-ring flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-start disabled:opacity-60"
                >
                  <span className="grid size-8 flex-none place-items-center rounded-full bg-foreground/[0.06] text-muted-foreground dark:bg-foreground/10">
                    <PresetIcon className="size-4" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-foreground">
                      {title}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">
                      {description}
                    </div>
                  </div>
                </button>

                {isActive ? (
                  <span className="inline-flex flex-none items-center gap-1 px-2 text-xs font-medium text-accent-foreground">
                    <Check className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                    {t("plans.status.active", "Active")}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isAnyEnrolling}
                    onClick={() => {
                      setError(null);
                      setEnrollingPresetId(preset.id);
                      enrollCustom.mutate(
                        {
                          ...preset.payload,
                          name: title,
                        },
                        {
                          onSuccess: async (data) => {
                            if (!data.plan) {
                              setEnrollingPresetId(null);
                              setError(
                                data.errorMessage ??
                                  t("plans.enrollError", "Something went wrong. Try again.")
                              );
                              return;
                            }
                            if (!grantId && preset.defaultReminderTime && data.plan.id) {
                              await bindDedicatedReminderSafe({
                                planId: data.plan.id,
                                time: preset.defaultReminderTime,
                                locale,
                              });
                              queryClient.invalidateQueries({ queryKey: ["daily-wird-reminder"] });
                            }
                            setEnrollingPresetId(null);
                            close();
                          },
                          onError: (err) => {
                            setEnrollingPresetId(null);
                            setError(
                              err instanceof Error && err.message
                                ? err.message
                                : t("plans.enrollError", "Something went wrong. Try again.")
                            );
                          },
                        }
                      );
                    }}
                    className="fq-focus-ring flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.06] px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-60 dark:bg-foreground/10"
                  >
                    {isEnrolling ? (
                      <>
                        <Loader2 className="size-3 animate-spin" />
                        <span>
                          {grantId
                            ? t("plans.student.presets.enrolling", "Adding…")
                            : t("plans.presets.enrolling", "جارٍ الاشتراك…")}
                        </span>
                      </>
                    ) : (
                      <span>
                        {grantId
                          ? t("plans.student.presets.enroll", "Add")
                          : t("plans.presets.enroll", "اشتراك")}
                      </span>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );

  const renderHusunOverview = () => (
    <>
      <ViewHeader
        title={t(PLAN_TEMPLATE_UI.husun.labelKey, PLAN_TEMPLATE_UI.husun.defaultLabel)}
        srDescription={t(PLAN_TEMPLATE_UI.husun.descriptionKey, PLAN_TEMPLATE_UI.husun.defaultDescription)}
        onBack={() => setView("list")}
        backLabel={backLabel}
      />
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-foreground/[0.06] text-accent-foreground dark:bg-foreground/10">
          {(() => {
            const Icon = PLAN_TEMPLATE_UI.husun.icon;
            return <Icon className="size-5" strokeWidth={1.8} />;
          })()}
        </span>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {grantId
            ? t(
                "plans.student.browse.husunOverview",
                "Five interlinked tracks: the student memorizes a new page daily, prepares it, and reviews it both soon and later — automatically, based on what has been memorized. You only choose the memorization rate and range."
              )
            : t(
                "plans.browse.husunOverview",
                "Five interlinked tracks: you memorize a new page daily, prepare it, and review it both soon and later — automatically, based on what you've memorized. You only choose the memorization rate and range."
              )}
        </p>
        <button
          type="button"
          onClick={() => setView("husun-settings")}
          className="mt-1.5 min-h-[44px] w-full rounded-xl bg-primary px-4 py-2.5 text-[13px] font-medium text-primary-foreground transition-transform duration-150 active:scale-[0.98]"
        >
          {t("plans.browse.next", "Next")}
        </button>
      </div>
    </>
  );

  const renderHusunSettings = () => (
    <>
      <ViewHeader
        title={t(PLAN_TEMPLATE_UI.husun.labelKey, PLAN_TEMPLATE_UI.husun.defaultLabel)}
        srDescription={t(PLAN_TEMPLATE_UI.husun.descriptionKey, PLAN_TEMPLATE_UI.husun.defaultDescription)}
        onBack={() => setView("husun-overview")}
        backLabel={t("plans.browse.previous", "Previous")}
      />
      <PlanEnrollForm
        templateKey="husun"
        existingPlan={activePlanFor("husun")}
        onDone={close}
        grantId={grantId}
      />
    </>
  );

  const renderCustomWird = () => {
    const editingPlan = initialPlan;
    return (
      <>
        <ViewHeader
          title={
            editingPlan
              ? t("plans.custom.editTitle", "Edit custom wird")
              : t("plans.custom.newTitle", "New custom wird")
          }
          srDescription={
            grantId
              ? t("plans.student.custom.description", "Choose the scope and pace")
              : t("plans.custom.description", "Set a custom range and cadence")
          }
          onBack={() => {
            setSelectedPreset(null);
            setView("list");
          }}
          backLabel={backLabel}
        />
        <CustomWirdForm
          key={initialPlan?.id ?? selectedPreset?.id ?? "new"}
          existingPlan={editingPlan}
          preset={selectedPreset}
          onDone={close}
          grantId={grantId}
        />
      </>
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
        <DialogContent
          closeLabel={t("common.close", "Close")}
          className={cn(
            "max-h-[85%] grid-cols-[minmax(0,1fr)] overflow-y-auto fq-scroll-nice sm:w-[calc(100vw-2rem)]",
            view === "custom"
              ? "sm:max-w-lg px-5 pt-0 sm:p-5"
              : view === "list"
                ? "sm:max-w-md px-5 pt-0 sm:p-5"
                : "sm:max-w-[360px] px-5 pt-0 sm:p-5"
          )}
        >
          {view === "list" && renderList()}
          {view === "husun-overview" && renderHusunOverview()}
          {view === "husun-settings" && renderHusunSettings()}
          {view === "custom" && renderCustomWird()}
        </DialogContent>
      </Dialog>

      {heartPulseDialogOpen && allowHeartPulse ? (
        <HeartPulsePlanDialog
          open={heartPulseDialogOpen}
          onOpenChange={setHeartPulseDialogOpen}
          memorizationMap={memorizationMap}
          isLoadingMap={isLoadingMap}
          existingPlan={plans?.find(
            (p) => p.template_key === "heart-pulse" && (p.status === "active" || p.status === "paused")
          )}
          grantId={grantId}
        />
      ) : null}
    </>
  );
};
