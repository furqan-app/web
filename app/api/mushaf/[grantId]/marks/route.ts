import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import {
  requireGrantPermission,
  grantAuthErrorResponse,
  withAuthorNames,
  deleteMark,
} from "@/app/api/mushaf/access";
import { getSortKey } from "@/app/constants/marks";
import { VALID_CATEGORIES, enrichMarks } from "@/app/lib/marks/enrich";
import { getLogger } from "@/lib/fq-logger";

/**
 * Grant-scoped marks list for the teacher student workspace. Strictly online
 * (never backed by the local marks store — ADR 0061).
 *
 * GET  -> returns `{ data: MarkListItem[] }` sorted in natural Quran order.
 *         Requires `marksListView`. Optional `?category=` filter.
 * DELETE -> deletes a mark by `{ marked_type, marked_id }`. Requires `marksListEdit`.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> },
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.marksList.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "marksListView");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.marksList.get.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const category = request.nextUrl.searchParams.get("category");
  if (category && category !== "all" && !VALID_CATEGORIES.has(category)) {
    return jsonResponse({ code: 422, message: "Invalid category" });
  }

  const marks = await appPrisma.mark.findMany({
    where: {
      to_user: auth.grant.owner_user,
      ...(category && category !== "all" ? { category } : {}),
    },
  });

  marks.sort((a, b) => {
    const [aSurah, aVerse, aWord] = getSortKey(a);
    const [bSurah, bVerse, bWord] = getSortKey(b);
    return aSurah - bSurah || aVerse - bVerse || (aWord - bWord || 0);
  });

  const items = await enrichMarks(await withAuthorNames(marks, user.id));
  return jsonResponse({ data: items });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> },
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.marksList.delete.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "marksListEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.marksList.delete.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    (await getLogger()).warn("mushaf.marksList.delete.invalid_body", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({ code: 422, message: "Invalid request body" });
  }

  const ok = await deleteMark(auth.grant.owner_user, body);
  if (!ok) {
    (await getLogger()).warn("mushaf.marksList.delete.invalid_fields", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({ code: 422, message: "Missing required fields" });
  }

  return jsonResponse({ message: "Mark removed succesfully" });
}
