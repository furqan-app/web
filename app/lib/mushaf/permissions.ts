export const PERMISSION_KEYS = [
  "mushafMarksView",
  "mushafMarksEdit",
  "marksListView",
  "marksListEdit",
  "plansView",
  "plansEdit",
  "progressView",
  "heartView",
  "heartEdit",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export type GrantPermissions = Record<PermissionKey, boolean>;

export type PermissionAreaKey =
  | "mushafMarks"
  | "marksList"
  | "plans"
  | "progress"
  | "heart";

export type PermissionAreaMeta = {
  area: PermissionAreaKey;
  view: PermissionKey;
  edit?: PermissionKey;
};

export const PERMISSION_AREAS: readonly PermissionAreaMeta[] = [
  { area: "mushafMarks", view: "mushafMarksView", edit: "mushafMarksEdit" },
  { area: "marksList", view: "marksListView", edit: "marksListEdit" },
  { area: "plans", view: "plansView", edit: "plansEdit" },
  { area: "progress", view: "progressView" },
  { area: "heart", view: "heartView", edit: "heartEdit" },
] as const;

export const NO_PERMISSIONS: GrantPermissions = {
  mushafMarksView: false,
  mushafMarksEdit: false,
  marksListView: false,
  marksListEdit: false,
  plansView: false,
  plansEdit: false,
  progressView: false,
  heartView: false,
  heartEdit: false,
};

export const LEGACY_GRANT_PERMISSIONS: GrantPermissions = {
  ...NO_PERMISSIONS,
  mushafMarksView: true,
  mushafMarksEdit: true,
};

export const DEFAULT_NEW_CODE_PERMISSIONS: GrantPermissions = {
  ...LEGACY_GRANT_PERMISSIONS,
};

export const ALL_GRANT_PERMISSIONS: GrantPermissions = {
  mushafMarksView: true,
  mushafMarksEdit: true,
  marksListView: true,
  marksListEdit: true,
  plansView: true,
  plansEdit: true,
  progressView: true,
  heartView: true,
  heartEdit: true,
};

export const PERMISSION_PRESETS = {
  marksOnly: LEGACY_GRANT_PERMISSIONS,
  fullAccess: ALL_GRANT_PERMISSIONS,
} as const;

const KNOWN_KEY_SET: ReadonlySet<string> = new Set<string>(PERMISSION_KEYS);

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Enforce the view/edit implication invariant: any `*Edit: true` forces its
 * paired `*View: true`. Always returns a fresh copy.
 */
export const normalizePermissions = (p: GrantPermissions): GrantPermissions => {
  const next: GrantPermissions = { ...NO_PERMISSIONS };
  for (const key of PERMISSION_KEYS) {
    next[key] = p[key] === true;
  }
  for (const area of PERMISSION_AREAS) {
    if (area.edit && next[area.edit]) {
      next[area.view] = true;
    }
  }
  return next;
};

/**
 * Resolve a stored DB JSON value into normalized `GrantPermissions`:
 * - `null | undefined` => legacy access (`mushafMarksView + mushafMarksEdit`)
 * - plain object with boolean (or omitted) known keys => normalized booleans
 * - malformed values (non-object, array, non-boolean value for a known key) =>
 *   fail closed (`NO_PERMISSIONS`)
 */
export const resolveGrantPermissions = (raw: unknown): GrantPermissions => {
  if (raw === null || raw === undefined) {
    return { ...LEGACY_GRANT_PERMISSIONS };
  }

  if (!isPlainObject(raw)) {
    return { ...NO_PERMISSIONS };
  }

  const extracted: GrantPermissions = { ...NO_PERMISSIONS };
  for (const key of PERMISSION_KEYS) {
    const val = raw[key];
    if (val === undefined) {
      extracted[key] = false;
    } else if (typeof val === "boolean") {
      extracted[key] = val;
    } else {
      return { ...NO_PERMISSIONS };
    }
  }

  return normalizePermissions(extracted);
};

export type ParsePermissionsResult =
  | { ok: true; value: GrantPermissions }
  | { ok: false; message: string };

/**
 * Strictly validate API input for permissions creation or updates.
 * Rejects null/undefined/arrays/non-objects, unknown keys, and non-boolean values.
 * Omitted known keys default to `false`, then `*Edit => *View` is normalized.
 */
export const parsePermissionsInput = (
  raw: unknown,
  opts: { requireAtLeastOne: boolean }
): ParsePermissionsResult => {
  if (!isPlainObject(raw)) {
    return { ok: false, message: "Invalid permissions object" };
  }

  for (const key of Object.keys(raw)) {
    if (!KNOWN_KEY_SET.has(key)) {
      return { ok: false, message: `Unknown permission key: ${key}` };
    }
    if (typeof raw[key] !== "boolean") {
      return {
        ok: false,
        message: `Permission "${key}" must be a boolean`,
      };
    }
  }

  const extracted: GrantPermissions = { ...NO_PERMISSIONS };
  for (const key of PERMISSION_KEYS) {
    extracted[key] = raw[key] === true;
  }

  const normalized = normalizePermissions(extracted);
  if (opts.requireAtLeastOne && !hasAnyPermission(normalized)) {
    return { ok: false, message: "Select at least one permission" };
  }

  return { ok: true, value: normalized };
};

export const hasAnyPermission = (p: GrantPermissions): boolean =>
  PERMISSION_KEYS.some((key) => p[key] === true);

export const arePermissionsEqual = (
  a: GrantPermissions,
  b: GrantPermissions
): boolean => PERMISSION_KEYS.every((key) => a[key] === b[key]);

export const getPermissionSummaryAreas = (
  p: GrantPermissions
): Array<{ area: PermissionAreaKey; level: "view" | "edit" }> => {
  const normalized = normalizePermissions(p);
  const summary: Array<{ area: PermissionAreaKey; level: "view" | "edit" }> = [];
  for (const meta of PERMISSION_AREAS) {
    if (meta.edit && normalized[meta.edit]) {
      summary.push({ area: meta.area, level: "edit" });
    } else if (normalized[meta.view]) {
      summary.push({ area: meta.area, level: "view" });
    }
  }
  return summary;
};
