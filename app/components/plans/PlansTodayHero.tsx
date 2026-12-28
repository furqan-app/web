"use client";

import { useState } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import { AlertCircle, Bell, Check, ChevronRight, X } from "lucide-react";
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
              status === "done" ? "bg-primary" : "bg-muted dark:bg-white/[0.08]",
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
    <div className="pt-3 border-t border-border/60">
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
        className="flex w-full items-center justify-between py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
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
  grantId,
  readOnly = false,
  canOpenMushaf = true,
  canEditHeart = false,
  hasStreakAccess = true,
}: {
  onSelectReminders?: () => void;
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
      <SurfaceCard variant="hero" padding="lg" className="text-center">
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
        {autoRows.length > 0 ? (
          <div className="mt-4 flex flex-col gap-2 text-start">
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
    <SurfaceCard variant="hero" padding="lg" className="flex flex-col gap-3.5">
      {deniedBanner}
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-foreground">
            {grantId
              ? t("plans.student.hero.title", "Today's wird")
              : t("plans.hero.title", "Today's wird")}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {toLocaleNumeral(doneCount, locale)} {t("plans.hero.of", "of")}{" "}
            {toLocaleNumeral(totalCount, locale)} {t("plans.hero.today", "today")}
          </div>
        </div>
        {hasStreakAccess ? (
          <div className="text-end">
            <div className="text-base sm:text-lg font-semibold tabular-nums text-accent-foreground">
              {tIntl("plans.hero.streakDays", {
                count: streakLength,
                n: toLocaleNumeral(streakLength, locale),
              })}
            </div>
          </div>
        ) : null}
      </div>

      {week.length === 7 ? (
        <WeekStrip week={week} label={t("plans.hero.last7Days", "Last 7 days")} />
      ) : null}

      <div className="flex flex-col gap-2">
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
        {!isOnline && !effectiveReadOnly ? (
          <p className="text-center text-xs text-muted-foreground">
            {t("plans.offlineNotice", "Connect to the internet to check off progress")}
          </p>
        ) : null}
      </div>

      {!grantId ? <HeroReminderRow onSelectReminders={onSelectReminders} /> : null}
    </SurfaceCard>
  );
};
