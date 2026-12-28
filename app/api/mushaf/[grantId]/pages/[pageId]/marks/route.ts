import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import {
  requireGrantPermission,
  grantAuthErrorResponse,
  withAuthorNames,
  upsertMark,
  deleteMark,
} from "@/app/api/mushaf/access";
import { getLogger } from "@/lib/fq-logger";

/**
 * Grant-scoped mirror of /api/quran/pages/[pageId]/marks. Every method first
 * verifies the caller is the grant's viewer and has the required permission,
 * then reads/writes against the grant OWNER's mushaf (to_user = owner),
 * attributing writes to the caller (from_user = self). Protected by the global
 * middleware. See ADR 0012.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; pageId: string }> }
) {
  const { grantId, pageId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.marks.list.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "mushafMarksView");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.marks.list.forbidden", {
      userId: user.id,
      grantId,
      reason: auth.reason,
    });
    return grantAuthErrorResponse(auth);
  }

  const marks = await appPrisma.mark.findMany({
    where: {
      to_user: auth.grant.owner_user,
      page_number: Number(pageId),
    },
  });

  return jsonResponse({ data: await withAuthorNames(marks, user.id) });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; pageId: string }> }
) {
  const { grantId, pageId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.marks.create.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "mushafMarksEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.marks.create.forbidden", {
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
    (await getLogger()).warn("mushaf.marks.create.invalid_body", { userId: user.id });
    return jsonResponse({ code: 422, message: "Invalid request body" });
  }

  const ok = await upsertMark(
    auth.grant.owner_user,
    user.id,
    Number(pageId),
    body
  );
  if (!ok) {
    (await getLogger()).warn("mushaf.marks.create.invalid_fields", { userId: user.id });
    return jsonResponse({ code: 422, message: "Missing required fields" });
  }

  return jsonResponse({ message: "Marked succesfully" });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ grantId: string; pageId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);
  if (!user) {
    (await getLogger()).warn("mushaf.marks.delete.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const auth = await requireGrantPermission(grantId, user.id, "mushafMarksEdit");
  if (!auth.ok) {
    (await getLogger()).warn("mushaf.marks.delete.forbidden", {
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
    (await getLogger()).warn("mushaf.marks.delete.invalid_body", { userId: user.id });
    return jsonResponse({ code: 422, message: "Invalid request body" });
  }

  const ok = await deleteMark(auth.grant.owner_user, body);
  if (!ok) {
    (await getLogger()).warn("mushaf.marks.delete.invalid_fields", { userId: user.id });
    return jsonResponse({ code: 422, message: "Missing required fields" });
  }

  return jsonResponse({ message: "Mark removed succesfully" });
}
