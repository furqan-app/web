import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import {
  getMemorizationRecords,
  type MemorizationRecordItem,
  type MemorizationApiResponse,
} from "@/app/lib/plans/memorization-service";

export type { MemorizationRecordItem, MemorizationApiResponse };

/**
 * GET /api/plans/memorization — Returns all memorization records for the authenticated user.
 * Protected by auth middleware.
 */
export async function GET(request: NextRequest) {
  const user = extractUser(request);
  if (!user) return jsonResponse({ code: 401, message: "Unauthorized" });

  const records = await getMemorizationRecords(user.id);

  return jsonResponse({
    data: {
      records,
    },
  });
}
