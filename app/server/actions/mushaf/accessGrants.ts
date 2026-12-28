import type { GrantPermissions } from "@/app/lib/mushaf/permissions";

export type GrantUser = {
  id: number;
  name: string;
} | null;

export type GrantSummary = {
  grantId: string;
  user: GrantUser;
  created_at: string;
  permissions: GrantPermissions;
};

export type AccessGrants = {
  accessible: GrantSummary[];
  viewers: GrantSummary[];
};

/** Fetch both directions of the caller's access relationships. */
export const getAccessGrants = async (): Promise<AccessGrants> => {
  try {
    const { data, success }: { data: AccessGrants; success: boolean } =
      await fetch("/api/mushaf/grants", {
        headers: { "Content-Type": "application/json" },
      }).then((res) => res.json());

    if (!success || !data) return { accessible: [], viewers: [] };
    return data;
  } catch (e) {
    console.error(e);
    return { accessible: [], viewers: [] };
  }
};

export type ShareCodeResult = {
  code: string;
  permissions: GrantPermissions;
};

/** Request a new one-time share code for the caller's mushaf from the API. */
export const requestShareCode = async (
  permissions?: GrantPermissions
): Promise<ShareCodeResult | null> => {
  try {
    const {
      data,
      success,
    }: { data: ShareCodeResult | null; success: boolean } = await fetch(
      "/api/mushaf/codes",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: permissions ? JSON.stringify({ permissions }) : undefined,
      }
    ).then((res) => res.json());

    return success && data ? data : null;
  } catch (e) {
    console.error(e);
    return null;
  }
};

export type GrantDetailResult =
  | {
      ok: true;
      grantId: string;
      ownerName: string | null;
      permissions: GrantPermissions;
    }
  | {
      ok: false;
      revoked: boolean;
    };

/** Fetch a single grant's owner display name and resolved permissions. */
export const getGrantDetail = async (
  grantId: string
): Promise<GrantDetailResult> => {
  try {
    const res = await fetch(`/api/mushaf/grants/${grantId}`, {
      headers: { "Content-Type": "application/json" },
    }).then((r) => r.json());

    if (res.success && res.data) {
      return {
        ok: true,
        grantId: res.data.grantId,
        ownerName: res.data.ownerName ?? null,
        permissions: res.data.permissions,
      };
    }

    return {
      ok: false,
      revoked: res.code === 403 && res.error === "grant_revoked",
    };
  } catch (e) {
    console.error(e);
    return { ok: false, revoked: false };
  }
};

export type UpdateGrantPermissionsResult = {
  ok: boolean;
  permissions?: GrantPermissions;
  message?: string;
};

/** Update a grant's granular permissions (owner-only). */
export const updateGrantPermissions = async (
  grantId: string,
  permissions: GrantPermissions
): Promise<UpdateGrantPermissionsResult> => {
  try {
    const res = await fetch(`/api/mushaf/grants/${grantId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permissions }),
    }).then((r) => r.json());

    if (res.success && res.data?.permissions) {
      return { ok: true, permissions: res.data.permissions };
    }
    return { ok: false, message: res.message ?? "Could not update permissions" };
  } catch (e) {
    console.error(e);
    return { ok: false, message: "Could not update permissions" };
  }
};

export type RedeemResult =
  | { ok: true; grantId: string }
  | { ok: false; message: string };

/** Redeem a share code. Returns the new grant id on success, else a message. */
export const redeemShareCode = async (code: string): Promise<RedeemResult> => {
  try {
    const res = await fetch("/api/mushaf/codes/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    }).then((r) => r.json());

    if (res.success && res.data?.grantId) {
      return { ok: true, grantId: res.data.grantId };
    }
    return { ok: false, message: res.message ?? "Something went wrong" };
  } catch (e) {
    console.error(e);
    return { ok: false, message: "Something went wrong" };
  }
};

/** Revoke an access grant (owner removing a viewer, or viewer dropping self). */
export const revokeGrant = async (grantId: string): Promise<boolean> => {
  try {
    const res = await fetch(`/api/mushaf/grants/${grantId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    }).then((r) => r.json());

    return !!res.success;
  } catch (e) {
    console.error(e);
    return false;
  }
};

/**
 * Redirects the client to `/{locale}/mushaf?removed=1` when an active grant
 * has been revoked mid-session (ADR 0012).
 */
export const redirectToRemovedGrant = (): void => {
  if (typeof window === "undefined") return;
  const match = window.location.pathname.match(/^\/([a-z]{2})(?:\/|$)/);
  const locale = match ? match[1] : "ar";
  window.location.replace(`/${locale}/mushaf?removed=1`);
};

let permissionDeniedHandler: (() => void) | null = null;

/**
 * Register a listener (mounted by StudentWorkspaceProvider) so any grant-scoped
 * API call returning `permission_denied` immediately refreshes workspace
 * permissions without ejecting the viewer (ADR 0086).
 */
export const setPermissionDeniedHandler = (handler: (() => void) | null): void => {
  permissionDeniedHandler = handler;
};

/**
 * Handle a grant-scoped API error payload. Redirects away ONLY when the grant
 * itself is revoked (`code: 403, error: "grant_revoked"`), never when a
 * specific permission is simply disabled (`permission_denied`).
 */
export const handleGrantApiError = (res: {
  code?: number;
  error?: unknown;
}): "revoked" | "permission_denied" | null => {
  if (res.code === 403 && res.error === "grant_revoked") {
    redirectToRemovedGrant();
    return "revoked";
  }
  if (res.code === 403 && res.error === "permission_denied") {
    permissionDeniedHandler?.();
    return "permission_denied";
  }
  return null;
};

