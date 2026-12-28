import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  createPlanForUser,
  listPlansForUser,
  type UserPlanListItem,
} from "@/app/lib/plans/service";

export type { UserPlanListItem };

/** GET /api/plans — the caller's enrollments (all statuses). Protected. */
export async function GET(request: NextRequest) {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  return jsonResponse(await listPlansForUser(user.id));
}

/**
 * POST /api/plans — enroll in a template. Multiple concurrent active
 * enrollments are allowed (D6). Body: { template_key, params?, start_date? }.
 */
export async function POST(request: NextRequest) {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const body = await request.json().catch(() => null);
  return jsonResponse(await createPlanForUser(user.id, body));
}
