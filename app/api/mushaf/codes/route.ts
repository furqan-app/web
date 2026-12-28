import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import { generateShareCode } from "@/app/utils/share-code";
import { Prisma } from "@/app/generated/app-client";
import { getLogger } from "@/lib/fq-logger";
import {
  DEFAULT_NEW_CODE_PERMISSIONS,
  GrantPermissions,
  parsePermissionsInput,
  resolveGrantPermissions,
} from "@/app/lib/mushaf/permissions";

/**
 * List the caller's unredeemed (still-active) one-time codes.
 * Protected by the global middleware (see middleware.ts / auth-middleware).
 */
export async function GET(request: NextRequest) {
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.codes.list.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const codes = await appPrisma.mushafShareCode.findMany({
    where: { owner_user: user.id, redeemed_at: null },
    orderBy: { created_at: "desc" },
    select: { code: true, created_at: true, permissions: true },
  });

  return jsonResponse({
    data: codes.map((c) => ({
      code: c.code,
      created_at: c.created_at,
      permissions: resolveGrantPermissions(c.permissions),
    })),
  });
}

/**
 * Generate a new one-time share code for the caller's mushaf. Whoever redeems
 * it gains persistent access (the code is the consent — see ADR 0012).
 */
export async function POST(request: NextRequest) {
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.codes.create.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    // Bodyless callers default to DEFAULT_NEW_CODE_PERMISSIONS.
    body = {};
  }

  let permissions: GrantPermissions = { ...DEFAULT_NEW_CODE_PERMISSIONS };
  if (
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    "permissions" in body &&
    (body as { permissions?: unknown }).permissions !== undefined
  ) {
    const parsed = parsePermissionsInput(
      (body as { permissions?: unknown }).permissions,
      { requireAtLeastOne: true }
    );
    if (!parsed.ok) {
      (await getLogger()).warn("mushaf.codes.create.invalid_permissions", {
        userId: user.id,
        reason: parsed.message,
      });
      return jsonResponse({ code: 422, message: parsed.message });
    }
    permissions = parsed.value;
  }

  // Retry on the (rare) unique-code collision.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const created = await appPrisma.mushafShareCode.create({
        data: {
          code: generateShareCode(),
          owner_user: user.id,
          permissions,
        },
        select: { code: true },
      });
      return jsonResponse({ data: { code: created.code, permissions } });
    } catch (error) {
      const isUniqueViolation =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002";
      // Not rethrown below — this is a genuine dead end, not a propagated
      // error already headed to onRequestError/Sentry, so .error() here is
      // the only report it gets (ADR 0019).
      if (!isUniqueViolation) throw error;
      (await getLogger()).warn("mushaf.codes.create.collision", { attempt, userId: user.id });
    }
  }

  (await getLogger()).error("mushaf.codes.create.exhausted", { userId: user.id });
  return jsonResponse({ code: 500, message: "Could not generate a code" });
}
