"use client";

import { useState } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { AlertCircle, Bell, Check, ChevronRight, Flame, TrendingUp, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { useTodayAssignments } from "@hooks/use-today-assignments";
import { usePlanStreak } from "@hooks/use-plan-streak";
import { useOnlineStatus } from "@hooks/use-online-status";
import { useSettingsSidebar } from "@/app/contexts/SettingsSidebarContext";
import { useStudentWorkspace } from "@/app/contexts/StudentWorkspaceContext";
import { formatTimeOption } from "@/components/ui/time-combobox";
import { getLocalDateString } from "@/app/server/actions/plans";
import { isAutoWritten } from "@/app/lib/plans/auto-write-log";
import { PlanAssignmentRow } from "./PlanAssignmentRow";
import type { StreakResult } from "@/app/lib/plans/streak";
import { SurfaceCard } from "@/app/components/ui/SurfaceCard";
import { cn } from "@/lib/utils";

// A fixed 7-day streak view — unrelated to how many tracks are due today
// (that count lives in the "N of M today" line above it). Labeled explicitly
// so the two aren't read as the same thing. Only "done" (something was due
// and actually checked off) paints a filled pill — "none" (no plan had
// started yet, or nothing left to do) and "missed" both render muted, since
// showing either as green would falsely claim something was accomplished.
//
// `week` is oldest-first, ending at today. Rendered right-to-left in Arabic
// (today on the right, the reading-start side) — explicitly reversed by
// locale rather than left to flex-direction/dir tricks, so the meaning is
// unambiguous regardless of how the app's base direction is set elsewhere.
const WeekStrip = ({ week, label }: { week: StreakResult["week"]; label: string }) => {
  const locale = useLocale();
  const ordered = locale === "ar" ? [...week].reverse() : week;
  const todayIndex = locale === "ar" ? 0 : week.length - 1;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1.5">
        {ordered.map((status, i) => (
          <div
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              status === "done" ? "bg-primary" : "bg-foreground/[0.08] dark:bg-foreground/[0.12]",
              i === todayIndex && "shadow-[0_0_0_3px_hsl(var(--primary)/0.2)]"
            )}
          />
        ))}
      </div>
      <div className="text-[11px] font-normal text-muted-foreground">{label}</div>
    </div>
  );
};

const HeroReminderRow = ({ onSelectReminders }: { onSelectReminders?: () => void }) => {
  const t = useTranslations();
  const tIntl = useNextIntlTranslations();
  const locale = useLocale();
  const { openSettings } = useSettingsSidebar();
  const { data } = useQuery<{
    general?: { time: string }[];
    dedicated?: { time: string; planId: number }[];
    enabled: boolean;
    time: string;
  } | null>({
    queryKey: ["daily-wird-reminder"],
    queryFn: async () => {
      const res = await fetch("/api/notifications/daily-reminder");
      if (!res.ok) return null;
      const json = await res.json();
      return json.data;
    },
    staleTime: 60_000,
  });

  const generalCount = data?.general?.length ?? 0;
  const dedicatedCount = data?.dedicated?.length ?? 0;
  const totalCount =
    data?.general || data?.dedicated
      ? generalCount + dedicatedCount
      : data?.enabled
        ? 1
        : 0;

  let reminderText = t("plans.hero.reminderSet", "Set daily reminder");
  if (data?.enabled && totalCount > 0) {
    if (totalCount > 1) {
      reminderText = tIntl("plans.hero.remindersMultiple", {
        count: toLocaleNumeral(totalCount, locale),
      });
    } else {
      const singleTime =
        data?.general?.[0]?.time ?? data?.dedicated?.[0]?.time ?? data?.time;
      const formattedTime = singleTime ? formatTimeOption(singleTime, locale) : "";
      reminderText = tIntl("plans.hero.reminderLabel", { time: formattedTime });
    }
  }

  return (
    <div className="border-t border-border px-3.5">
      <button
        type="button"
        data-testid="plans-hero-reminder-row"
        onClick={() => {
          if (onSelectReminders) {
            onSelectReminders();
          } else {
            openSettings("wird-reminder");
          }
        }}
        className="fq-focus-ring flex min-h-11 w-full items-center justify-between gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <div className="flex items-center gap-2">
          <Bell className="size-3.5 text-muted-foreground shrink-0" />
          <span>{reminderText}</span>
        </div>
        <ChevronRight className="size-3 text-muted-foreground/60 rtl:rotate-180 shrink-0" />
      </button>
    </div>
  );
};

// Hero "today" card: flattens every active plan's today-assignments into one
// row list, swapping to a celebratory all-done state once every row is
// checked off. Streak + week strip are derived (never stored) via
// usePlanStreak. Renders nothing if there are no active plans (caller-gated).
export const PlansTodayHero = ({
  onSelectReminders,
  onSelectProgress,
  grantId,
  readOnly = false,
  canOpenMushaf = true,
  canEditHeart = false,
  hasStreakAccess = true,
}: {
  onSelectReminders?: () => void;
  onSelectProgress?: () => void;
  grantId?: string;
  readOnly?: boolean;
  canOpenMushaf?: boolean;
  canEditHeart?: boolean;
  hasStreakAccess?: boolean;
} = {}) => {
  const t = useTranslations();
  const tIntl = useNextIntlTranslations();
  const locale = useLocale();
  const isOnline = useOnlineStatus();
  const { data: session } = useSession();
  const workspace = useStudentWorkspace();
  const [deniedNotice, setDeniedNotice] = useState(false);

  const effectiveReadOnly =
    grantId && workspace ? !workspace.permissions.plansEdit : readOnly;
  const effectiveCanOpenMushaf =
    grantId && workspace ? workspace.permissions.mushafMarksView : canOpenMushaf;
  const effectiveCanEditHeart =
    grantId && workspace ? workspace.permissions.heartEdit : canEditHeart;
  const hasPlansView = !grantId || !workspace || workspace.permissions.plansView;

  const userId = (session?.user as { id?: number } | undefined)?.id;
  const todayDate = getLocalDateString();
  const { data: todayData, checkOff, uncheckOff } = useTodayAssignments({
    grantId,
    enabled: hasPlansView,
  });
  const { data: streak } = usePlanStreak({
    enabled: (!grantId || hasStreakAccess) && hasPlansView,
    grantId,
  });

  const handleToggleAssignment = (
    planId: number,
    assignment: {
      trackKey: string;
      completed: boolean;
      rangeStart: number;
      rangeEnd: number;
    },
  ) => {
    const onSuccess = (ok: boolean) => {
      if (ok) {
        setDeniedNotice(false);
      } else if (grantId) {
        setDeniedNotice(true);
      }
    };
    if (assignment.completed) {
      uncheckOff.mutate(
        { planId, trackKey: assignment.trackKey },
        { onSuccess },
      );
    } else {
      checkOff.mutate(
        {
          planId,
          trackKey: assignment.trackKey,
          rangeStart: assignment.rangeStart,
          rangeEnd: assignment.rangeEnd,
        },
        { onSuccess },
      );
    }
  };

  const deniedBanner = deniedNotice ? (
    <div
      role="alert"
      className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-start"
    >
      <div className="flex min-w-0 items-center gap-2">
        <AlertCircle
          className="size-4 flex-none text-destructive"
          strokeWidth={1.9}
        />
        <p className="text-xs font-medium text-foreground">
          {t(
            "mushaf.workspace.marks.permissionDeniedTitle",
            "Access unavailable",
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setDeniedNotice(false)}
        aria-label={t("close", "Close")}
        className="fq-focus-ring grid size-9 flex-none place-items-center rounded-lg text-destructive transition-colors hover:bg-destructive/15"
      >
        <X className="size-4" strokeWidth={1.8} />
      </button>
    </div>
  ) : null;

  const rows = (todayData ?? []).flatMap((plan) =>
    plan.assignments.map((assignment) => ({ plan, assignment }))
  );
  const totalCount = rows.length;
  const doneCount = rows.filter((r) => r.assignment.completed).length;
  const allDone = totalCount > 0 && doneCount === totalCount;
  // Completed assignments recorded automatically stay reversible here: the
  // all-done celebration below replaces the row list, so without this an
  // auto-written entry would have no visible marker and no undo affordance.
  const autoRows = grantId
    ? []
    : rows.filter(
        (r) =>
          r.assignment.completed &&
          isAutoWritten(userId, r.plan.planId, r.assignment.trackKey, todayDate),
      );
  const isHeartLockedTrack = (templateKey: string, trackKey: string) =>
    Boolean(grantId) &&
    templateKey === "heart-pulse" &&
    (trackKey === "hifz" || trackKey === "motafallit") &&
    !effectiveCanEditHeart;
  const week = hasStreakAccess ? (streak?.week ?? []) : [];
  const streakLength = streak?.streakLength ?? 0;

  if (totalCount === 0) return null;

  if (allDone) {
    return (
      <SurfaceCard padding="none" className="overflow-hidden text-center">
        <div className="px-4 pb-4 pt-5">
        {deniedBanner ? <div className="mb-3">{deniedBanner}</div> : null}
        <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-5" strokeWidth={2.4} />
        </span>
        <div className="text-sm font-semibold text-foreground">
          {grantId
            ? t("plans.student.hero.allDone", "Today's wird is complete")
            : t("plans.hero.allDone", "Well done, you've completed today's wird")}
        </div>
        {hasStreakAccess ? (
          <div className="mt-1 text-xs sm:text-sm text-muted-foreground">
            {grantId
              ? t("plans.student.hero.keepGoing", "Current streak")
              : t("plans.hero.keepGoing", "Keep going — you're now on")}{" "}
            {tIntl("plans.hero.streakDaysAcc", {
              count: streakLength,
              n: toLocaleNumeral(streakLength, locale),
            })}
          </div>
        ) : null}
        {week.length === 7 ? (
          <div className="mt-4">
            <WeekStrip week={week} label={t("plans.hero.last7Days", "Last 7 days")} />
          </div>
        ) : null}
        {!grantId && onSelectProgress ? (
          <div className="mt-4">
            <button
              type="button"
              data-testid="plans-hero-view-progress"
              onClick={onSelectProgress}
              className="fq-focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-accent px-4 py-2 text-xs font-medium text-accent-foreground transition-transform duration-150 active:scale-[0.97]"
            >
              <TrendingUp className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("plans.hero.viewProgress", "View your progress")}</span>
              <ChevronRight className="size-3.5 shrink-0 rtl:rotate-180" strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        ) : null}
        </div>
        {autoRows.length > 0 ? (
          <div className="divide-y divide-border border-t border-border text-start">
            {autoRows.map(({ plan, assignment }) => (
              <PlanAssignmentRow
                key={`${plan.planId}-${assignment.trackKey}`}
                planId={plan.planId}
                planName={plan.name}
                assignment={assignment}
                onToggle={() => handleToggleAssignment(plan.planId, assignment)}
                isPending={checkOff.isPending || uncheckOff.isPending}
                disabled={!isOnline}
                grantId={grantId}
                readOnly={effectiveReadOnly}
                canOpenMushaf={effectiveCanOpenMushaf}
                disableToggle={isHeartLockedTrack(plan.templateKey, assignment.trackKey)}
              />
            ))}
          </div>
        ) : null}
        {!grantId ? <HeroReminderRow onSelectReminders={onSelectReminders} /> : null}
      </SurfaceCard>
    );
  }

  return (
    <SurfaceCard padding="none" className="overflow-hidden">
      {deniedBanner ? <div className="px-3.5 pt-3">{deniedBanner}</div> : null}
      <header className="flex flex-col gap-2.5 border-b border-border px-3.5 pb-3 pt-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {grantId
              ? t("plans.student.hero.title", "Today's wird")
              : t("plans.hero.title", "Today's wird")}
          </h2>
          <span className="flex-none rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground dark:bg-foreground/10">
            {toLocaleNumeral(doneCount, locale)} {t("plans.hero.of", "of")}{" "}
            {toLocaleNumeral(totalCount, locale)}
          </span>
          {hasStreakAccess && streakLength > 0 ? (
            <span className="ms-auto inline-flex items-center gap-1.5 text-[13px] font-semibold tabular-nums text-foreground">
              <Flame
                data-active={streakLength > 1}
                className={cn(
                  "size-4",
                  streakLength > 1 ? "fill-current text-destructive" : "text-muted-foreground",
                )}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              {tIntl("plans.hero.streakDays", {
                count: streakLength,
                n: toLocaleNumeral(streakLength, locale),
              })}
            </span>
          ) : null}
        </div>
        {week.length === 7 ? (
          <WeekStrip week={week} label={t("plans.hero.last7Days", "Last 7 days")} />
        ) : null}
      </header>

      <div className="divide-y divide-border">
        {rows.map(({ plan, assignment }) => (
          <PlanAssignmentRow
            key={`${plan.planId}-${assignment.trackKey}`}
            planId={plan.planId}
            planName={plan.name}
            assignment={assignment}
            onToggle={() => handleToggleAssignment(plan.planId, assignment)}
            isPending={checkOff.isPending || uncheckOff.isPending}
            disabled={!isOnline}
            grantId={grantId}
            readOnly={effectiveReadOnly}
            canOpenMushaf={effectiveCanOpenMushaf}
            disableToggle={isHeartLockedTrack(plan.templateKey, assignment.trackKey)}
          />
        ))}
      </div>
      {!isOnline && !effectiveReadOnly ? (
        <p className="border-t border-border px-3.5 py-2.5 text-center text-xs text-muted-foreground">
          {t("plans.offlineNotice", "Connect to the internet to check off progress")}
        </p>
      ) : null}

      {!grantId ? <HeroReminderRow onSelectReminders={onSelectReminders} /> : null}
    </SurfaceCard>
  );
};
