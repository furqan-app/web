import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  checkOffProgressForUser,
  getPlanHistoryForUser,
  uncheckProgressForUser,
  type PlanProgressHistoryEntry,
} from "@/app/lib/plans/service";

export type { PlanProgressHistoryEntry };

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

  return jsonResponse(await getPlanHistoryForUser(user.id, Number(params.planId)));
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

  const body = await request.json().catch(() => null);
  return jsonResponse(
    await checkOffProgressForUser(user.id, Number(params.planId), body)
  );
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

  const body = await request.json().catch(() => null);
  return jsonResponse(
    await uncheckProgressForUser(user.id, Number(params.planId), body)
  );
}
