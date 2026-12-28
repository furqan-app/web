import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { getStreakForUser } from "@/app/lib/plans/service";

/**
 * GET /api/plans/streak?date=YYYY-MM-DD — the caller's current streak and a
 * rolling 7-day week strip ending on `date`, derived from every active
 * enrollment's own template+params+progress log. Nothing is stored — see
 * docs/plans/daily-awrad-ui.md's Companion Redesign section.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const date = request.nextUrl.searchParams.get("date");
  return jsonResponse(await getStreakForUser(user.id, date));
}
