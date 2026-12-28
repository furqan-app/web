import { appPrisma } from "@/app/utils/db";
import {
  MUSHAF_FIRST_PAGE,
  MUSHAF_LAST_PAGE,
  PLAN_DATE_RE,
  USER_PLAN_STATUSES,
  getEnrollmentTemplate,
  getPlanTemplate,
  resolveTrackUnit,
  type CustomWirdDefinition,
  type PlanUnit,
  type UserPlanParams,
  type UserPlanStatus,
} from "@/app/constants/plans";
import {
  deriveAssignments,
  heartPulseStepRange,
  withNextPreview,
  type ProgressLogEntry,
  type TrackAssignment,
} from "@/app/lib/plans/engine";
import { resolvePlanParams } from "@/app/lib/plans/validate-params";
import {
  resolveCustomPlanEdit,
  resolveCustomPlanEnrollment,
} from "@/app/lib/plans/validate-custom-definition";
import { getPageJuzNumber } from "@/app/lib/plans/resolve-units";
import {
  MUSHAF_FIRST_VERSE,
  MUSHAF_LAST_VERSE,
  pageOfVerse,
} from "@/app/lib/plans/verse-index";
import { isValidCalendarDate } from "@/app/lib/plans/dates";
import {
  deriveAwradDashboard,
  type AwradDashboardData,
  type DashboardInputPlan,
} from "@/app/lib/plans/dashboard";
import {
  deriveStreak,
  type StreakPlanInput,
  type StreakResult,
} from "@/app/lib/plans/streak";
import { isCustomPlanCompleted } from "@/app/lib/plans/custom-plan-completion";
import {
  cancelDedicatedWirdReminder,
  dedicatedRecurrenceForDefinition,
  setDedicatedWirdReminder,
} from "@/app/lib/notifications/wird-reminder";
import { getNotificationDeps } from "@/app/lib/notifications/deps";

export type PlanServiceOptions = {
  skipReminders?: boolean;
};

export type PlanServiceResult<T> =
  | { data: T; code?: undefined; message?: undefined }
  | { data?: undefined; code: number; message: string };

export type UserPlanListItem = {
  id: number;
  name?: string | null;
  template_key: string;
  definition?: CustomWirdDefinition | null;
  params: UserPlanParams;
  start_date: string;
  status: UserPlanStatus;
  has_progress: boolean;
  /**
   * Derived-on-read juz numbers for params.targetStart/targetEnd, for
   * prefilling the params-edit UI — juz is never stored (D3), only computed
   * on demand from the page-canonical value.
   */
  target_juz_start?: number;
  target_juz_end?: number;
};

export type TodayPlanAssignments = {
  planId: number;
  templateKey: string;
  name?: string | null;
  assignments: TrackAssignment[];
};

export type PlanProgressHistoryEntry = {
  id: number;
  track_key: string;
  /** "YYYY-MM-DD" */
  date: string;
  range_start: string;
  range_end: string;
  unit: PlanUnit;
};

const PLAN_HISTORY_LIMIT = 50;

const toDateString = (d: Date) => d.toISOString().slice(0, 10);

const serializePlan = (plan: {
  id: number;
  name?: string | null;
  template_key: string;
  definition?: unknown;
  params: unknown;
  start_date: Date;
  status: string;
  _count?: {
    progress?: number;
  };
}): UserPlanListItem => ({
  id: plan.id,
  name: plan.name ?? null,
  template_key: plan.template_key,
  definition: (plan.definition as CustomWirdDefinition | null) ?? null,
  params: (plan.params ?? {}) as UserPlanParams,
  start_date: toDateString(plan.start_date),
  status: plan.status as UserPlanStatus,
  has_progress: (plan._count?.progress ?? 0) > 0,
});

const withTargetJuz = async (item: UserPlanListItem): Promise<UserPlanListItem> => {
  const { targetStart, targetEnd } = item.params;
  if (targetStart === undefined || targetEnd === undefined) return item;
  const template = getEnrollmentTemplate(item);
  const cursorAdvanceTrackKey = template?.tracks.find((t) => t.rule.kind === "cursor_advance")?.key;
  const isVerseUnit =
    template !== null &&
    cursorAdvanceTrackKey !== undefined &&
    resolveTrackUnit(template, item.params, cursorAdvanceTrackKey) === "verse";
  const startPage = isVerseUnit ? pageOfVerse(targetStart) : targetStart;
  const endPage = isVerseUnit ? pageOfVerse(targetEnd) : targetEnd;
  const [juzStart, juzEnd] = await Promise.all([
    getPageJuzNumber(startPage),
    getPageJuzNumber(endPage),
  ]);
  if (juzStart === null || juzEnd === null) return item;
  return { ...item, target_juz_start: juzStart, target_juz_end: juzEnd };
};

async function cancelDedicatedIfLeavingActive(
  userId: number,
  planId: number,
  newStatus?: UserPlanStatus
): Promise<void> {
  if (newStatus !== undefined && newStatus !== "active") {
    try {
      const deps = await getNotificationDeps();
      await cancelDedicatedWirdReminder(userId, planId, deps.store);
    } catch (err) {
      console.error(
        `Failed to cancel dedicated wird reminder for user ${userId}, plan ${planId}:`,
        err
      );
    }
  }
}

async function rederiveDedicatedIfCadenceChanged(
  userId: number,
  planId: number,
  oldDefinition: unknown,
  newDefinition: CustomWirdDefinition
): Promise<void> {
  try {
    const before = dedicatedRecurrenceForDefinition(oldDefinition);
    const after = dedicatedRecurrenceForDefinition(newDefinition);
    if (before.recurrence === after.recurrence && before.weekday === after.weekday) {
      return;
    }
    const deps = await getNotificationDeps();
    const row = await deps.store.getScheduledReminderByDedupeKey(
      `plans.daily_reminder:${userId}:plan:${planId}`
    );
    if (!row || row.status !== "pending") return;
    const payload = row.payload as { time?: string } | null;
    await setDedicatedWirdReminder(
      {
        userId,
        planId,
        time: payload?.time ?? "20:00",
        timezone: row.timezone ?? "UTC",
        locale: row.locale ?? "ar",
        ...after,
      },
      deps.store,
      deps.clock
    );
  } catch (err) {
    console.error(
      `Failed to re-derive dedicated wird reminder for user ${userId}, plan ${planId}:`,
      err
    );
  }
}

/**
 * Fetch a plan owned by `targetUserId` (or `null` if missing or owned by
 * another user). Used by grant routes to inspect `plan.template_key` before
 * enforcing cross-domain Heart Pulse permissions.
 */
export async function getPlanForTargetUser(planId: number, targetUserId: number) {
  const plan = await appPrisma.userPlan.findUnique({ where: { id: planId } });
  if (!plan || plan.user_id !== targetUserId) return null;
  return plan;
}

export async function listPlansForUser(
  targetUserId: number
): Promise<PlanServiceResult<UserPlanListItem[]>> {
  const plans = await appPrisma.userPlan.findMany({
    where: { user_id: targetUserId },
    include: { _count: { select: { progress: true } } },
    orderBy: { created_at: "desc" },
  });

  const data = await Promise.all(plans.map(serializePlan).map(withTargetJuz));
  return { data };
}

export async function createPlanForUser(
  targetUserId: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
): Promise<PlanServiceResult<UserPlanListItem>> {
  if (!body?.template_key) {
    return { code: 422, message: "Missing template_key" };
  }

  if (body.template_key === "custom") {
    const resolved = await resolveCustomPlanEnrollment(body);
    if ("error" in resolved) {
      return { code: 422, message: resolved.error };
    }
    const plan = await appPrisma.userPlan.create({
      data: {
        user_id: targetUserId,
        name: resolved.name,
        template_key: "custom",
        definition: resolved.definition as object,
        params: resolved.params as object,
        start_date: new Date(`${resolved.startDate}T00:00:00Z`),
      },
    });
    return { data: serializePlan(plan) };
  }

  const template = getPlanTemplate(body.template_key);
  if (!template) {
    return { code: 422, message: "Unknown template_key" };
  }

  if (body.start_date && !PLAN_DATE_RE.test(body.start_date)) {
    return { code: 422, message: "Invalid start_date" };
  }

  const bodyParams: UserPlanParams = body.params ?? {};
  if (bodyParams.endDate && !PLAN_DATE_RE.test(bodyParams.endDate)) {
    return { code: 422, message: "Invalid params.endDate" };
  }
  if (template.missedDayPolicy === "calendar" && !bodyParams.endDate) {
    return {
      code: 422,
      message: "This template requires params.endDate",
    };
  }

  const resolved = await resolvePlanParams(body, template);
  if ("error" in resolved) {
    return { code: 422, message: resolved.error };
  }
  const params = resolved.params;

  const startDate = body.start_date ?? toDateString(new Date());

  const plan = await appPrisma.userPlan.create({
    data: {
      user_id: targetUserId,
      name: body.name ?? (template.key === "heart-pulse" ? "Heart Pulse" : null),
      template_key: template.key,
      params: params as object,
      start_date: new Date(`${startDate}T00:00:00Z`),
    },
  });

  return { data: serializePlan(plan) };
}

export async function getTodayAssignmentsForUser(
  targetUserId: number,
  date: string | null
): Promise<PlanServiceResult<TodayPlanAssignments[]>> {
  if (!date || !PLAN_DATE_RE.test(date)) {
    return { code: 422, message: "Missing or invalid date" };
  }

  const plans = await appPrisma.userPlan.findMany({
    where: { user_id: targetUserId, status: "active" },
    include: { progress: true },
    orderBy: { created_at: "asc" },
  });

  const data: TodayPlanAssignments[] = [];

  for (const plan of plans) {
    const template = getEnrollmentTemplate(plan);
    // An enrollment referencing a template this build no longer ships is
    // skipped, not an error — templates are code (ADR 0030).
    if (!template) continue;

    const entries: ProgressLogEntry[] = plan.progress.map((entry) => ({
      track_key: entry.track_key,
      date: entry.date.toISOString().slice(0, 10),
      range_start: entry.range_start,
      range_end: entry.range_end,
    }));

    const params = (plan.params ?? {}) as UserPlanParams;
    const assignments = deriveAssignments(template, params, entries, date);
    if (assignments.length === 0 && plan.template_key === "custom") continue;

    data.push({
      planId: plan.id,
      templateKey: plan.template_key,
      name: plan.name,
      assignments: withNextPreview(template, params, entries, date, assignments),
    });
  }

  return { data };
}

export async function getDashboardForUser(
  targetUserId: number,
  date: string | null
): Promise<PlanServiceResult<AwradDashboardData>> {
  if (!date || !isValidCalendarDate(date)) {
    return { code: 422, message: "Missing or invalid date" };
  }

  const plans = await appPrisma.userPlan.findMany({
    where: { user_id: targetUserId },
    include: { progress: true },
    orderBy: { start_date: "asc" },
  });

  const dashboardInputs: DashboardInputPlan[] = [];
  for (const plan of plans) {
    const template = getEnrollmentTemplate(plan);
    if (!template) continue;

    dashboardInputs.push({
      id: plan.id,
      startDate: toDateString(plan.start_date),
      status: plan.status as DashboardInputPlan["status"],
      template,
      params: (plan.params ?? {}) as UserPlanParams,
      entries: plan.progress.map((entry) => ({
        track_key: entry.track_key,
        date: toDateString(entry.date),
        unit: entry.unit ?? "page",
        range_start: entry.range_start,
        range_end: entry.range_end,
      })),
    });
  }

  const data: AwradDashboardData = deriveAwradDashboard(dashboardInputs, date);
  return { data };
}

export async function getStreakForUser(
  targetUserId: number,
  date: string | null
): Promise<PlanServiceResult<StreakResult>> {
  if (!date || !PLAN_DATE_RE.test(date)) {
    return { code: 422, message: "Missing or invalid date" };
  }

  const plans = await appPrisma.userPlan.findMany({
    where: { user_id: targetUserId, status: "active" },
    include: { progress: true },
  });

  const inputs: StreakPlanInput[] = [];
  for (const plan of plans) {
    const template = getEnrollmentTemplate(plan);
    if (!template) continue;

    const entries: ProgressLogEntry[] = plan.progress.map((entry) => ({
      track_key: entry.track_key,
      date: toDateString(entry.date),
      range_start: entry.range_start,
      range_end: entry.range_end,
    }));

    inputs.push({
      startDate: toDateString(plan.start_date),
      template,
      params: (plan.params ?? {}) as UserPlanParams,
      entries,
    });
  }

  const data: StreakResult = deriveStreak(inputs, date);
  return { data };
}

export async function patchPlanForUser(
  targetUserId: number,
  planId: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any,
  options: PlanServiceOptions = {}
): Promise<PlanServiceResult<UserPlanListItem | { id: number; status: string; params: unknown }>> {
  if (!Number.isInteger(planId)) {
    return { code: 422, message: "Invalid plan id" };
  }

  const status = body?.status as UserPlanStatus | undefined;
  const hasParamsEdit =
    body?.params !== undefined ||
    body?.target_juz_start !== undefined ||
    body?.target_juz_end !== undefined;
  const hasCustomEdit =
    body?.name !== undefined ||
    body?.cadence !== undefined ||
    body?.range !== undefined;

  if (status === undefined && !hasParamsEdit && !hasCustomEdit) {
    return { code: 422, message: "Nothing to update" };
  }
  if (status !== undefined && !USER_PLAN_STATUSES.includes(status)) {
    return { code: 422, message: "Invalid status" };
  }

  const plan = await getPlanForTargetUser(planId, targetUserId);
  if (!plan) {
    return { code: 404, message: "Plan not found" };
  }

  if (plan.template_key === "custom") {
    if (hasParamsEdit) {
      return {
        code: 422,
        message: "Custom wirds edit cadence/range, not params",
      };
    }

    const progressCount = await appPrisma.planProgressEntry.count({
      where: { user_plan_id: planId },
    });
    const resolved = await resolveCustomPlanEdit(body ?? {}, plan, progressCount);
    if ("error" in resolved) {
      return { code: 422, message: resolved.error };
    }

    const data: {
      status?: UserPlanStatus;
      name?: string | null;
      definition?: object;
      params?: object;
    } = {};
    if (resolved.status !== undefined) data.status = resolved.status;
    if (resolved.name !== undefined) data.name = resolved.name;
    if (resolved.definition !== undefined) data.definition = resolved.definition as object;
    if (resolved.params !== undefined) data.params = resolved.params as object;

    const updated = await appPrisma.userPlan.update({
      where: { id: planId },
      data,
      include: { _count: { select: { progress: true } } },
    });

    if (!options.skipReminders) {
      await cancelDedicatedIfLeavingActive(targetUserId, planId, data.status);

      if (resolved.definition !== undefined && updated.status === "active") {
        await rederiveDedicatedIfCadenceChanged(
          targetUserId,
          planId,
          plan.definition,
          resolved.definition
        );
      }
    }

    return { data: serializePlan(updated) };
  }

  if (body?.cadence !== undefined || body?.range !== undefined) {
    return {
      code: 422,
      message: "cadence/range apply only to custom wirds",
    };
  }

  const data: { status?: UserPlanStatus; name?: string | null; params?: object } = {};
  if (status !== undefined) data.status = status;
  if (body?.name !== undefined) {
    data.name = typeof body.name === "string" ? body.name.trim() || null : null;
  }

  if (hasParamsEdit) {
    const template = getEnrollmentTemplate(plan);
    if (!template) {
      return { code: 422, message: "Unknown template_key" };
    }
    const existingTrackUnits =
      (plan.params as { trackUnits?: Record<string, PlanUnit> } | null)?.trackUnits ?? {};
    const resolved = await resolvePlanParams(body ?? {}, template, existingTrackUnits);
    if ("error" in resolved) {
      return { code: 422, message: resolved.error };
    }
    if (plan.template_key === "heart-pulse") {
      const counts = await appPrisma.planProgressEntry.groupBy({
        by: ["track_key"],
        where: { user_plan_id: planId, track_key: { in: ["hifz", "motafallit"] } },
        _count: { id: true },
      });
      const baseline: Record<string, number> = {};
      for (const row of counts) {
        baseline[row.track_key] = row._count.id;
      }
      resolved.params.queueBaseline = baseline;
    }
    data.params = resolved.params as object;
  }

  const updated = await appPrisma.userPlan.update({
    where: { id: planId },
    data,
  });

  if (!options.skipReminders) {
    await cancelDedicatedIfLeavingActive(targetUserId, planId, data.status);
  }

  return {
    data: {
      id: updated.id,
      status: updated.status,
      params: updated.params,
    },
  };
}

export async function getPlanHistoryForUser(
  targetUserId: number,
  planId: number
): Promise<PlanServiceResult<PlanProgressHistoryEntry[]>> {
  if (!Number.isInteger(planId)) {
    return { code: 422, message: "Invalid plan id" };
  }

  const plan = await getPlanForTargetUser(planId, targetUserId);
  if (!plan) {
    return { code: 404, message: "Plan not found" };
  }

  const entries = await appPrisma.planProgressEntry.findMany({
    where: { user_plan_id: planId },
    orderBy: { date: "desc" },
    take: PLAN_HISTORY_LIMIT,
  });

  const data: PlanProgressHistoryEntry[] = entries.map((entry) => ({
    id: entry.id,
    track_key: entry.track_key,
    date: entry.date.toISOString().slice(0, 10),
    range_start: entry.range_start,
    range_end: entry.range_end,
    unit: (entry.unit as PlanUnit | undefined) ?? "page",
  }));

  return { data };
}

export async function checkOffProgressForUser(
  targetUserId: number,
  planId: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
): Promise<
  PlanServiceResult<{
    id: number;
    track_key: string;
    date: string;
    range_start: string;
    range_end: string;
  }>
> {
  if (!Number.isInteger(planId)) {
    return { code: 422, message: "Invalid plan id" };
  }

  const { track_key, date, range_start, range_end } = body ?? {};

  if (!track_key || !date || range_start === undefined || range_end === undefined) {
    return { code: 422, message: "Missing required fields" };
  }
  if (!PLAN_DATE_RE.test(date)) {
    return { code: 422, message: "Invalid date" };
  }

  const start = Number(range_start);
  const end = Number(range_end);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
    return { code: 422, message: "Invalid range" };
  }

  const plan = await getPlanForTargetUser(planId, targetUserId);
  if (!plan) {
    return { code: 404, message: "Plan not found" };
  }
  if (plan.status !== "active") {
    return { code: 422, message: "Plan is not active" };
  }

  const template = getEnrollmentTemplate(plan);
  if (!template || !template.tracks.some((t) => t.key === track_key)) {
    return { code: 422, message: "Unknown track for this plan" };
  }

  const unit: PlanUnit = resolveTrackUnit(
    template,
    (plan.params as UserPlanParams | null) ?? {},
    track_key
  );
  const rangeMin = unit === "page" ? MUSHAF_FIRST_PAGE : MUSHAF_FIRST_VERSE;
  const rangeMax = unit === "page" ? MUSHAF_LAST_PAGE : MUSHAF_LAST_VERSE;
  if (start < rangeMin || end > rangeMax) {
    return { code: 422, message: "Invalid range" };
  }

  const entry = await appPrisma.$transaction(async (tx) => {
    const upserted = await tx.planProgressEntry.upsert({
      where: {
        user_plan_id_track_key_date: {
          user_plan_id: planId,
          track_key,
          date: new Date(`${date}T00:00:00Z`),
        },
      },
      update: { range_start: String(start), range_end: String(end), unit },
      create: {
        user_plan_id: planId,
        track_key,
        date: new Date(`${date}T00:00:00Z`),
        range_start: String(start),
        range_end: String(end),
        unit,
      },
    });

    if (plan.template_key === "custom" && plan.definition) {
      const completed = await isCustomPlanCompleted(
        planId,
        plan.definition as CustomWirdDefinition,
        tx
      );
      if (completed) {
        await tx.userPlan.update({
          where: { id: planId },
          data: { status: "completed" },
        });
      }
    }

    // Heart-Pulse memorization sync (ADR 0078, #652)
    if (
      plan.template_key === "heart-pulse" &&
      (track_key === "hifz" || track_key === "motafallit")
    ) {
      const paramsObj = (plan.params as UserPlanParams) || {};
      const queue = track_key === "hifz" ? paramsObj.targetQueue : paramsObj.slippingQueue;
      if (queue && Array.isArray(queue) && queue.length > 0) {
        const defaultQty = track_key === "motafallit" ? 2 : 1;
        const rawQty =
          typeof paramsObj.quantities?.[track_key] === "number"
            ? (paramsObj.quantities[track_key] as number)
            : defaultQty;
        const qty = Math.max(0.5, rawQty);
        const baseline = Math.max(0, paramsObj.queueBaseline?.[track_key] ?? 0);
        const totalCount = await tx.planProgressEntry.count({
          where: { user_plan_id: planId, track_key },
        });
        const effectiveAfter = Math.max(0, totalCount - baseline);

        if (effectiveAfter > 0) {
          const { startIndex, endIndex } = heartPulseStepRange(effectiveAfter, qty);
          const itemsToUpdate = endIndex > startIndex ? queue.slice(startIndex, endIndex) : [];

          for (const item of itemsToUpdate) {
            await tx.userSurahPageMemorization.upsert({
              where: {
                user_id_chapter_id_page_number: {
                  user_id: targetUserId,
                  chapter_id: item.chapterId,
                  page_number: item.pageNumber,
                },
              },
              update: { status: "mastered" },
              create: {
                user_id: targetUserId,
                chapter_id: item.chapterId,
                page_number: item.pageNumber,
                status: "mastered",
              },
            });
          }
        }
      }
    }

    return upserted;
  });

  return {
    data: {
      id: entry.id,
      track_key: entry.track_key,
      date,
      range_start: entry.range_start,
      range_end: entry.range_end,
    },
  };
}

export async function uncheckProgressForUser(
  targetUserId: number,
  planId: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
): Promise<PlanServiceResult<{ track_key: string; date: string }>> {
  if (!Number.isInteger(planId)) {
    return { code: 422, message: "Invalid plan id" };
  }

  const { track_key, date } = body ?? {};

  if (!track_key || !date) {
    return { code: 422, message: "Missing required fields" };
  }
  if (!PLAN_DATE_RE.test(date)) {
    return { code: 422, message: "Invalid date" };
  }

  const plan = await getPlanForTargetUser(planId, targetUserId);
  if (!plan) {
    return { code: 404, message: "Plan not found" };
  }
  if (
    plan.status !== "active" &&
    !(plan.status === "completed" && plan.template_key === "custom")
  ) {
    return { code: 422, message: "Plan is not active" };
  }

  const template = getEnrollmentTemplate(plan);
  if (!template || !template.tracks.some((t) => t.key === track_key)) {
    return { code: 422, message: "Unknown track for this plan" };
  }

  await appPrisma.$transaction(async (tx) => {
    await tx.planProgressEntry.deleteMany({
      where: {
        user_plan_id: planId,
        track_key,
        date: new Date(`${date}T00:00:00Z`),
      },
    });

    if (plan.status === "completed" && plan.template_key === "custom" && plan.definition) {
      const stillCompleted = await isCustomPlanCompleted(
        planId,
        plan.definition as CustomWirdDefinition,
        tx
      );
      if (!stillCompleted) {
        await tx.userPlan.update({
          where: { id: planId },
          data: { status: "active" },
        });
      }
    }
  });

  return { data: { track_key, date } };
}
