import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import {
  getGrantForViewer,
  withAuthorNames,
  upsertMark,
  deleteMark,
} from "@/app/api/mushaf/access";
import { getLogger } from "@/lib/fq-logger";

/**
 * Grant-scoped mirror of /api/quran/pages/[pageId]/marks. Every method first
 * verifies the caller is the grant's viewer, then reads/writes against the
 * grant OWNER's mushaf (to_user = owner), attributing writes to the caller
 * (from_user = self). Protected by the global middleware. See ADR 0012.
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

  const grant = await getGrantForViewer(grantId, user.id);
  if (!grant) {
    (await getLogger()).warn("mushaf.marks.list.forbidden", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({ code: 403, message: "Forbidden" });
  }

  const marks = await appPrisma.mark.findMany({
    where: {
      to_user: grant.owner_user,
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

  const grant = await getGrantForViewer(grantId, user.id);
  if (!grant) {
    (await getLogger()).warn("mushaf.marks.create.forbidden", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({ code: 403, message: "Forbidden" });
  }

  const body = await request.json();

  const ok = await upsertMark(
    grant.owner_user,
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

  const grant = await getGrantForViewer(grantId, user.id);
  if (!grant) {
    (await getLogger()).warn("mushaf.marks.delete.forbidden", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({ code: 403, message: "Forbidden" });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    (await getLogger()).warn("mushaf.marks.delete.invalid_body", { userId: user.id });
    return jsonResponse({ code: 422, message: "Invalid request body" });
  }

  const ok = await deleteMark(grant.owner_user, body);
  if (!ok) {
    (await getLogger()).warn("mushaf.marks.delete.invalid_fields", { userId: user.id });
    return jsonResponse({ code: 422, message: "Missing required fields" });
  }

  return jsonResponse({ message: "Mark removed succesfully" });
}
