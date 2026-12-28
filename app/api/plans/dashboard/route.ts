import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { getDashboardForUser } from "@/app/lib/plans/service";

/**
 * GET /api/plans/dashboard?date=YYYY-MM-DD — full progress dashboard payload
 * (per-activity streaks, cumulative totals, and 365-day calendar heatmap buckets).
 * Pure derivation from the progress log (ADR 0030).
 */
export async function GET(request: NextRequest): Promise<Response> {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const date = request.nextUrl.searchParams.get("date");
  return jsonResponse(await getDashboardForUser(user.id, date));
}
