import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { patchPlanForUser } from "@/app/lib/plans/service";

/**
 * PATCH /api/plans/:planId — change enrollment status (pause/resume/complete/
 * abandon) and/or edit an active plan's params (quantities / husun's target
 * juz range, Companion Redesign). Ownership is re-verified server-side; the
 * id in the URL is not a capability. Body: { status? } and/or
 * { params?, target_juz_start?, target_juz_end? } — at least one required.
 * Params editing is a full replace, not a merge, and never touches past
 * PlanProgressEntry rows (history reads the log verbatim, ADR 0030).
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ planId: string }> }
) {
  const params = await context.params;
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const planId = Number(params.planId);
  const body = await request.json().catch(() => null);
  return jsonResponse(await patchPlanForUser(user.id, planId, body));
}
