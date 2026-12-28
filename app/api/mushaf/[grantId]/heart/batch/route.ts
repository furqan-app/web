import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  requireGrantPermission,
  grantAuthErrorResponse,
} from "@/app/api/mushaf/access";
import { applyBatchMemorization } from "@/app/lib/plans/memorization-service";
import { getLogger } from "@/lib/fq-logger";

/**
 * POST /api/mushaf/[grantId]/heart/batch — Atomically updates or deletes
 * surah-page memorization records for the grant owner. Requires `heartEdit`
 * permission (ADR 0012).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.heart.batch.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "heartEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.heart.batch.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ code: 400, message: "Invalid JSON payload" });
  }

  const result = await applyBatchMemorization(auth.grant.owner_user, body);
  if (!result.ok) {
    return jsonResponse({ code: result.code, message: result.message });
  }

  return jsonResponse({
    data: {
      success: true,
      updatedCount: result.updatedCount,
    },
  });
}
