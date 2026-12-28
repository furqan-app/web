import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  grantAuthErrorResponse,
  requireGrantPermission,
} from "@/app/api/mushaf/access";
import { getPlanForTargetUser, patchPlanForUser } from "@/app/lib/plans/service";
import { getLogger } from "@/lib/fq-logger";

/**
 * PATCH /api/mushaf/[grantId]/plans/[planId] — edit a student's plan or
 * change its status. Requires `plansEdit`. Never touches the viewer's or
 * student's reminders (`skipReminders: true`). Editing a `heart-pulse` plan
 * additionally requires `heartView`.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; planId: string }> }
) {
  const { grantId, planId: rawPlanId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.patch.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.patch.forbidden", {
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

  const existing = await getPlanForTargetUser(planId, auth.grant.owner_user);
  if (existing?.template_key === "heart-pulse" && !auth.permissions.heartView) {
    (await getLogger()).warn("mushaf.plans.patch.heart_view_forbidden", {
      userId: user.id,
      grantId,
      planId,
    });
    return grantAuthErrorResponse({ ok: false, reason: "forbidden" });
  }

  const body = await request.json().catch(() => null);
  return jsonResponse(
    await patchPlanForUser(auth.grant.owner_user, planId, body, {
      skipReminders: true,
    })
  );
}
