import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  requireGrantPermission,
  grantAuthErrorResponse,
} from "@/app/api/mushaf/access";
import { getMemorizationRecords } from "@/app/lib/plans/memorization-service";
import { getLogger } from "@/lib/fq-logger";

/**
 * GET /api/mushaf/[grantId]/heart — Returns all surah-page memorization
 * records for the grant owner. Requires `heartView` permission (ADR 0012).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.heart.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "heartView");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.heart.get.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const records = await getMemorizationRecords(auth.grant.owner_user);
  return jsonResponse({ data: { records } });
}
