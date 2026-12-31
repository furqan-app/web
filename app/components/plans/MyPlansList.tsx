"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { ChevronDown, History, MoreVertical, Pause, Pencil, Play, ShieldAlert, Target, XCircle, CheckCircle2, Bell, X } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { usePlans } from "@hooks/use-plans";
import { useTodayAssignments } from "@hooks/use-today-assignments";
import { usePlanHistory } from "@hooks/use-plan-history";
import { PLAN_ACTIVITY_UI, PLAN_TEMPLATE_UI, PLAN_TRACK_UI } from "@constants/plan-ui";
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
import { Link } from "@/i18n/routing";
import { TimeCombobox } from "@/components/ui/time-combobox";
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
  DropdownMenuSeparator,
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
  <div className="flex items-center gap-3 px-3.5 py-3 animate-pulse">
    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
      <div className="h-7 w-28 rounded-full bg-foreground/[0.06] dark:bg-foreground/10" />
      <div className="h-3 w-40 rounded bg-foreground/[0.06] dark:bg-foreground/10" />
    </div>
  </div>
);

// Group-card shell (Approved patterns: Group card) — 14px title, 11px count
// pill, hairline-separated rows.
const PlansGroup = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
}) => {
  const locale = useLocale();
  return (
    <section className="fq-card overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-border px-3.5 py-3 text-sm font-semibold text-foreground">
        {title}
        {count !== undefined ? (
          <span className="flex-none rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground dark:bg-foreground/10">
            {toLocaleNumeral(count, locale)}
          </span>
        ) : null}
      </h2>
      <div className="divide-y divide-border">{children}</div>
    </section>
  );
};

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
  expanded,
}: {
  planId: number;
  grantId?: string;
  expanded: boolean;
}) => {
  const t = useTranslations();
  const locale = useLocale();
  const { data: history, isLoading } = usePlanHistory(planId, {
    enabled: expanded,
    grantId,
  });
  const grouped = useMemo(() => groupHistoryByDate(history ?? []), [history]);
  const hasVerseUnitEntry = Boolean(history?.some((e) => e.unit === "verse"));
  const verseIndex = usePlanVerseIndex({ enabled: expanded && hasVerseUnitEntry });

  return (
    <div className="pb-3 pe-3.5 ps-3.5" data-testid={`plan-history-${planId}`}>
      {expanded ? (
        isLoading ? (
          <p className="text-xs text-muted-foreground">
            {t("plans.history.loading", "Loading…")}
          </p>
        ) : grouped.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("plans.history.empty", "No history yet.")}
          </p>
        ) : (
          <div className="relative ps-[18px]">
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
      <p className="text-xs leading-relaxed text-muted-foreground">
        {summary}
      </p>
    );
  }

  if (parts.length === 0) return null;

  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      {parts.join(locale === "ar" ? "، " : ", ")}
    </p>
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
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { setStatus } = usePlans({ grantId });
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const ui = PLAN_TEMPLATE_UI[plan.template_key];
  const Icon =
    (plan.template_key === "custom" && plan.definition
      ? PLAN_ACTIVITY_UI[plan.definition.activity]?.icon
      : undefined) ?? ui?.icon;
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

  const planTitle = plan.name
    ? plan.name
    : ui
      ? t(ui.labelKey, ui.defaultLabel)
      : plan.template_key;
  const canSetReminder = !grantId && plan.status === "active";

  // Marks Data-row shape: neutral pill (kind icon + name), status beside it
  // only when it deviates from active, then the parameters line.
  const rowContent = (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex min-h-7 min-w-0 items-center gap-2">
        <span className="flex h-7 min-w-0 items-center gap-1.5 rounded-full bg-foreground/[0.06] pe-2.5 ps-2 dark:bg-foreground/10">
          {Icon ? (
            <Icon className="size-3.5 flex-none text-muted-foreground" strokeWidth={2} aria-hidden />
          ) : null}
          <span className="truncate text-[13px] font-medium text-foreground">{planTitle}</span>
        </span>
        {/* The completed group already names its status. */}
        {plan.status !== "active" && plan.status !== "completed" ? (
          <span className="flex-none whitespace-nowrap text-xs text-muted-foreground">
            {t(statusUi.labelKey, statusUi.defaultLabel)}
          </span>
        ) : null}
      </span>
      <PlanParametersSummary plan={plan} />
    </div>
  );

  return (
    <div data-testid={`plan-row-${plan.id}`}>
      <div className="flex items-center gap-1 pe-1.5">
        {canOpenMushaf ? (
          <Link
            href={pageHref}
            locale={locale}
            className="fq-focus-ring-inset flex min-w-0 flex-1 py-2.5 ps-3.5"
          >
            {rowContent}
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 py-2.5 ps-3.5">{rowContent}</div>
        )}

        <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t("plans.actions.label", "Plan actions")}
              data-testid={`plan-actions-${plan.id}`}
              className="fq-focus-ring grid size-11 flex-none place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <MoreVertical className="size-4" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              {canEdit ? (
                <DropdownMenuItem onSelect={() => setEditOpen(true)} className="gap-2">
                  <Pencil className="size-4" strokeWidth={1.8} />
                  {t("plans.actions.edit", "Edit")}
                </DropdownMenuItem>
              ) : null}
              {canSetReminder && !hasDedicatedReminder ? (
                <DropdownMenuItem
                  data-testid={`plan-card-dedicated-set-${plan.id}`}
                  onSelect={() =>
                    updateDedicatedReminder({ planId: plan.id, time: "20:00", enabled: true })
                  }
                  className="gap-2"
                >
                  <Bell className="size-4" strokeWidth={1.8} />
                  {t("plans.dedicatedReminder.set", "Set dedicated time")}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                data-testid={`plan-history-toggle-${plan.id}`}
                onSelect={() => setHistoryOpen((v) => !v)}
                className="gap-2"
              >
                <History className="size-4" strokeWidth={1.8} />
                {t("plans.history.toggle", "History")}
              </DropdownMenuItem>
              {actions.length > 0 ? <DropdownMenuSeparator /> : null}
              {actions.map((action) => (
                <DropdownMenuItem
                  key={action.status}
                  onSelect={() => setStatus.mutate({ planId: plan.id, status: action.status })}
                  className={cn(
                    "gap-2",
                    action.status === "abandoned" && "text-destructive focus:text-destructive",
                  )}
                >
                  <action.icon className="size-4" strokeWidth={1.8} />
                  {t(action.labelKey, action.defaultLabel)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
      </div>

      {/* Only a deviation from the default (general reminders) is shown. */}
      {canSetReminder && hasDedicatedReminder ? (
        <div className="-mt-1 flex items-center gap-2 pb-2.5 pe-1.5 ps-3.5">
          <Bell className="size-3.5 flex-none text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
            {t("plans.dedicatedReminder.label", "Dedicated reminder")}
          </span>
          <TimeCombobox
            value={dedicatedTime}
            onChange={(newTime) =>
              updateDedicatedReminder({ planId: plan.id, time: newTime, enabled: true })
            }
            className="w-28 flex-none"
            triggerTestId={`dedicated-reminder-time-trigger-${plan.id}`}
          />
          <button
            type="button"
            onClick={() => updateDedicatedReminder({ planId: plan.id, enabled: false })}
            data-testid={`plan-card-dedicated-remove-${plan.id}`}
            className="fq-focus-ring grid size-11 flex-none place-items-center rounded-xl text-muted-foreground transition-colors hover:text-destructive"
            aria-label={t("plans.dedicatedReminder.remove", "Remove dedicated reminder")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      {historyOpen ? (
        <PlanHistorySection planId={plan.id} grantId={grantId} expanded />
      ) : null}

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
    </div>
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
  const otherStatuses = items.filter(
    (p) =>
      p.status !== "active" &&
      p.status !== "paused" &&
      p.status !== "completed" &&
      p.status !== "abandoned"
  );
  const ongoing = [...active, ...paused, ...otherStatuses];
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
      <div className="fq-card divide-y divide-border overflow-hidden">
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
            onSelectProgress={grantId ? undefined : () => setActiveTab("progress")}
            grantId={grantId}
            readOnly={effectiveReadOnly}
            canOpenMushaf={effectiveCanOpenMushaf}
            canEditHeart={effectiveCanEditHeart}
            hasStreakAccess={true}
          />
        ) : (
          <SurfaceCard padding="lg" className="flex flex-col items-center gap-1.5 text-center">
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

        {ongoing.length > 0 ? (
          <PlansGroup
            title={
              grantId
                ? t("plans.student.plansHeading", "Student plans")
                : t("plans.myPlans", "My plans")
            }
            count={ongoing.length}
          >
            {ongoing.map(renderPlanCard)}
          </PlansGroup>
        ) : null}

        {completed.length > 0 && (
          <section className="fq-card overflow-hidden">
            <button
              type="button"
              id="completed-plans-trigger"
              data-testid="completed-plans-toggle"
              aria-expanded={isCompletedOpen}
              aria-controls="completed-plans-list"
              onClick={() => setIsCompletedOpen((prev) => !prev)}
              className="fq-focus-ring-inset flex min-h-11 w-full items-center gap-2 px-3.5 py-3 text-start text-sm font-semibold text-foreground"
            >
              <span>{t("plans.completedPlans", "Completed awrad")}</span>
              <span className="flex-none rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground dark:bg-foreground/10">
                {toLocaleNumeral(completed.length, locale)}
              </span>
              <ChevronDown
                className={cn(
                  "ms-auto size-4 text-muted-foreground transition-transform duration-200",
                  isCompletedOpen && "rotate-180"
                )}
                strokeWidth={1.8}
              />
            </button>

            {isCompletedOpen && (
              <div
                id="completed-plans-list"
                role="region"
                aria-labelledby="completed-plans-trigger"
                className="divide-y divide-border border-t border-border"
              >
                {completed.map(renderPlanCard)}
              </div>
            )}
          </section>
        )}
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
                : "bg-foreground/[0.06] text-muted-foreground dark:bg-foreground/10",
            )}
          >
            {pendingTasks === 0
              ? "✓"
              : `${toLocaleNumeral(totalTasks - pendingTasks, locale)}/${toLocaleNumeral(totalTasks, locale)}`}
          </span>
        ) : active.length > 0 ? (
          <span className="inline-flex items-center justify-center px-1.5 py-0.5 min-w-5 h-[18px] text-[11px] rounded-full bg-foreground/[0.06] text-muted-foreground font-medium dark:bg-foreground/10">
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
