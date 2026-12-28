import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  grantAuthErrorResponse,
  requireGrantPermission,
} from "@/app/api/mushaf/access";
import { getTodayAssignmentsForUser } from "@/app/lib/plans/service";
import { getLogger } from "@/lib/fq-logger";

/**
 * GET /api/mushaf/[grantId]/plans/today?date=YYYY-MM-DD — derived today
 * assignments for the student's active plans. Requires `plansView`.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.plans.today.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "plansView");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.plans.today.get.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const date = request.nextUrl.searchParams.get("date");
  return jsonResponse(await getTodayAssignmentsForUser(auth.grant.owner_user, date));
}
