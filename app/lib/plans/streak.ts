/**
 * Streak / week-strip derivation (Companion redesign, docs/plans/daily-awrad-ui.md).
 *
 * Pure functions — no DB, no clock. Mirrors engine.ts's derivation-not-storage
 * philosophy (ADR 0030): streak and the week strip are recomputed at read time
 * from the same (template, params, progress log) inputs deriveAssignments
 * already uses, just replayed against past dates.
 *
 * Only currently-active plans count, each contributing from its own
 * start_date onward — pause/resume history isn't timestamped anywhere, so it
 * can't be reconstructed (accepted limitation, see the plan).
 */

import { deriveAssignments, type ProgressLogEntry } from "@/app/lib/plans/engine";
import { addDays } from "@/app/lib/plans/dates";
import {
  PLAN_ACTIVITIES,
  type PlanActivity,
  type PlanTemplate,
  type UserPlanParams,
} from "@/app/constants/plans";

export type StreakPlanInput = {
  startDate: string; // "YYYY-MM-DD"
  template: PlanTemplate;
  params: UserPlanParams;
  entries: ProgressLogEntry[];
};

export type DayStatus = "done" | "missed" | "none";

export type ActivityStreakResult = {
  streakLength: number;
  /** Personal best consecutive streak within the lookback window. */
  longestStreak: number;
  /** Whether the user completed an assignment for this activity on client 'today'. */
  completedToday: boolean;
  /** Earliest start date across active plans containing this activity ("YYYY-MM-DD" | null). */
  startDate: string | null;
  /** Total active days for this activity in the last 365 days. */
  activeDaysCount: number;
  /** 7 day statuses, oldest first, always ending at `today`. */
  week: DayStatus[];
};

const MAX_LOOKBACK_DAYS = 400;

/**
 * "done" — something was due (across all started plans) and every bit of it
 * was checked off. "missed" — something was due and wasn't. "none" — no plan
 * had started yet, or nothing was left to do; doesn't break the streak
 * *count*, but must never be painted as "done" in the UI (rendering it green
 * reads as a false claim of having actually done something that day).
 */

const computeLongestStreak = (
  scanStart: string,
  today: string,
  getStatus: (date: string) => DayStatus
): number => {
  let longest = 0;
  let currentRun = 0;
  let pendingNone = 0;
  let runHasDone = false;

  let cursor = scanStart;
  while (cursor <= today) {
    const status = getStatus(cursor);
    if (status === "done") {
      if (runHasDone) {
        currentRun += pendingNone + 1;
        pendingNone = 0;
      } else {
        currentRun = 1;
        pendingNone = 0;
        runHasDone = true;
      }
      if (currentRun > longest) {
        longest = currentRun;
      }
    } else if (status === "none") {
      if (runHasDone) {
        pendingNone += 1;
      }
    } else {
      currentRun = 0;
      pendingNone = 0;
      runHasDone = false;
    }
    cursor = addDays(cursor, 1);
  }

  return longest;
};

const dayStatus = (plans: StreakPlanInput[], date: string): DayStatus => {
  let anyAssignment = false;
  for (const plan of plans) {
    if (date < plan.startDate) continue;
    // Only entries up to and including `date` may influence that day's
    // derivation — deriveAssignments doesn't filter by date itself (it's only
    // ever called with "today" in the live app, where future entries can't
    // exist), so replaying past days here must filter explicitly or a later
    // day's progress would leak backward into an earlier day's assignment.
    const entriesUpToDate = plan.entries.filter((e) => e.date <= date);
    const assignments = deriveAssignments(plan.template, plan.params, entriesUpToDate, date);
    if (assignments.length > 0) {
      anyAssignment = true;
      if (!assignments.every((a) => a.completed)) return "missed";
    }
  }
  return anyAssignment ? "done" : "none";
};

const continuesStreak = (status: DayStatus) => status !== "missed";

export type StreakResult = {
  /** Consecutive non-"missed" days walking backward from `today`. */
  streakLength: number;
  /** Personal best consecutive streak within the lookback window. */
  longestStreak: number;
  /** 7 day statuses, oldest first, always ending at `today`. */
  week: DayStatus[];
};

export const deriveStreak = (plans: StreakPlanInput[], today: string): StreakResult => {
  const earliestStart = plans.reduce<string | null>(
    (min, p) => (min === null || p.startDate < min ? p.startDate : min),
    null
  );

  const statusCache = new Map<string, DayStatus>();
  const getDayStatus = (date: string): DayStatus => {
    const cached = statusCache.get(date);
    if (cached !== undefined) return cached;
    const computed = dayStatus(plans, date);
    statusCache.set(date, computed);
    return computed;
  };

  let streakLength = 0;
  if (earliestStart !== null) {
    // Today not being done yet doesn't retroactively break an existing
    // streak — the walk starts from yesterday in that case. Any earlier
    // "missed" day still stops the walk as normal.
    let cursor = continuesStreak(getDayStatus(today)) ? today : addDays(today, -1);
    while (cursor >= earliestStart && streakLength < MAX_LOOKBACK_DAYS) {
      const status = getDayStatus(cursor);
      if (!continuesStreak(status)) break;
      streakLength += 1;
      cursor = addDays(cursor, -1);
    }
  }

  let minEntryDate: string | null = null;
  for (const plan of plans) {
    for (const e of plan.entries) {
      if (e.date >= plan.startDate && e.date <= today) {
        if (minEntryDate === null || e.date < minEntryDate) {
          minEntryDate = e.date;
        }
      }
    }
  }

  let longestStreak = 0;
  if (earliestStart !== null && minEntryDate !== null) {
    const lookbackStart = addDays(today, -(MAX_LOOKBACK_DAYS - 1));
    let scanStart = earliestStart > lookbackStart ? earliestStart : lookbackStart;
    if (minEntryDate > scanStart) scanStart = minEntryDate;
    longestStreak = computeLongestStreak(scanStart, today, getDayStatus);
  }

  const week: DayStatus[] = [];
  for (let i = 6; i >= 0; i--) {
    week.push(getDayStatus(addDays(today, -i)));
  }

  return { streakLength, longestStreak, week };
};

/**
 * Derives per-activity streaks grouped by PlanActivity ("read" | "listen" | "memorize" | "review").
 *
 * Rule (D3): A day counts toward an activity's streak when at least one assignment
 * belonging to that activity was completed on that local date.
 */
export const deriveActivityStreaks = (
  plans: StreakPlanInput[],
  today: string
): Record<PlanActivity, ActivityStreakResult> => {
  const emptyWeek = (): DayStatus[] => ["none", "none", "none", "none", "none", "none", "none"];
  const result: Record<PlanActivity, ActivityStreakResult> = {
    read: { streakLength: 0, longestStreak: 0, completedToday: false, startDate: null, activeDaysCount: 0, week: emptyWeek() },
    listen: { streakLength: 0, longestStreak: 0, completedToday: false, startDate: null, activeDaysCount: 0, week: emptyWeek() },
    memorize: { streakLength: 0, longestStreak: 0, completedToday: false, startDate: null, activeDaysCount: 0, week: emptyWeek() },
    review: { streakLength: 0, longestStreak: 0, completedToday: false, startDate: null, activeDaysCount: 0, week: emptyWeek() },
  };

  const minDay365 = addDays(today, -364);
  const lookbackStart = addDays(today, -(MAX_LOOKBACK_DAYS - 1));

  for (const act of PLAN_ACTIVITIES) {
    const activityPlans = plans
      .map((plan) => ({
        plan,
        trackKeys: new Set(
          plan.template.tracks.filter((t) => t.activity === act).map((t) => t.key)
        ),
      }))
      .filter((item) => item.trackKeys.size > 0);

    if (activityPlans.length === 0) continue;

    const earliestStart = activityPlans.reduce<string | null>(
      (min, item) => (min === null || item.plan.startDate < min ? item.plan.startDate : min),
      null
    );

    if (!earliestStart) continue;

    const statusCache = new Map<string, DayStatus>();
    const activityDayStatus = (date: string): DayStatus => {
      const cached = statusCache.get(date);
      if (cached !== undefined) return cached;
      let anyAssignment = false;
      let anyCompleted = false;
      for (const { plan, trackKeys } of activityPlans) {
        if (date < plan.startDate) continue;
        const entriesUpToDate = plan.entries.filter((e) => e.date <= date);
        const assignments = deriveAssignments(plan.template, plan.params, entriesUpToDate, date);
        const actAssignments = assignments.filter((a) => trackKeys.has(a.trackKey));
        if (actAssignments.length > 0) {
          anyAssignment = true;
          if (actAssignments.some((a) => a.completed)) {
            anyCompleted = true;
            break;
          }
        }
      }
      const computed: DayStatus = !anyAssignment
        ? "none"
        : anyCompleted
          ? "done"
          : "missed";
      statusCache.set(date, computed);
      return computed;
    };

    const todayStatus = activityDayStatus(today);
    const completedToday = todayStatus === "done";

    // Compute active days in the rolling 365-day window and earliest entry in lookback window
    const activeDates = new Set<string>();
    let minEntryDate: string | null = null;
    for (const { plan, trackKeys } of activityPlans) {
      for (const e of plan.entries) {
        if (trackKeys.has(e.track_key) && e.date >= plan.startDate && e.date <= today) {
          if (e.date >= minDay365) {
            activeDates.add(e.date);
          }
          if (e.date >= lookbackStart && (minEntryDate === null || e.date < minEntryDate)) {
            minEntryDate = e.date;
          }
        }
      }
    }

    let streakLength = 0;
    let hasDone = false;
    if (activeDates.size > 0) {
      let count = 0;
      let cursor = continuesStreak(todayStatus) ? today : addDays(today, -1);
      while (cursor >= earliestStart && count < MAX_LOOKBACK_DAYS) {
        const status = activityDayStatus(cursor);
        if (!continuesStreak(status)) break;
        if (status === "done") hasDone = true;
        count += 1;
        cursor = addDays(cursor, -1);
      }
      if (hasDone) {
        streakLength = count;
      }
    }

    let longestStreak = 0;
    if (minEntryDate !== null) {
      let scanStart = earliestStart > lookbackStart ? earliestStart : lookbackStart;
      if (minEntryDate > scanStart) scanStart = minEntryDate;
      longestStreak = computeLongestStreak(scanStart, today, activityDayStatus);
    }

    const week: DayStatus[] = [];
    for (let i = 6; i >= 0; i--) {
      week.push(activityDayStatus(addDays(today, -i)));
    }

    result[act] = {
      streakLength,
      longestStreak,
      completedToday,
      startDate: earliestStart,
      activeDaysCount: activeDates.size,
      week,
    };
  }

  return result;
};

