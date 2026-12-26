import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import {
  MUSHAF_FIRST_PAGE,
  MUSHAF_LAST_PAGE,
  PLAN_DATE_RE,
  getEnrollmentTemplate,
  resolveTrackUnit,
  type CustomWirdDefinition,
  type PlanUnit,
  type UserPlanParams,
} from "@/app/constants/plans";
import { MUSHAF_FIRST_VERSE, MUSHAF_LAST_VERSE } from "@/app/lib/plans/verse-index";
import { isCustomPlanCompleted } from "@/app/lib/plans/custom-plan-completion";
import { heartPulseStepRange } from "@/app/lib/plans/engine";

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

/**
 * GET /api/plans/:planId/progress — the plan's progress log, most recent
 * first, capped at 50 entries. Read-only view of what was actually done —
 * never recomputed with current template params (ADR 0030).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ planId: string }> }
) {
  const params = await context.params;
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const planId = Number(params.planId);
  if (!Number.isInteger(planId)) {
    return jsonResponse({ code: 422, message: "Invalid plan id" });
  }

  const plan = await appPrisma.userPlan.findUnique({ where: { id: planId } });
  if (!plan || plan.user_id !== user.id) {
    return jsonResponse({ code: 404, message: "Plan not found" });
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

  return jsonResponse({ data });
}

/**
 * POST /api/plans/:planId/progress — manual check-off (D5) for one track on
 * one local date. Body: { track_key, date, range_start, range_end } with an
 * inclusive range in the enrollment's own unit (page or verse, ADR 0038).
 * One entry per (plan, track, day) — re-checking the same day updates the
 * range in place; history is otherwise append-only.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ planId: string }> }
) {
  const params = await context.params;
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const planId = Number(params.planId);
  if (!Number.isInteger(planId)) {
    return jsonResponse({ code: 422, message: "Invalid plan id" });
  }

  const body = await request.json().catch(() => null);
  const { track_key, date, range_start, range_end } = body ?? {};

  if (!track_key || !date || range_start === undefined || range_end === undefined) {
    return jsonResponse({ code: 422, message: "Missing required fields" });
  }
  if (!PLAN_DATE_RE.test(date)) {
    return jsonResponse({ code: 422, message: "Invalid date" });
  }

  const start = Number(range_start);
  const end = Number(range_end);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
    return jsonResponse({ code: 422, message: "Invalid range" });
  }

  const plan = await appPrisma.userPlan.findUnique({ where: { id: planId } });
  if (!plan || plan.user_id !== user.id) {
    return jsonResponse({ code: 404, message: "Plan not found" });
  }
  if (plan.status !== "active") {
    return jsonResponse({ code: 422, message: "Plan is not active" });
  }

  const template = getEnrollmentTemplate(plan);
  if (!template || !template.tracks.some((t) => t.key === track_key)) {
    return jsonResponse({ code: 422, message: "Unknown track for this plan" });
  }

  // The valid bound depends on this track's own resolved unit (ADR 0038,
  // per-track) — a verse-unit track's ranges legitimately exceed
  // MUSHAF_LAST_PAGE, and two tracks in the same plan can disagree.
  const unit: PlanUnit = resolveTrackUnit(
    template,
    (plan.params as UserPlanParams | null) ?? {},
    track_key
  );
  const rangeMin = unit === "page" ? MUSHAF_FIRST_PAGE : MUSHAF_FIRST_VERSE;
  const rangeMax = unit === "page" ? MUSHAF_LAST_PAGE : MUSHAF_LAST_VERSE;
  if (start < rangeMin || end > rangeMax) {
    return jsonResponse({ code: 422, message: "Invalid range" });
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
                  user_id: user.id,
                  chapter_id: item.chapterId,
                  page_number: item.pageNumber,
                },
              },
              update: { status: "mastered" },
              create: {
                user_id: user.id,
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

  return jsonResponse({
    data: {
      id: entry.id,
      track_key: entry.track_key,
      date,
      range_start: entry.range_start,
      range_end: entry.range_end,
    },
  });
}

/**
 * DELETE /api/plans/:planId/progress — undo a check-off (Companion Redesign):
 * removes the one upserted entry for { track_key, date }. Same ownership/
 * active-plan/known-track checks as POST; no server-side "must be today"
 * restriction — POST already trusts the client-supplied date, and the UI is
 * what scopes this to today's own row (past-day history has no undo control).
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ planId: string }> }
) {
  const params = await context.params;
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const planId = Number(params.planId);
  if (!Number.isInteger(planId)) {
    return jsonResponse({ code: 422, message: "Invalid plan id" });
  }

  const body = await request.json().catch(() => null);
  const { track_key, date } = body ?? {};

  if (!track_key || !date) {
    return jsonResponse({ code: 422, message: "Missing required fields" });
  }
  if (!PLAN_DATE_RE.test(date)) {
    return jsonResponse({ code: 422, message: "Invalid date" });
  }

  const plan = await appPrisma.userPlan.findUnique({ where: { id: planId } });
  if (!plan || plan.user_id !== user.id) {
    return jsonResponse({ code: 404, message: "Plan not found" });
  }
  if (
    plan.status !== "active" &&
    !(plan.status === "completed" && plan.template_key === "custom")
  ) {
    return jsonResponse({ code: 422, message: "Plan is not active" });
  }

  const template = getEnrollmentTemplate(plan);
  if (!template || !template.tracks.some((t) => t.key === track_key)) {
    return jsonResponse({ code: 422, message: "Unknown track for this plan" });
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

  return jsonResponse({ data: { track_key, date } });
}
