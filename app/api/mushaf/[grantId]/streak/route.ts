import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  grantAuthErrorResponse,
  requireGrantPermission,
} from "@/app/api/mushaf/access";
import { getStreakForUser } from "@/app/lib/plans/service";
import { getLogger } from "@/lib/fq-logger";

/**
 * GET /api/mushaf/[grantId]/streak?date=YYYY-MM-DD — current streak + 7-day
 * strip for the student. Requires either `plansView` or `progressView`.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
): Promise<Response> {
  const { grantId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.streak.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id);
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.streak.get.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  if (!auth.permissions.plansView && !auth.permissions.progressView) {
    (await getLogger()).warn("mushaf.streak.get.permission_denied", {
      userId: user.id,
      grantId,
    });
    return grantAuthErrorResponse({ ok: false, reason: "forbidden" });
  }

  const date = request.nextUrl.searchParams.get("date");
  return jsonResponse(await getStreakForUser(auth.grant.owner_user, date));
}
