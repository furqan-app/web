import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  grantAuthErrorResponse,
  requireGrantPermission,
} from "@/app/api/mushaf/access";
import { createPlanForUser, listPlansForUser } from "@/app/lib/plans/service";
import { getLogger } from "@/lib/fq-logger";

/**
 * GET /api/mushaf/[grantId]/plans — list the student's plan enrollments.
 * Requires `plansView`.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansView");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.get.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  return jsonResponse(await listPlansForUser(auth.grant.owner_user));
}

/**
 * POST /api/mushaf/[grantId]/plans — create a plan for the student.
 * Requires `plansEdit`. Creating a `heart-pulse` plan additionally requires
 * `heartView` since it depends on the student's memorization diagnosis.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.post.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.post.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const body = await request.json().catch(() => null);
  if (body?.template_key === "heart-pulse" && !auth.permissions.heartView) {
    (await getLogger()).warn("mushaf.plans.post.heart_view_forbidden", {
      userId: user.id,
      grantId,
    });
    return grantAuthErrorResponse({ ok: false, reason: "forbidden" });
  }

  return jsonResponse(await createPlanForUser(auth.grant.owner_user, body));
}
