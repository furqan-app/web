import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  applyBatchMemorization,
  type BatchMemorizationUpdatePayload,
} from "@/app/lib/plans/memorization-service";

export type { BatchMemorizationUpdatePayload };

/**
 * POST /api/plans/memorization/batch — Atomically updates or deletes memorization records
 * for a surah's pages for the authenticated user.
 */
export async function POST(request: NextRequest) {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ code: 400, message: "Invalid JSON payload" });
  }

  const result = await applyBatchMemorization(user.id, body);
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
