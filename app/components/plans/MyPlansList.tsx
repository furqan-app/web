"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { ChevronDown, MoreVertical, Pause, Pencil, Play, ShieldAlert, Target, XCircle, CheckCircle2, Bell, Plus, X } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { usePlans } from "@hooks/use-plans";
import { useTodayAssignments } from "@hooks/use-today-assignments";
import { usePlanHistory } from "@hooks/use-plan-history";
import { PLAN_TEMPLATE_UI, PLAN_TRACK_UI } from "@constants/plan-ui";
import type { PlanProgressHistoryEntry, UserPlanListItem } from "@/app/server/actions/plans";
import type { UserPlanStatus } from "@constants/plans";
import { usePlanVerseIndex } from "@hooks/use-plan-verse-index";
import { PlansTodayHero } from "./PlansTodayHero";
import { AddPlanButton } from "./AddPlanButton";
import { PlansProgressTab } from "./PlansProgressTab";
import { DailyWirdReminderSection } from "@/app/components/notifications/DailyWirdReminderSection";
import { PlansBrowseDialog, type PlansBrowseView } from "./PlansBrowseDialog";
import { HeartPulsePlanDialog } from "./HeartPulsePlanDialog";
import { useMemorizationMap } from "@hooks/use-memorization-map";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@/i18n/routing";
import { TimeCombobox, formatTimeOption } from "@/components/ui/time-combobox";
import { fetchChapters } from "@/app/utils/recitation-api";
import { JUZ_START_PAGES } from "@/app/lib/plans/custom-wird-estimate";
import {
  quantityAmount,
  getPlanPaceSummary,
  computeTodayTaskCounts,
} from "@/app/lib/plans/ui-helpers";
import { formatCustomWirdDefinitionSummary } from "@/app/lib/plans/custom-wird-summary";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SurfaceCard } from "@/app/components/ui/SurfaceCard";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import { SegmentedTabs, type SegmentedTabItem } from "@/app/components/ui/SegmentedTabs";
import { useStudentWorkspace } from "@/app/contexts/StudentWorkspaceContext";
import { cn } from "@/lib/utils";

const STATUS_ACTIONS: Record<UserPlanStatus, { status: UserPlanStatus; icon: typeof Pause; labelKey: string; defaultLabel: string }[]> = {
  active: [
    { status: "paused", icon: Pause, labelKey: "plans.actions.pause", defaultLabel: "Pause" },
    { status: "completed", icon: CheckCircle2, labelKey: "plans.actions.markCompleted", defaultLabel: "Mark completed" },
    { status: "abandoned", icon: XCircle, labelKey: "plans.actions.abandon", defaultLabel: "Abandon" },
  ],
  paused: [
    { status: "active", icon: Play, labelKey: "plans.actions.resume", defaultLabel: "Resume" },
    { status: "abandoned", icon: XCircle, labelKey: "plans.actions.abandon", defaultLabel: "Abandon" },
  ],
  completed: [],
  abandoned: [],
};

const EDIT_VIEW_FOR_TEMPLATE: Record<string, PlansBrowseView> = {
  "daily-wird": "custom",
  "listening-wird": "custom",
  "memorizing-wird": "custom",
  "reviewing-wird": "custom",
  husun: "husun-settings",
  custom: "custom",
};

const STATUS_LABEL: Record<UserPlanStatus, { labelKey: string; defaultLabel: string }> = {
  active: { labelKey: "plans.status.active", defaultLabel: "Active" },
  paused: { labelKey: "plans.status.paused", defaultLabel: "Paused" },
  completed: { labelKey: "plans.status.completed", defaultLabel: "Completed" },
  abandoned: { labelKey: "plans.status.abandoned", defaultLabel: "Abandoned" },
};

const PlanRowSkeleton = () => (
  <SurfaceCard padding="sm" className="flex items-center gap-3 animate-pulse">
    <span className="size-9 rounded-xl bg-muted flex-none" />
    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
      <div className="h-3 w-24 rounded bg-muted" />
      <div className="h-4 w-40 rounded bg-muted" />
    </div>
  </SurfaceCard>
);

const groupHistoryByDate = (entries: PlanProgressHistoryEntry[]) => {
  const groups: { date: string; entries: PlanProgressHistoryEntry[] }[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === entry.date) last.entries.push(entry);
    else groups.push({ date: entry.date, entries: [entry] });
  }
  return groups;
};

// Read-only progress log for one plan, fetched on demand — never recomputed
// with current template params (ADR 0030: history reads what was actually
// done). Collapsed by default so it doesn't fetch until asked for. Expanded
// view is a vertical timeline: an inset line with one dot per entry.
const PlanHistorySection = ({
  planId,
  grantId,
}: {
  planId: number;
  grantId?: string;
}) => {
  const t = useTranslations();
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  const { data: history, isLoading } = usePlanHistory(planId, {
    enabled: expanded,
    grantId,
  });
  const grouped = useMemo(() => groupHistoryByDate(history ?? []), [history]);
  const hasVerseUnitEntry = Boolean(history?.some((e) => e.unit === "verse"));
  const verseIndex = usePlanVerseIndex({ enabled: expanded && hasVerseUnitEntry });

  return (
    <div className="border-t border-border pt-2.5" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="fq-focus-ring flex items-center gap-1.5 rounded-md text-xs font-medium text-[hsl(var(--control-inert))] transition-colors hover:text-[hsl(var(--control-live))]"
      >
        <ChevronDown
          className={cn(
            "size-3.5 transition-transform duration-200",
            expanded && "rotate-180"
          )}
          strokeWidth={1.8}
        />
        {t("plans.history.toggle", "History")}
      </button>

      {expanded ? (
        isLoading ? (
          <p className="text-xs text-muted-foreground mt-3">
            {t("plans.history.loading", "Loading…")}
          </p>
        ) : grouped.length === 0 ? (
          <p className="text-xs text-muted-foreground mt-3">
            {t("plans.history.empty", "No history yet.")}
          </p>
        ) : (
          <div className="relative mt-3 ps-[18px]">
            <div className="absolute top-1 bottom-1 start-[5px] w-px bg-border" />
            <div className="flex flex-col gap-3">
              {grouped.map((group) => (
                <div key={group.date} className="relative">
                  <span className="absolute -start-[18px] top-0.5 size-2.5 rounded-full bg-primary" />
                  <div className="text-xs font-medium text-foreground">
                    {new Date(`${group.date}T00:00:00`).toLocaleDateString(
                      locale === "ar" ? "ar-u-nu-arab" : locale,
                      {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-col gap-0.5">
                    {group.entries.map((entry) => {
                      const trackUi = PLAN_TRACK_UI[entry.track_key];
                      const start = Number(entry.range_start);
                      const end = Number(entry.range_end);
                      const isVerseUnit = entry.unit === "verse";
                      const startKey = isVerseUnit ? verseIndex.data?.verseKeyOf(start) : undefined;
                      const endKey = isVerseUnit ? verseIndex.data?.verseKeyOf(end) : undefined;
                      const range =
                        isVerseUnit && startKey && endKey
                          ? startKey === endKey
                            ? startKey
                            : `${startKey}–${endKey}`
                          : start === end
                            ? toLocaleNumeral(start, locale)
                            : `${toLocaleNumeral(start, locale)}–${toLocaleNumeral(end, locale)}`;
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between text-xs text-muted-foreground"
                        >
                          <span>{trackUi ? t(trackUi.labelKey, trackUi.defaultLabel) : entry.track_key}</span>
                          <span>{isVerseUnit ? range : `${t("page", "Page")} ${range}`}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : null}
    </div>
  );
};

export const PlanParametersSummary = ({ plan }: { plan: UserPlanListItem }) => {
  const t = useTranslations();
  const tIntl = useNextIntlTranslations();
  const locale = useLocale();
  const isCustom = plan.template_key === "custom";
  const { data: chapters } = useQuery({
    queryKey: ["quran-chapters"],
    queryFn: fetchChapters,
    staleTime: Infinity,
    enabled: isCustom,
  });

  const parts: string[] = [];

  if (plan.template_key === "husun") {
    const startJuz = plan.target_juz_start ?? 1;
    const endJuz = plan.target_juz_end ?? 30;
    if (startJuz === 1 && endJuz === 30) {
      parts.push(t("plans.summary.allQuran", "Whole Qur'an (30 Juz)"));
    } else {
      const startStr = toLocaleNumeral(startJuz, locale);
      const endStr = toLocaleNumeral(endJuz, locale);
      const rangeTemplate = t("plans.summary.juzRange", "Juz {start} to {end}");
      parts.push(rangeTemplate.replace("{start}", startStr).replace("{end}", endStr));
    }
    const hifzPace = quantityAmount(plan.params.quantities?.hifz, 1);
    const hifzUnit = plan.params.trackUnits?.hifz;
    parts.push(getPlanPaceSummary(hifzPace, hifzUnit, locale, tIntl));
  } else if (plan.template_key === "daily-wird") {
    const pace = quantityAmount(plan.params.quantities?.reading, 5);
    const unit = plan.params.trackUnits?.reading;
    parts.push(getPlanPaceSummary(pace, unit, locale, tIntl));
  } else if (plan.template_key === "listening-wird") {
    const pace = quantityAmount(plan.params.quantities?.listening, 5);
    const unit = plan.params.trackUnits?.listening;
    parts.push(getPlanPaceSummary(pace, unit, locale, tIntl));
  } else if (plan.template_key === "memorizing-wird") {
    const pace = quantityAmount(plan.params.quantities?.memorizing, 1);
    const unit = plan.params.trackUnits?.memorizing;
    parts.push(getPlanPaceSummary(pace, unit, locale, tIntl));
  } else if (plan.template_key === "reviewing-wird") {
    const pace = quantityAmount(plan.params.quantities?.reviewing, 1);
    const unit = plan.params.trackUnits?.reviewing;
    parts.push(getPlanPaceSummary(pace, unit, locale, tIntl));
  } else if (plan.template_key === "heart-pulse") {
    const p = plan.params;
    const dir =
      p.direction === "descending"
        ? t("plans.heartPulse.directionDescendingShort", "من البقرة نزولاً")
        : t("plans.heartPulse.directionAscendingShort", "من الناس صعوداً");
    parts.push(dir);
    if (p.activeTracks?.includes("hifz")) {
      const q = typeof p.quantities?.hifz === "number" ? p.quantities.hifz : 1;
      parts.push(
        `${t("plans.tracks.hifz", "الحفظ الجديد")}: ${toLocaleNumeral(q, locale)} ${t("plans.heartPulse.pagesPerDayShort", "ص/يوم")}`
      );
    }
    if (p.activeTracks?.includes("motafallit")) {
      const q = typeof p.quantities?.motafallit === "number" ? p.quantities.motafallit : 2;
      parts.push(
        `${t("plans.tracks.motafallit", "مراجعة المتفلت")}: ${toLocaleNumeral(q, locale)} ${t("plans.heartPulse.pagesPerDayShort", "ص/يوم")}`
      );
    }
    if (p.activeTracks?.includes("qareeb")) {
      const q = typeof p.quantities?.qareeb === "number" ? p.quantities.qareeb : 5;
      parts.push(
        `${t("plans.tracks.qareeb", "مراجعة القريب")}: ${toLocaleNumeral(q, locale)} ${t("plans.heart.inspector.pageAbbrev", "ص")}`
      );
    }
    if (p.activeTracks?.includes("tahdeer")) {
      const q = typeof p.quantities?.tahdeer === "number" ? p.quantities.tahdeer : 3;
      parts.push(
        `${t("plans.tracks.tahdeer", "التحضير")}: ×${toLocaleNumeral(q, locale)}`
      );
    }
  } else if (plan.template_key === "custom" && plan.definition) {
    const summary = formatCustomWirdDefinitionSummary(
      plan.definition,
      locale,
      chapters
    );
    return (
      <div className="text-xs text-muted-foreground mt-1 leading-normal">
        {summary}
      </div>
    );
  }

  if (parts.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground mt-1">
      {parts.map((part, idx) => (
        <span key={idx} className="inline-flex items-center gap-1.5">
          {idx > 0 && <span aria-hidden="true" className="text-muted-foreground/40">•</span>}
          <span>{part}</span>
        </span>
      ))}
    </div>
  );
};

const PlanCard = ({
  plan,
  grantId,
  readOnly = false,
  canOpenMushaf = true,
  canManageHeartPulse = false,
}: {
  plan: UserPlanListItem;
  grantId?: string;
  readOnly?: boolean;
  canOpenMushaf?: boolean;
  canManageHeartPulse?: boolean;
}) => {
  const t = useTranslations();
  const tIntl = useNextIntlTranslations();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { setStatus } = usePlans({ grantId });
  const [editOpen, setEditOpen] = useState(false);

  const ui = PLAN_TEMPLATE_UI[plan.template_key];
  const Icon = ui?.icon;
  const statusUi = STATUS_LABEL[plan.status];
  const isHeartPulse = plan.template_key === "heart-pulse";
  const allowHeartPulse = !grantId || canManageHeartPulse;
  const actions =
    readOnly || (isHeartPulse && !allowHeartPulse)
      ? []
      : STATUS_ACTIONS[plan.status];
  const editView = EDIT_VIEW_FOR_TEMPLATE[plan.template_key];
  const canEdit =
    !readOnly && (Boolean(editView) || (isHeartPulse && allowHeartPulse));
  const { memorizationMap, isLoading: isLoadingMap } = useMemorizationMap({
    enabled: isHeartPulse && editOpen && allowHeartPulse,
    grantId,
  });

  const { data: todayData } = useTodayAssignments({ grantId });
  const verseIndex = usePlanVerseIndex();
  const { data: chapters } = useQuery({
    queryKey: ["quran-chapters"],
    queryFn: fetchChapters,
    staleTime: Infinity,
  });

  const router = useRouter();

  const targetPage = useMemo(() => {
    // 1. Check if there is an assignment for this plan today
    const todayPlan = todayData?.find((p) => p.planId === plan.id);
    const activeAssignment =
      todayPlan?.assignments.find((a) => !a.completed) ?? todayPlan?.assignments[0];
    if (activeAssignment) {
      if (activeAssignment.unit === "verse") {
        return verseIndex.data?.pageOf(activeAssignment.rangeStart) ?? 1;
      }
      return activeAssignment.rangeStart ?? 1;
    }

    // 2. Fallback to the plan's defined starting point
    if (plan.template_key === "custom" && plan.definition) {
      const d = plan.definition;
      if (d.unit === "page") return d.rangeStart ?? 1;
      if (d.unit === "verse") return verseIndex.data?.pageOf(d.rangeStart) ?? 1;
      if (d.unit === "surah") {
        const ch = chapters?.find((c) => c.id === d.rangeStart);
        if (ch) {
          const firstPage = parseInt(ch.pages.split("-")[0], 10);
          if (Number.isInteger(firstPage)) return firstPage;
        }
        return 1;
      }
      if (d.unit === "juz") {
        return JUZ_START_PAGES[d.rangeStart] ?? 1;
      }
    }

    // 3. Fallback for standard plans
    if (plan.target_juz_start) {
      return JUZ_START_PAGES[plan.target_juz_start] ?? 1;
    }
    if (plan.params.targetStart) {
      return plan.params.targetStart;
    }

    return 1;
  }, [todayData, plan, verseIndex.data, chapters]);

  const pageHref = grantId
    ? `/mushaf/${grantId}/pages/${targetPage}`
    : `/pages/${targetPage}`;

  const handleCardClick = (e: React.MouseEvent) => {
    if (!canOpenMushaf) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        "button, a, input, select, textarea, [role='button'], [role='menuitem'], [data-radix-collection-item]"
      )
    ) {
      return;
    }
    router.push(pageHref);
  };

  const { data: reminderData } = useQuery<{
    dedicated?: { planId: number; time: string }[];
  }>({
    queryKey: ["daily-wird-reminder"],
    queryFn: async () => {
      const res = await fetch("/api/notifications/daily-reminder");
      if (!res.ok) throw new Error("Failed to fetch reminder preference");
      const json = await res.json();
      return json.data;
    },
    enabled: !grantId && plan.status === "active",
  });

  const dedicatedReminder = reminderData?.dedicated?.find((d) => d.planId === plan.id);
  const hasDedicatedReminder = Boolean(dedicatedReminder);
  const dedicatedTime = dedicatedReminder?.time ?? "20:00";
  const formattedTime = hasDedicatedReminder ? formatTimeOption(dedicatedTime, locale) : "";

  // Weekly-recurring custom wirds (ADR 0070): the due weekday is derived from
  // the plan's cadence — read-only here, never picked on this surface.
  const def = plan.template_key === "custom" ? plan.definition : null;
  const weeklyWeekday =
    def && def.cadence.type === "weekly" ? def.cadence.weekday : null;
  const weeklyDayName =
    weeklyWeekday !== null
      ? new Intl.DateTimeFormat(locale, { weekday: "long" }).format(
          new Date(Date.UTC(2026, 0, 4 + weeklyWeekday))
        )
      : null;

  const { mutate: updateDedicatedReminder } = useMutation({
    mutationFn: async (payload: { planId: number; time?: string; enabled: boolean }) => {
      const res = await fetch("/api/notifications/daily-reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "dedicated",
          planId: payload.planId,
          time: payload.time ?? "20:00",
          enabled: payload.enabled,
          timezone:
            typeof Intl !== "undefined"
              ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
              : "UTC",
          locale,
        }),
      });
      if (!res.ok) throw new Error("Failed to update dedicated reminder");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["daily-wird-reminder"] });
    },
  });

  const cardHeaderContent = (
    <>
      {/* Identity icon */}
      <span className="grid place-items-center size-9 rounded-xl bg-accent/60 border border-primary/25 text-accent-foreground flex-none mt-0.5 group-hover:bg-accent group-hover/card:bg-accent transition-colors">
        {Icon ? <Icon className="size-[18px]" strokeWidth={1.7} /> : null}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={cn(
              "text-[13px] font-medium text-foreground transition-colors",
              canOpenMushaf && "group-hover:text-accent-foreground group-hover/card:text-accent-foreground"
            )}
          >
            {plan.name
              ? plan.name
              : ui
                ? t(ui.labelKey, ui.defaultLabel)
                : plan.template_key}
          </span>
          <span
            className={cn(
              "text-[11px] px-2 py-0.5 rounded-md font-medium",
              plan.status === "active"
                ? "bg-accent/60 border border-primary/25 text-accent-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {t(statusUi.labelKey, statusUi.defaultLabel)}
          </span>
        </div>
        <PlanParametersSummary plan={plan} />
      </div>
    </>
  );

  return (
    <SurfaceCard
      onClick={handleCardClick}
      padding="sm"
      className={cn(
        "flex flex-col gap-3.5 transition-all",
        canOpenMushaf && "hover:border-primary/40 cursor-pointer group/card"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        {canOpenMushaf ? (
          <Link
            href={pageHref}
            locale={locale}
            className="flex items-start gap-3 flex-1 min-w-0 group cursor-pointer hover:opacity-85 transition-opacity"
          >
            {cardHeaderContent}
          </Link>
        ) : (
          <div className="flex items-start gap-3 flex-1 min-w-0">
            {cardHeaderContent}
          </div>
        )}

        <div className="flex items-center gap-1.5 flex-none" onClick={(e) => e.stopPropagation()}>
          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="fq-focus-ring min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-accent/50 transition-colors"
            >
              <Pencil className="size-3.5" strokeWidth={1.8} />
              <span>{t("plans.actions.edit", "Edit")}</span>
            </button>
          ) : null}

          {actions.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t("plans.actions.label", "Plan actions")}
                className="fq-chrome-btn fq-focus-ring min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
              >
                <MoreVertical className="size-4" strokeWidth={1.8} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {actions.map((action) => (
                  <DropdownMenuItem
                    key={action.status}
                    onSelect={() => setStatus.mutate({ planId: plan.id, status: action.status })}
                    className="gap-2"
                  >
                    <action.icon className="size-4" strokeWidth={1.8} />
                    {t(action.labelKey, action.defaultLabel)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>

      {editView && editOpen ? (
        <PlansBrowseDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          initialView={editView}
          initialPlan={plan}
          grantId={grantId}
          canManageHeartPulse={canManageHeartPulse}
        />
      ) : null}

      {isHeartPulse && editOpen && allowHeartPulse ? (
        <HeartPulsePlanDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          memorizationMap={memorizationMap}
          isLoadingMap={isLoadingMap}
          existingPlan={plan}
          grantId={grantId}
        />
      ) : null}

      {!grantId && plan.status === "active" && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex items-center justify-between border-t border-dashed border-border/70 pt-2.5 mt-1 text-xs"
        >
          <div className="flex items-center gap-2 text-muted-foreground min-w-0 flex-1">
            <Bell className="size-3.5 shrink-0 text-muted-foreground" />
            {weeklyDayName ? (
              <span className="inline-flex items-center rounded-md bg-accent/60 border border-primary/25 px-2 py-1 text-[11px] font-medium text-accent-foreground whitespace-nowrap flex-none">
                {weeklyDayName}
              </span>
            ) : null}
            {hasDedicatedReminder ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-medium text-foreground">
                  {tIntl("plans.dedicatedReminder.badge", {
                    time: formattedTime,
                  })}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  ({t("plans.dedicatedReminder.generalNotice", "Excluded from general reminders")})
                </span>
              </div>
            ) : (
              <span className="truncate">
                {t("plans.dedicatedReminder.includedInGeneral", "Included in general reminders")}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 flex-none ms-2">
            {hasDedicatedReminder ? (
              <>
                <TimeCombobox
                  value={dedicatedTime}
                  onChange={(newTime) =>
                    updateDedicatedReminder({ planId: plan.id, time: newTime, enabled: true })
                  }
                  className="w-32"
                  triggerTestId={`dedicated-reminder-time-trigger-${plan.id}`}
                />
                <button
                  type="button"
                  onClick={() => updateDedicatedReminder({ planId: plan.id, enabled: false })}
                  data-testid={`plan-card-dedicated-remove-${plan.id}`}
                  className="fq-focus-ring min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive flex items-center justify-center rounded-lg transition-colors"
                  aria-label={t("plans.dedicatedReminder.remove", "Remove dedicated reminder")}
                >
                  <X className="size-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() =>
                  updateDedicatedReminder({ planId: plan.id, time: "20:00", enabled: true })
                }
                data-testid={`plan-card-dedicated-set-${plan.id}`}
                className="fq-focus-ring min-h-[44px] inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-accent/50 transition-colors"
              >
                <Plus className="size-3" />
                <span>{t("plans.dedicatedReminder.set", "Set dedicated time")}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <PlanHistorySection planId={plan.id} grantId={grantId} />
    </SurfaceCard>
  );
};

export interface MyPlansListProps {
  grantId?: string;
  readOnly?: boolean;
  canOpenMushaf?: boolean;
  canManageHeartPulse?: boolean;
  canEditHeart?: boolean;
}

// Hub body: Segmented dual-view tabs ([ Today's tasks | My plans ])
// separating daily actionable check-offs from plan configuration & management.
export const MyPlansList = ({
  grantId,
  readOnly = false,
  canOpenMushaf = true,
  canManageHeartPulse = false,
  canEditHeart = false,
}: MyPlansListProps = {}) => {
  const t = useTranslations();
  const locale = useLocale();
  const workspace = useStudentWorkspace();
  const hasPlansView = !grantId || !workspace || workspace.permissions.plansView;
  const effectiveReadOnly =
    grantId && workspace ? !workspace.permissions.plansEdit : readOnly;
  const effectiveCanOpenMushaf =
    grantId && workspace ? workspace.permissions.mushafMarksView : canOpenMushaf;
  const effectiveCanManageHeartPulse =
    grantId && workspace
      ? workspace.permissions.plansEdit && workspace.permissions.heartEdit
      : canManageHeartPulse;
  const effectiveCanEditHeart =
    grantId && workspace ? workspace.permissions.heartEdit : canEditHeart;

  const { data: plans, isLoading } = usePlans({ grantId, enabled: hasPlansView });
  const { data: todayData } = useTodayAssignments({ grantId, enabled: hasPlansView });
  const items = plans ?? [];
  const active = items.filter((p) => p.status === "active");
  const paused = items.filter((p) => p.status === "paused");
  const completed = items.filter((p) => p.status === "completed");
  const other = items.filter(
    (p) =>
      p.status !== "active" &&
      p.status !== "paused" &&
      p.status !== "completed" &&
      p.status !== "abandoned"
  );
  const [activeTab, setActiveTab] = useState<"today" | "progress" | "reminders">("today");
  const [isCompletedOpen, setIsCompletedOpen] = useState(false);

  if (grantId && workspace && !workspace.permissions.plansView) {
    return (
      <EmptyStateCard
        variant="card"
        icon={<ShieldAlert className="size-5" strokeWidth={1.6} />}
        title={t("mushaf.workspace.marks.permissionDeniedTitle", "Access unavailable")}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3.5">
        <PlanRowSkeleton />
        <PlanRowSkeleton />
      </div>
    );
  }

  const renderPlanCard = (plan: UserPlanListItem) => (
    <PlanCard
      key={plan.id}
      plan={plan}
      grantId={grantId}
      readOnly={effectiveReadOnly}
      canOpenMushaf={effectiveCanOpenMushaf}
      canManageHeartPulse={effectiveCanManageHeartPulse}
    />
  );

  const renderPlansBody = () =>
    items.length === 0 ? (
      <EmptyStateCard
        variant="group"
        icon={<Target className="size-5" strokeWidth={1.6} />}
        title={
          grantId
            ? effectiveReadOnly
              ? t("plans.student.emptyReadOnly", "No plans yet.")
              : t("plans.student.emptyEditable", "No plans yet — add a plan below.")
            : t("plans.empty", "No plans yet — enroll in one below.")
        }
        hint={
          effectiveReadOnly
            ? undefined
            : grantId
              ? t(
                  "plans.student.emptyHint",
                  "A plan gives the student a daily portion to read, listen to, or memorise.",
                )
              : t(
                  "plans.emptyHint",
                  "A plan gives you a daily portion to read, listen to, or memorise.",
                )
        }
        action={
          effectiveReadOnly ? undefined : (
            <AddPlanButton
              grantId={grantId}
              canManageHeartPulse={effectiveCanManageHeartPulse}
            />
          )
        }
      />
    ) : (
      <>
        {active.length > 0 ? (
          <PlansTodayHero
            onSelectReminders={grantId ? undefined : () => setActiveTab("reminders")}
            grantId={grantId}
            readOnly={effectiveReadOnly}
            canOpenMushaf={effectiveCanOpenMushaf}
            canEditHeart={effectiveCanEditHeart}
            hasStreakAccess={true}
          />
        ) : (
          <SurfaceCard variant="hero" padding="lg" className="flex flex-col items-center gap-2.5 text-center">
            <p className="text-sm font-semibold text-foreground">
              {t("plans.noTasksToday", "No tasks due today.")}
            </p>
            <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
              {grantId
                ? t(
                    "plans.student.noTasksHint",
                    "The student's plans may be paused or completed."
                  )
                : t(
                    "plans.noTasksHint",
                    "Your plans may be paused or completed. You can view or resume them in the list below."
                  )}
            </p>
          </SurfaceCard>
        )}

        <div className="flex flex-col gap-3.5 pt-2">
          <div className="fq-overline">
            {grantId
              ? t("plans.student.plansHeading", "Student plans")
              : t("plans.myPlans", "My plans")}
          </div>
          {active.map(renderPlanCard)}
          {paused.map(renderPlanCard)}
          {other.map(renderPlanCard)}

          {completed.length > 0 && (
            <div className="mt-1 flex flex-col gap-2">
              <button
                type="button"
                id="completed-plans-trigger"
                data-testid="completed-plans-toggle"
                aria-expanded={isCompletedOpen}
                aria-controls="completed-plans-list"
                onClick={() => setIsCompletedOpen((prev) => !prev)}
                className="fq-focus-ring flex items-center justify-between w-full px-3.5 py-2.5 rounded-xl border border-border/70 bg-card hover:bg-accent/40 text-xs font-medium text-muted-foreground hover:text-foreground transition-all duration-150"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-accent-foreground" />
                  <span>{t("plans.completedPlans", "Completed awrad")}</span>
                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 min-w-5 h-[18px] text-[11px] rounded-full bg-muted font-medium text-muted-foreground border border-border/50">
                    {toLocaleNumeral(completed.length, locale)}
                  </span>
                </div>
                <ChevronDown
                  className={cn(
                    "size-3.5 transition-transform duration-200",
                    isCompletedOpen && "rotate-180"
                  )}
                />
              </button>

              {isCompletedOpen && (
                <div
                  id="completed-plans-list"
                  role="region"
                  aria-labelledby="completed-plans-trigger"
                  className="flex flex-col gap-3.5 pt-1"
                >
                  {completed.map(renderPlanCard)}
                </div>
              )}
            </div>
          )}
        </div>

        {!effectiveReadOnly ? (
          <AddPlanButton
            grantId={grantId}
            canManageHeartPulse={effectiveCanManageHeartPulse}
          />
        ) : null}
      </>
    );

  // In the shared student workspace, Progress has its own route and Reminders
  // belong to the student — render the unified Today + Plans view directly.
  if (grantId) {
    return <div className="flex flex-col gap-4">{renderPlansBody()}</div>;
  }

  const { totalTasks, pendingTasks } = computeTodayTaskCounts(todayData);

  const tabItems: SegmentedTabItem<"today" | "progress" | "reminders">[] = [
    {
      value: "today",
      label: t("plans.tabs.today", "My Awrad"),
      id: "tab-today",
      panelId: "tabpanel-today",
      testId: "tab-today",
      srOnlyTestId: "tab-plans",
      badge:
        totalTasks > 0 ? (
          <span
            className={cn(
              "inline-flex items-center justify-center px-1.5 py-0.5 min-w-5 h-[18px] text-[11px] rounded-full font-medium transition-colors",
              pendingTasks === 0
                ? "bg-accent/60 border border-primary/25 text-accent-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {pendingTasks === 0
              ? "✓"
              : `${toLocaleNumeral(pendingTasks, locale)}/${toLocaleNumeral(totalTasks, locale)}`}
          </span>
        ) : active.length > 0 ? (
          <span className="inline-flex items-center justify-center px-1.5 py-0.5 min-w-5 h-[18px] text-[11px] rounded-full bg-muted text-muted-foreground font-medium">
            {toLocaleNumeral(active.length, locale)}
          </span>
        ) : null,
    },
    {
      value: "progress",
      label: t("plans.tabs.progress", "Progress"),
      id: "tab-progress",
      panelId: "tabpanel-progress",
      testId: "tab-progress",
    },
    {
      value: "reminders",
      label: t("plans.tabs.reminders", "Reminders"),
      id: "tab-reminders",
      panelId: "tabpanel-reminders",
      testId: "tab-reminders",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SegmentedTabs
        value={activeTab}
        onChange={setActiveTab}
        items={tabItems}
        ariaLabel={t("plans.pageTitle", "Daily Awrad & Learning Plans")}
      />

      {/* Tab 1: My Awrad (Merged Tasks & Plans) */}
      {activeTab === "today" ? (
        <div id="tabpanel-today" data-testid="tabpanel-today" role="tabpanel" aria-labelledby="tab-today" className="flex flex-col gap-4">
          {renderPlansBody()}
        </div>
      ) : null}

      {/* Tab 2: Progress Dashboard */}
      {activeTab === "progress" ? (
        <div id="tabpanel-progress" data-testid="tabpanel-progress" role="tabpanel" aria-labelledby="tab-progress" className="flex flex-col gap-4">
          <PlansProgressTab
            hasPlans={items.length > 0}
            onSelectTab={(tab) => setActiveTab(tab === "plans" ? "today" : tab)}
          />
        </div>
      ) : null}

      {/* Tab 3: Reminder Management */}
      {activeTab === "reminders" ? (
        <div
          id="tabpanel-reminders"
          data-testid="tabpanel-reminders"
          role="tabpanel"
          aria-labelledby="tab-reminders"
          className="flex flex-col gap-4"
        >
          <SurfaceCard padding="none" className="overflow-hidden">
            <DailyWirdReminderSection />
          </SurfaceCard>
        </div>
      ) : null}
    </div>
  );
};
