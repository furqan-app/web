import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  getTodayAssignmentsForUser,
  type TodayPlanAssignments,
} from "@/app/lib/plans/service";

export type { TodayPlanAssignments };

/**
 * GET /api/plans/today?date=YYYY-MM-DD — derived assignments for every active
 * enrollment on the given local date (client supplies its local-midnight day,
 * ADR 0030). Nothing is stored — pure derivation from the progress log.
 */
export async function GET(request: NextRequest) {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const expectedUserId = request.nextUrl.searchParams.get("expectedUserId");
  if (expectedUserId !== null && (!Number.isSafeInteger(user.id) || String(user.id) !== expectedUserId)) {
    return jsonResponse({ code: 409, message: "Account changed" });
  }
  const date = request.nextUrl.searchParams.get("date");
  return jsonResponse(await getTodayAssignmentsForUser(user.id, date));
}
