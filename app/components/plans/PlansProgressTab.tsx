"use client";

import { useMemo, useRef } from "react";
import { useLocale, useTranslations as useNextIntlTranslations } from "next-intl";
import {
  BookOpen,
  Brain,
  Check,
  ChevronRight,
  Flame,
  Headphones,
  Heart,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { Link } from "@/i18n/routing";
import useTranslations from "@hooks/use-translations";
import { useIsomorphicLayoutEffect } from "@/app/hooks/use-isomorphic-layout-effect";
import { toLocaleNumeral } from "@utils/i18n";
import { usePlanDashboard } from "@hooks/use-plan-dashboard";
import { useMemorizationMap } from "@hooks/use-memorization-map";
import { useStudentWorkspace } from "@/app/contexts/StudentWorkspaceContext";
import { AddPlanButton } from "./AddPlanButton";
import { cn } from "@/lib/utils";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import type { DashboardHeatmapDay } from "@/app/lib/plans/dashboard";
import type { DayStatus } from "@/app/lib/plans/streak";
import { pagesToJuzEquivalent } from "@/app/lib/plans/khatma-progress";
import { addDays } from "@/app/lib/plans/dates";
import { MUSHAF_LAST_PAGE, type PlanActivity } from "@/app/constants/plans";
import { scrollToCurrentWeek } from "@/app/lib/plans/heatmap-scroll";
import { SurfaceCard } from "@/app/components/ui/SurfaceCard";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";

const INTENSITY_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-foreground/[0.06] dark:bg-foreground/10",
  1: "bg-primary/20 dark:bg-primary/35",
  2: "bg-primary/45 dark:bg-primary/60",
  3: "bg-primary/70 dark:bg-primary/80",
  4: "bg-primary",
};

const WEEKDAY_FALLBACKS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const formatDecimal = (value: number, locale: string): string => {
  try {
    return new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-arab" : locale, {
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return toLocaleNumeral(value, locale);
  }
};

const SkeletonCell = () => (
  <div className="bg-card flex flex-col gap-2.5 px-3.5 py-3">
    <div className="flex items-center gap-2">
      <div className="h-7 w-24 rounded-full bg-foreground/[0.06] dark:bg-foreground/10" />
      <div className="h-3 w-16 rounded bg-foreground/[0.06] dark:bg-foreground/10" />
    </div>
    <div className="grid grid-cols-7 gap-1.5">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="h-2 rounded-full bg-foreground/[0.06] dark:bg-foreground/10" />
      ))}
    </div>
    <div className="h-3 w-36 rounded bg-foreground/[0.06] dark:bg-foreground/10" />
  </div>
);

export const ProgressSkeleton = () => (
  <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
    <div className="fq-card overflow-hidden">
      <div className="border-b border-border px-3.5 py-3">
        <div className="h-4 w-36 rounded bg-foreground/[0.06] dark:bg-foreground/10" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-border">
        <SkeletonCell />
        <SkeletonCell />
        <SkeletonCell />
        <SkeletonCell />
      </div>
    </div>
    <div className="fq-card overflow-hidden">
      <div className="border-b border-border px-3.5 py-3">
        <div className="h-4 w-32 rounded bg-foreground/[0.06] dark:bg-foreground/10" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-border">
        <SkeletonCell />
        <SkeletonCell />
        <SkeletonCell />
        <SkeletonCell />
      </div>
    </div>
    <div className="fq-card overflow-hidden">
      <div className="border-b border-border px-3.5 py-3">
        <div className="h-4 w-40 rounded bg-foreground/[0.06] dark:bg-foreground/10" />
      </div>
      <div className="h-32 px-3.5 py-3" />
    </div>
  </div>
);

export const ProgressEmptyState = ({ readOnly = false }: { readOnly?: boolean } = {}) => {
  const t = useTranslations();
  return (
    <EmptyStateCard
      data-testid="progress-empty-state"
      variant="group"
      icon={<Target className="size-5" strokeWidth={1.6} />}
      title={t("plans.dashboard.empty.title", "No plans enrolled yet")}
      hint={
        readOnly
          ? undefined
          : t(
              "plans.dashboard.empty.hint",
              "Enroll in a daily wird or custom plan to begin tracking your progress."
            )
      }
      action={readOnly ? undefined : <AddPlanButton />}
    />
  );
};

interface HeatmapCellProps {
  day: DashboardHeatmapDay;
  locale: string;
  onSelectTab?: (tab: "today" | "progress" | "plans" | "reminders") => void;
}

const HeatmapCell = ({ day, locale, onSelectTab }: HeatmapCellProps) => {
  const t = useTranslations();
  const tIntl = useNextIntlTranslations();

  const formattedDate = useMemo(() => {
    try {
      return new Date(`${day.date}T00:00:00`).toLocaleDateString(
        locale === "ar" ? "ar-u-nu-arab" : locale,
        {
          day: "numeric",
          month: "short",
          year: "numeric",
        }
      );
    } catch {
      return day.date;
    }
  }, [day.date, locale]);

  const taskCountText = tIntl("plans.dashboard.heatmap.tooltipTasks", {
    count: day.count,
    n: toLocaleNumeral(day.count, locale),
  });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${formattedDate}: ${taskCountText}`}
          title={`${formattedDate}: ${taskCountText}`}
          className={cn(
            "size-3 rounded-[2.5px] relative cursor-pointer outline-none transition-transform duration-100",
            "before:absolute before:-inset-1 before:rounded-sm before:content-['']",
            "hover:scale-125 focus-visible:scale-125 hover:z-10 focus-visible:z-10",
            "hover:ring-2 hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-foreground/30",
            "motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:focus-visible:scale-100",
            INTENSITY_CLASSES[day.intensity]
          )}
        />
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="w-56 p-3 text-xs flex flex-col gap-2">
        <div className="font-medium text-foreground">{formattedDate}</div>
        <div className="text-muted-foreground">{taskCountText}</div>
        {day.count > 0 && onSelectTab ? (
          <button
            type="button"
            onClick={() => onSelectTab("plans")}
            className="fq-focus-ring mt-1 inline-flex items-center justify-center rounded-lg bg-foreground/[0.06] hover:bg-foreground/10 dark:bg-foreground/10 dark:hover:bg-foreground/15 px-2.5 py-1.5 font-medium text-foreground transition-colors"
          >
            {t("plans.dashboard.heatmap.viewInHistory", "View in Plan History →")}
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
};

interface HeatmapWeek {
  weekIndex: number;
  startDate: string;
  days: DashboardHeatmapDay[];
}

export interface PlansProgressTabProps {
  hasPlans?: boolean;
  onSelectTab?: (tab: "today" | "progress" | "plans" | "reminders") => void;
  grantId?: string;
}

export const PlansProgressTab = ({
  hasPlans = true,
  onSelectTab,
  grantId,
}: PlansProgressTabProps) => {
  const t = useTranslations();
  const tIntl = useNextIntlTranslations();
  const locale = useLocale();
  const isRtl = locale === "ar";
  const comma = isRtl ? "، " : ", ";
  const workspace = useStudentWorkspace();
  const canViewHeart = !grantId || Boolean(workspace?.permissions.heartView);

  const { data, isLoading } = usePlanDashboard({ grantId });
  const { globalStats: heartStats, isLoading: isHeartLoading } = useMemorizationMap({
    enabled: canViewHeart && hasPlans,
    grantId,
  });

  const weeks: HeatmapWeek[] = useMemo(() => {
    if (!data?.heatmap?.days) return [];
    const result: HeatmapWeek[] = [];
    const days = data.heatmap.days;
    for (let i = 0; i < days.length; i += 7) {
      const weekDays = days.slice(i, i + 7);
      result.push({
        weekIndex: result.length,
        startDate: weekDays[0].date,
        days: weekDays,
      });
    }
    return result;
  }, [data?.heatmap?.days]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useIsomorphicLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    scrollToCurrentWeek(el, isRtl);

    const rafId = requestAnimationFrame(() => {
      if (scrollContainerRef.current) {
        scrollToCurrentWeek(scrollContainerRef.current, isRtl);
      }
    });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (scrollContainerRef.current) {
          scrollToCurrentWeek(scrollContainerRef.current, isRtl);
        }
      });
      ro.observe(el);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [isRtl, weeks.length]);

  if (isLoading) {
    return <ProgressSkeleton />;
  }

  if (!hasPlans || !data) {
    return <ProgressEmptyState readOnly={Boolean(grantId)} />;
  }

  const { streaks, totals, heatmap } = data;
  const activityStreaks = streaks.byActivity;
  const isSparse = heatmap.totalActiveDays <= 1;
  const khatmat = totals.read.khatmat ?? 0;

  // 7-day calendar metadata ending at heatmap.endDate (client "today"), oldest first.
  const weekDates = Array.from({ length: 7 }, (_, idx) => {
    const date = addDays(heatmap.endDate, -(6 - idx));
    const dayIdx = new Date(`${date}T00:00:00Z`).getUTCDay();
    const isToday = idx === 6;
    const label = isToday
      ? t("plans.dashboard.streaks.todayLabel", "Today")
      : t(
          `plans.dashboard.streaks.weekdays.${dayIdx}`,
          WEEKDAY_FALLBACKS[dayIdx] ?? ""
        );
    return { date, label, isToday };
  });

  // Chronological column mapping:
  // RTL: Current week is on the far right (reading start edge), so we reverse weeks
  // so index 0 in DOM is the newest week.
  // LTR: Week 0 (52 weeks ago) is on the left, newest week is on the right.
  const displayedWeeks: HeatmapWeek[] = isRtl ? [...weeks].reverse() : weeks;

  const activities: {
    key: PlanActivity;
    label: string;
    icon: typeof BookOpen;
    streak: typeof activityStreaks.read;
  }[] = [
    {
      key: "read",
      label: t("plans.dashboard.streaks.read", "Reading"),
      icon: BookOpen,
      streak: activityStreaks.read,
    },
    {
      key: "listen",
      label: t("plans.dashboard.streaks.listen", "Listening"),
      icon: Headphones,
      streak: activityStreaks.listen,
    },
    {
      key: "memorize",
      label: t("plans.dashboard.streaks.memorize", "Memorization"),
      icon: Brain,
      streak: activityStreaks.memorize,
    },
    {
      key: "review",
      label: t("plans.dashboard.streaks.review", "Review"),
      icon: RotateCcw,
      streak: activityStreaks.review,
    },
  ];

  const dueTodayActivitiesCount = activities.filter(
    (a) => a.streak.startDate !== null && (a.streak.week?.[6] ?? "none") !== "none"
  ).length;
  const completedTodayCount = activities.filter(
    (a) => a.streak.startDate !== null && a.streak.completedToday
  ).length;
  const allCompletedToday =
    dueTodayActivitiesCount > 0 && completedTodayCount === dueTodayActivitiesCount;

  const totalRows: {
    key: PlanActivity;
    label: string;
    icon: typeof BookOpen;
    primaryCount: number;
    primaryText: string;
    secondaryCount: number;
    secondaryText: string;
  }[] = [
    {
      key: "read",
      label: t("plans.dashboard.streaks.read", "Reading"),
      icon: BookOpen,
      primaryCount: totals.read.verses,
      primaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.versesCount"
          : "plans.dashboard.totals.versesCount",
        {
          count: totals.read.verses,
          n: toLocaleNumeral(totals.read.verses, locale),
        }
      ),
      secondaryCount: totals.read.pages,
      secondaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.pagesCount"
          : "plans.dashboard.totals.pagesCount",
        {
          count: totals.read.pages,
          n: toLocaleNumeral(totals.read.pages, locale),
        }
      ),
    },
    {
      key: "listen",
      label: t("plans.dashboard.streaks.listen", "Listening"),
      icon: Headphones,
      primaryCount: totals.listen.verses,
      primaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.versesCount"
          : "plans.dashboard.totals.versesCount",
        {
          count: totals.listen.verses,
          n: toLocaleNumeral(totals.listen.verses, locale),
        }
      ),
      secondaryCount: totals.listen.pages,
      secondaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.pagesCount"
          : "plans.dashboard.totals.pagesCount",
        {
          count: totals.listen.pages,
          n: toLocaleNumeral(totals.listen.pages, locale),
        }
      ),
    },
    {
      key: "memorize",
      label: t("plans.dashboard.streaks.memorize", "Memorization"),
      icon: Brain,
      primaryCount: totals.memorize.verses,
      primaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.versesCount"
          : "plans.dashboard.totals.versesCount",
        {
          count: totals.memorize.verses,
          n: toLocaleNumeral(totals.memorize.verses, locale),
        }
      ),
      secondaryCount: totals.memorize.pages,
      secondaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.pagesCount"
          : "plans.dashboard.totals.pagesCount",
        {
          count: totals.memorize.pages,
          n: toLocaleNumeral(totals.memorize.pages, locale),
        }
      ),
    },
    {
      key: "review",
      label: t("plans.dashboard.streaks.review", "Review"),
      icon: RotateCcw,
      primaryCount: totals.review.verses,
      primaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.versesCount"
          : "plans.dashboard.totals.versesCount",
        {
          count: totals.review.verses,
          n: toLocaleNumeral(totals.review.verses, locale),
        }
      ),
      secondaryCount: totals.review.pages,
      secondaryText: tIntl(
        grantId
          ? "plans.dashboard.student.totals.pagesCount"
          : "plans.dashboard.totals.pagesCount",
        {
          count: totals.review.pages,
          n: toLocaleNumeral(totals.review.pages, locale),
        }
      ),
    },
  ];

  // Heart bridge visibility & summary
  const showHeartBridge =
    canViewHeart &&
    !isHeartLoading &&
    (heartStats.totalPagesMemorized > 0 ||
      totals.memorize.verses > 0 ||
      totals.review.verses > 0);
  const heartHref = grantId ? `/mushaf/${grantId}/heart` : "/heart";
  const heartSummaryParts: string[] = [];
  if (heartStats.totalMasteredPages > 0) {
    heartSummaryParts.push(
      tIntl("plans.dashboard.heartBridge.masteredPages", {
        count: heartStats.totalMasteredPages,
        n: toLocaleNumeral(heartStats.totalMasteredPages, locale),
      })
    );
  }
  if (heartStats.totalNeedsReviewPages > 0) {
    heartSummaryParts.push(
      tIntl("plans.dashboard.heartBridge.needsReviewPages", {
        count: heartStats.totalNeedsReviewPages,
        n: toLocaleNumeral(heartStats.totalNeedsReviewPages, locale),
      })
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Optional quiet encouragement when just starting out */}
      {isSparse && !grantId ? (
        <SurfaceCard padding="sm" className="text-center">
          <p className="text-xs text-muted-foreground">
            {t(
              "plans.dashboard.sparse.encouragement",
              "A blessed beginning — every single step in the study of the Qur'an brings reward."
            )}
          </p>
        </SurfaceCard>
      ) : null}

      {/* 1. Activity Streaks Group Card (7-day horizontal dash strip) */}
      <SurfaceCard
        data-testid="progress-streaks-grid"
        padding="none"
        className="overflow-hidden"
      >
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-3.5 py-3">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                {t("plans.dashboard.streaks.title", "Activity streaks")}
              </h2>
              {dueTodayActivitiesCount > 0 ? (
                <span
                  className={cn(
                    "flex-none rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums",
                    allCompletedToday
                      ? "bg-accent border border-primary/25 text-accent-foreground"
                      : "bg-foreground/[0.06] text-muted-foreground dark:bg-foreground/10"
                  )}
                >
                  {toLocaleNumeral(completedTodayCount, locale)}{" "}
                  {t("plans.hero.of", "of")}{" "}
                  {toLocaleNumeral(dueTodayActivitiesCount, locale)}{" "}
                  {t("plans.hero.today", "today")}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {grantId
                ? t("plans.dashboard.student.streaks.scopeHint", "Last 7 days in student's active plans")
                : t("plans.dashboard.streaks.scopeHint", "Last 7 days in your active plans")}
            </p>
          </div>

          {/* Compact 3-state legend */}
          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-3.5 rounded-full bg-primary" aria-hidden="true" />
              {t("plans.dashboard.streaks.legendDone", "Done")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-1.5 w-3.5 rounded-full bg-destructive/55 dark:bg-destructive/60"
                aria-hidden="true"
              />
              {t("plans.dashboard.streaks.legendMissed", "Missed")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-1.5 w-3.5 rounded-full border-[1.5px] border-primary/80"
                aria-hidden="true"
              />
              {t("plans.dashboard.streaks.legendToday", "Today")}
            </span>
          </div>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-border">
          {activities.map(({ key, label, icon: Icon, streak }) => {
            const count = streak.streakLength;
            const longest = streak.longestStreak ?? 0;
            const hasActivePlan = streak.startDate !== null;
            // A consecutive streak begins at 2+ days ("نبدأ من يومين").
            const hasConsecutiveStreak = hasActivePlan && count >= 2;
            const hasLongestRecord = longest >= 2;
            const isPersonalBest =
              hasConsecutiveStreak && hasLongestRecord && count >= longest;

            const rawWeek: DayStatus[] =
              streak.week && streak.week.length === 7
                ? streak.week
                : ["none", "none", "none", "none", "none", "none", "none"];
            const todayStatus = rawWeek[6];

            const daySlots = weekDates.map((meta, idx) => ({
              ...meta,
              status: rawWeek[idx],
            }));
            const orderedDays = isRtl ? [...daySlots].reverse() : daySlots;
            const dueIn7 = daySlots.filter((d) => d.status !== "none").length;
            const doneIn7 = daySlots.filter((d) => d.status === "done").length;

            const streakText = tIntl("plans.hero.streakDays", {
              count,
              n: toLocaleNumeral(count, locale),
            });
            const longestText = hasLongestRecord
              ? tIntl("plans.dashboard.streaks.longest", {
                  count: longest,
                  n: toLocaleNumeral(longest, locale),
                })
              : null;
            const notStartedText = tIntl(
              grantId
                ? "plans.dashboard.student.streaks.daysCount"
                : "plans.dashboard.streaks.daysCount",
              {
                count: 0,
                n: toLocaleNumeral(0, locale),
              }
            );
            const activeDaysText = tIntl(
              grantId
                ? "plans.dashboard.student.streaks.activeDaysCount"
                : "plans.dashboard.streaks.activeDaysCount",
              {
                count: streak.activeDaysCount,
                n: toLocaleNumeral(streak.activeDaysCount, locale),
              }
            );

            return (
              <div
                key={key}
                className="bg-card flex flex-col gap-2.5 px-3.5 py-3"
              >
                {/* Line 1: Activity pill + today state + 7-day tally */}
                <div className="flex min-h-7 items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-foreground/[0.06] pe-2.5 ps-2 dark:bg-foreground/10">
                      <Icon
                        className={cn(
                          "size-3.5 flex-none",
                          hasActivePlan && streak.completedToday
                            ? "text-accent-foreground"
                            : "text-muted-foreground"
                        )}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {label}
                      </span>
                    </span>
                    {!hasActivePlan ? (
                      <span className="truncate text-xs text-muted-foreground">
                        {t("plans.dashboard.streaks.noActivePlan", "No active plan")}
                      </span>
                    ) : streak.completedToday ? (
                      <span className="inline-flex flex-none items-center gap-1 text-xs font-medium text-accent-foreground">
                        <Check className="size-3.5 flex-none" strokeWidth={2.4} aria-hidden="true" />
                        {t("plans.dashboard.streaks.completedToday", "Completed today")}
                      </span>
                    ) : todayStatus === "none" ? (
                      <span className="truncate text-xs text-muted-foreground">
                        {t("plans.dashboard.streaks.dayNone", "No wird due")}
                      </span>
                    ) : (
                      <span className="truncate text-xs text-muted-foreground">
                        {t("plans.dashboard.streaks.pendingToday", "Not done today")}
                      </span>
                    )}
                  </div>

                  {hasActivePlan && dueIn7 > 0 ? (
                    <span
                      className={cn(
                        "flex-none text-xs font-medium tabular-nums",
                        doneIn7 === dueIn7
                          ? "text-accent-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {toLocaleNumeral(doneIn7, locale)}{" "}
                      {t("plans.hero.of", "of")}{" "}
                      {toLocaleNumeral(dueIn7, locale)}
                    </span>
                  ) : null}
                </div>

                {/* Line 2: 7-day sleek horizontal dashes + weekday names */}
                {hasActivePlan ? (
                  <div className="flex flex-col gap-1.5 pt-0.5">
                    <div className="grid grid-cols-7 items-center gap-1.5">
                      {orderedDays.map((day) => {
                        const isPendingToday = day.isToday && day.status === "missed";
                        const statusLabel =
                          day.status === "done"
                            ? t("plans.dashboard.streaks.dayDone", "Completed")
                            : isPendingToday
                              ? t("plans.dashboard.streaks.dayPending", "Not done yet")
                              : day.status === "missed"
                                ? t("plans.dashboard.streaks.dayMissed", "Missed")
                                : t("plans.dashboard.streaks.dayNone", "No wird due");
                        const titleText = `${day.label}: ${statusLabel}`;

                        return (
                          <div
                            key={day.date}
                            title={titleText}
                            aria-label={titleText}
                            className="flex h-2 items-center justify-center"
                          >
                            {day.status === "done" ? (
                              <span
                                className={cn(
                                  "h-2 w-full rounded-full bg-primary",
                                  day.isToday &&
                                    "ring-2 ring-primary/25 ring-offset-1 ring-offset-card"
                                )}
                              />
                            ) : isPendingToday ? (
                              <span className="h-2 w-full rounded-full border-[1.5px] border-primary/80 bg-transparent" />
                            ) : day.status === "missed" ? (
                              <span className="h-2 w-full rounded-full bg-destructive/55 dark:bg-destructive/60" />
                            ) : (
                              <span className="h-1 w-3 rounded-full bg-foreground/[0.14] dark:bg-foreground/20" />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-7 gap-1.5 text-center">
                      {orderedDays.map((day) => (
                        <span
                          key={`lbl-${day.date}`}
                          className={cn(
                            "truncate text-[11px] leading-tight",
                            day.isToday
                              ? "font-medium text-accent-foreground"
                              : "text-muted-foreground"
                          )}
                        >
                          {day.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Line 3: Consecutive streak (2+ days) + personal best */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {hasConsecutiveStreak ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="inline-flex items-center gap-1 text-[13px] font-medium tabular-nums text-foreground">
                        <Flame
                          data-active={true}
                          className="size-3.5 flex-none fill-current text-destructive"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                        {streakText}
                      </span>
                      {isPersonalBest ? (
                        <span className="text-[11px] font-medium text-accent-foreground">
                          {t("plans.dashboard.streaks.personalBest", "Personal best")}
                        </span>
                      ) : null}
                    </div>
                  ) : hasActivePlan ? (
                    <span>
                      {streak.activeDaysCount > 0
                        ? t("plans.dashboard.streaks.noCurrentStreak", "No active streak")
                        : notStartedText}
                    </span>
                  ) : streak.activeDaysCount > 0 ? (
                    <span>{activeDaysText}</span>
                  ) : (
                    <span>{notStartedText}</span>
                  )}

                  {hasActivePlan ? (
                    longestText && !isPersonalBest ? (
                      <span className="text-[11px] tabular-nums">{longestText}</span>
                    ) : streak.activeDaysCount > 0 ? (
                      <span className="text-[11px] tabular-nums">{activeDaysText}</span>
                    ) : null
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </SurfaceCard>

      {/* 2. Cumulative Accomplishments Group Card */}
      <SurfaceCard
        data-testid="progress-totals-card"
        padding="none"
        className="overflow-hidden"
      >
        <header className="flex items-start justify-between gap-2 border-b border-border px-3.5 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-sm font-semibold text-foreground">
              {grantId
                ? t("plans.dashboard.student.totals.title", "Cumulative Accomplishments")
                : t("plans.dashboard.totals.title", "Cumulative Accomplishments")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {grantId
                ? t("plans.dashboard.student.totals.scopeHint", "All time across all student plans")
                : t("plans.dashboard.totals.scopeHint", "All time across all plans")}
            </p>
          </div>
          {khatmat > 0 ? (
            <span className="inline-flex flex-none items-center gap-1.5 rounded-full bg-accent border border-primary/25 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-accent-foreground">
              <Sparkles className="size-3" strokeWidth={1.8} aria-hidden="true" />
              <span>
                {tIntl(
                  grantId
                    ? "plans.dashboard.student.totals.khatmatCount"
                    : "plans.dashboard.totals.khatmatCount",
                  {
                    count: khatmat,
                    n: toLocaleNumeral(khatmat, locale),
                  }
                )}
              </span>
            </span>
          ) : null}
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-border">
          {totalRows.map(
            ({
              key,
              label,
              icon: Icon,
              primaryCount,
              primaryText,
              secondaryCount,
              secondaryText,
            }) => {
              const hasPages = secondaryCount > 0;
              const cyclePages =
                secondaryCount > 0 && secondaryCount % MUSHAF_LAST_PAGE === 0
                  ? MUSHAF_LAST_PAGE
                  : secondaryCount % MUSHAF_LAST_PAGE;
              const cyclePercent = hasPages
                ? Math.max(1, Math.round((cyclePages / MUSHAF_LAST_PAGE) * 100))
                : 0;
              const juzEq = pagesToJuzEquivalent(secondaryCount);

              return (
                <div
                  key={key}
                  className="bg-card flex flex-col gap-1.5 px-3.5 py-3"
                >
                  <div className="flex min-h-7 items-center">
                    <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-foreground/[0.06] pe-2.5 ps-2 dark:bg-foreground/10">
                      <Icon
                        className="size-3.5 flex-none text-muted-foreground"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {label}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span
                      className={cn(
                        "tabular-nums",
                        primaryCount > 0
                          ? "text-[13px] font-normal text-foreground"
                          : "text-xs text-muted-foreground"
                      )}
                    >
                      {primaryText}
                    </span>
                    {hasPages ? (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        ({secondaryText})
                      </span>
                    ) : null}
                  </div>

                  {hasPages ? (
                    <div className="mt-0.5 flex flex-col gap-1">
                      <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/[0.06] dark:bg-foreground/10">
                        <div
                          className="h-full rounded-full bg-primary/80 dark:bg-primary"
                          style={{ width: `${Math.min(100, cyclePercent)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
                        <span>
                          {secondaryCount >= 10
                            ? tIntl("plans.dashboard.totals.juzApprox", {
                                count: juzEq,
                                n: formatDecimal(juzEq, locale),
                              })
                            : ""}
                        </span>
                        <span>
                          {secondaryCount <= MUSHAF_LAST_PAGE
                            ? tIntl("plans.dashboard.totals.cyclePercent", {
                                percent: toLocaleNumeral(cyclePercent, locale),
                              })
                            : tIntl("plans.dashboard.totals.percentLabel", {
                                percent: toLocaleNumeral(cyclePercent, locale),
                              })}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            }
          )}
        </div>
      </SurfaceCard>

      {/* 3. Bridge to Qur'an Heart (/heart) */}
      {showHeartBridge ? (
        <Link
          href={heartHref}
          locale={locale}
          data-testid="progress-heart-bridge"
          className="fq-card fq-hover-lift fq-focus-ring-inset block overflow-hidden px-3.5 py-3 text-start"
        >
          <div className="flex min-h-7 items-center gap-2">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-foreground/[0.06] pe-2.5 ps-2 dark:bg-foreground/10">
              <Heart
                className="size-3.5 flex-none text-accent-foreground"
                strokeWidth={2}
                aria-hidden="true"
              />
              <span className="text-[13px] font-medium text-foreground">
                {grantId
                  ? t("plans.dashboard.student.heartBridge.title", "Student's Qur'an Heart")
                  : t("plans.dashboard.heartBridge.title", "My Qur'an Heart")}
              </span>
            </span>

            {heartStats.totalPagesMemorized > 0 ? (
              <span className="text-xs font-medium tabular-nums text-accent-foreground">
                {tIntl("plans.dashboard.totals.percentLabel", {
                  percent: toLocaleNumeral(heartStats.completionPercentage, locale),
                })}
              </span>
            ) : null}

            <ChevronRight
              className="ms-auto size-4 flex-none text-muted-foreground rtl:rotate-180"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          </div>

          {heartStats.totalPagesMemorized > 0 ? (
            <div className="mt-2 flex flex-col gap-1.5">
              <p className="text-xs text-muted-foreground">
                {heartSummaryParts.join(comma)}
              </p>
              <div className="flex h-1 w-full overflow-hidden rounded-full bg-foreground/[0.06] dark:bg-foreground/10">
                {heartStats.totalMasteredPages > 0 ? (
                  <div
                    className="h-full bg-primary"
                    style={{
                      width: `${Math.min(100, (heartStats.totalMasteredPages / MUSHAF_LAST_PAGE) * 100)}%`,
                    }}
                  />
                ) : null}
                {heartStats.totalNeedsReviewPages > 0 ? (
                  <div
                    className="h-full bg-[hsl(var(--heart-review))]"
                    style={{
                      width: `${Math.min(100, (heartStats.totalNeedsReviewPages / MUSHAF_LAST_PAGE) * 100)}%`,
                    }}
                  />
                ) : null}
              </div>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-muted-foreground">
              {grantId
                ? t("plans.dashboard.student.heartBridge.emptyHint", "View the student's memorization map")
                : t(
                    "plans.dashboard.heartBridge.emptyHint",
                    "Map your memorized and mastered pages on your Qur'an Heart"
                  )}
            </p>
          )}
        </Link>
      ) : null}

      {/* 4. Activity Heatmap Group Card */}
      <SurfaceCard
        data-testid="progress-heatmap-card"
        padding="none"
        className="overflow-hidden"
      >
        <header className="flex items-start justify-between gap-2 border-b border-border px-3.5 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-sm font-semibold text-foreground">
              {t("plans.dashboard.heatmap.title", "Study & Habit Calendar")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {tIntl(
                grantId
                  ? "plans.dashboard.student.heatmap.summary"
                  : "plans.dashboard.heatmap.summary",
                {
                  activeDays: heatmap.totalActiveDays,
                  activeDaysFormatted: toLocaleNumeral(heatmap.totalActiveDays, locale),
                }
              )}
            </p>
          </div>
          <span className="hidden flex-none pt-0.5 text-[11px] text-muted-foreground sm:inline">
            {t(
              "plans.dashboard.heatmap.directionHint",
              "Past weeks on left → Current week on right"
            )}
          </span>
        </header>

        {/* Scrollable 52-week lattice */}
        <div className="px-3.5 py-3">
          <div ref={scrollContainerRef} className="overflow-x-auto fq-scroll-nice pb-1.5">
            <div className="w-max flex flex-col gap-1.5 pt-1 pe-8">
              {/* Month labels row */}
              <div className="flex gap-[3px] h-4">
                {displayedWeeks.map((week, idx) => {
                  const prevWeek = idx > 0 ? displayedWeeks[idx - 1] : null;
                  const currentMonth = week.startDate.slice(5, 7);
                  const prevMonth = prevWeek ? prevWeek.startDate.slice(5, 7) : null;
                  const showMonth = idx === 0 || currentMonth !== prevMonth;

                  let monthName = "";
                  if (showMonth) {
                    try {
                      monthName = new Date(`${week.startDate}T00:00:00`).toLocaleDateString(
                        locale === "ar" ? "ar-u-nu-arab" : locale,
                        { month: "short" }
                      );
                    } catch {
                      monthName = "";
                    }
                  }

                  return (
                    <div key={`month-${week.weekIndex}`} className="w-3 flex-none relative">
                      {showMonth ? (
                        <span className="absolute top-0 start-0 text-[11px] font-normal text-muted-foreground whitespace-nowrap pointer-events-none">
                          {idx === 0 && isRtl
                            ? t("plans.dashboard.heatmap.currentMonthNow", "Now")
                            : monthName}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* Heatmap Grid */}
              <div className="flex gap-[3px]">
                {displayedWeeks.map((week) => (
                  <div
                    key={`week-${week.weekIndex}`}
                    className="flex flex-col gap-[3px] flex-none"
                  >
                    {week.days.map((day) => (
                      <HeatmapCell
                        key={day.date}
                        day={day}
                        locale={locale}
                        onSelectTab={onSelectTab}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Heatmap Footer & Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3.5 py-2.5 text-[11px] text-muted-foreground">
          <span>
            {grantId
              ? t(
                  "plans.dashboard.student.heatmap.legendCaption",
                  "Each cell represents a day the student completed one or more wird tasks"
                )
              : t(
                  "plans.dashboard.heatmap.legendCaption",
                  "Each cell represents a day with completed wird tasks"
                )}
          </span>
          <div className="flex items-center gap-1.5">
            <span>{t("plans.dashboard.heatmap.legendLess", "Less")}</span>
            <span className="size-2.5 rounded-[1.5px] bg-foreground/[0.06] dark:bg-foreground/10" />
            <span className="size-2.5 rounded-[1.5px] bg-primary/20 dark:bg-primary/35" />
            <span className="size-2.5 rounded-[1.5px] bg-primary/45 dark:bg-primary/60" />
            <span className="size-2.5 rounded-[1.5px] bg-primary/70 dark:bg-primary/80" />
            <span className="size-2.5 rounded-[1.5px] bg-primary" />
            <span>{t("plans.dashboard.heatmap.legendMore", "More")}</span>
          </div>
        </div>
      </SurfaceCard>
    </div>
  );
};
