import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  grantAuthErrorResponse,
  requireGrantPermission,
} from "@/app/api/mushaf/access";
import {
  checkOffProgressForUser,
  getPlanForTargetUser,
  getPlanHistoryForUser,
  uncheckProgressForUser,
} from "@/app/lib/plans/service";
import { getLogger } from "@/lib/fq-logger";

/**
 * GET /api/mushaf/[grantId]/plans/[planId]/progress — read-only progress log
 * for a student's plan. Requires `plansView`.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; planId: string }> }
) {
  const { grantId, planId: rawPlanId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.progress.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansView");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.progress.get.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  return jsonResponse(
    await getPlanHistoryForUser(auth.grant.owner_user, Number(rawPlanId))
  );
}

/**
 * POST /api/mushaf/[grantId]/plans/[planId]/progress — check off a track on a
 * student's plan. Requires `plansEdit`. Checking off `heart-pulse` `hifz` or
 * `motafallit` additionally requires `heartEdit` so `plansEdit` alone cannot
 * mutate `UserSurahPageMemorization`.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; planId: string }> }
) {
  const { grantId, planId: rawPlanId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.progress.post.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.progress.post.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const planId = Number(rawPlanId);
  if (!Number.isInteger(planId)) {
    return jsonResponse({ code: 422, message: "Invalid plan id" });
  }

  const body = await request.json().catch(() => null);
  const existing = await getPlanForTargetUser(planId, auth.grant.owner_user);
  if (
    existing?.template_key === "heart-pulse" &&
    (body?.track_key === "hifz" || body?.track_key === "motafallit") &&
    !auth.permissions.heartEdit
  ) {
    (await getLogger()).warn("mushaf.plans.progress.post.heart_edit_forbidden", {
      userId: user.id,
      grantId,
      planId,
      trackKey: body.track_key,
    });
    return grantAuthErrorResponse({ ok: false, reason: "forbidden" });
  }

  return jsonResponse(
    await checkOffProgressForUser(auth.grant.owner_user, planId, body)
  );
}

/**
 * DELETE /api/mushaf/[grantId]/plans/[planId]/progress — undo a check-off on a
 * student's plan. Requires `plansEdit`.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; planId: string }> }
) {
  const { grantId, planId: rawPlanId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.progress.delete.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.progress.delete.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const body = await request.json().catch(() => null);
  return jsonResponse(
    await uncheckProgressForUser(auth.grant.owner_user, Number(rawPlanId), body)
  );
}
