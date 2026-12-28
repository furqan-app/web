import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import { getLogger } from "@/lib/fq-logger";
import {
  parsePermissionsInput,
  resolveGrantPermissions,
} from "@/app/lib/mushaf/permissions";

/**
 * Fetch grant details (owner display name + resolved permissions). Accessible
 * to either the grant's viewer or its owner. Missing or unauthorized grants
 * return 403 `grant_revoked` so workspace clients can cleanly redirect away.
 * Protected by the global middleware.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.grants.get.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const grant = await appPrisma.mushafAccessGrant.findUnique({
    where: { id: grantId },
  });

  if (!grant || (grant.viewer_user !== user.id && grant.owner_user !== user.id)) {
    (await getLogger()).warn("mushaf.grants.get.forbidden", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({
      code: 403,
      error: "grant_revoked",
      message: "Forbidden",
    });
  }

  const owner = await appPrisma.user.findUnique({
    where: { id: grant.owner_user },
    select: { name: true },
  });

  return jsonResponse({
    data: {
      grantId: grant.id,
      ownerName: owner?.name ?? null,
      permissions: resolveGrantPermissions(grant.permissions),
    },
  });
}

/**
 * Update a grant's granular permissions. Owner-only. Allows all-false so an
 * owner can temporarily pause access without revoking the grant row.
 * Protected by the global middleware.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.grants.update.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const grant = await appPrisma.mushafAccessGrant.findUnique({
    where: { id: grantId },
  });

  if (!grant) {
    (await getLogger()).warn("mushaf.grants.update.not_found", {
      userId: user.id,
      grantId,
    });
    return jsonResponse({ code: 404, message: "Grant not found" });
  }

  if (grant.owner_user !== user.id) {
    (await getLogger()).warn("mushaf.grants.update.forbidden", {
      userId: user.id,
      grantId: grant.id,
    });
    return jsonResponse({
      code: 403,
      error: "permission_denied",
      message: "Forbidden",
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    (await getLogger()).warn("mushaf.grants.update.invalid_body", {
      userId: user.id,
      grantId: grant.id,
    });
    return jsonResponse({ code: 422, message: "Invalid request body" });
  }

  const rawPermissions =
    body !== null && typeof body === "object" && !Array.isArray(body)
      ? (body as { permissions?: unknown }).permissions
      : undefined;

  const parsed = parsePermissionsInput(rawPermissions, {
    requireAtLeastOne: false,
  });
  if (!parsed.ok) {
    (await getLogger()).warn("mushaf.grants.update.invalid_permissions", {
      userId: user.id,
      grantId: grant.id,
      reason: parsed.message,
    });
    return jsonResponse({ code: 422, message: parsed.message });
  }

  await appPrisma.mushafAccessGrant.update({
    where: { id: grant.id },
    data: { permissions: parsed.value },
  });

  return jsonResponse({
    data: {
      grantId: grant.id,
      permissions: parsed.value,
    },
  });
}

/**
 * Revoke an access grant. Allowed for either party: the owner removing a viewer,
 * or the viewer dropping themselves. Immediate — the grant row is deleted, so
 * every subsequent grant-scoped request fails its viewer check. See ADR 0012.
 * Protected by the global middleware.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ grantId: string }> }
) {
  const { grantId } = await context.params;
  const user = extractUser(request);

  if (!user) {
    (await getLogger()).warn("mushaf.grants.revoke.unauthorized");
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const grant = await appPrisma.mushafAccessGrant.findUnique({
    where: { id: grantId },
  });

  if (!grant) {
    (await getLogger()).warn("mushaf.grants.revoke.not_found", { userId: user.id, grantId: grantId });
    return jsonResponse({ code: 404, message: "Grant not found" });
  }

  if (grant.owner_user !== user.id && grant.viewer_user !== user.id) {
    (await getLogger()).warn("mushaf.grants.revoke.forbidden", { userId: user.id, grantId: grant.id });
    return jsonResponse({ code: 403, message: "Forbidden" });
  }

  await appPrisma.mushafAccessGrant.delete({ where: { id: grant.id } });

  return jsonResponse({ message: "Access revoked" });
}
