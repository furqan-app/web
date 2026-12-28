import { describe, expect, it } from "vitest";
import {
  ALL_GRANT_PERMISSIONS,
  DEFAULT_NEW_CODE_PERMISSIONS,
  LEGACY_GRANT_PERMISSIONS,
  NO_PERMISSIONS,
  PERMISSION_KEYS,
  arePermissionsEqual,
  getPermissionSummaryAreas,
  hasAnyPermission,
  normalizePermissions,
  parsePermissionsInput,
  resolveGrantPermissions,
} from "./permissions";

describe("mushaf permissions core", () => {
  it("defines the 9 expected permission keys", () => {
    expect(PERMISSION_KEYS).toEqual([
      "mushafMarksView",
      "mushafMarksEdit",
      "marksListView",
      "marksListEdit",
      "plansView",
      "plansEdit",
      "progressView",
      "heartView",
      "heartEdit",
    ]);
  });

  it("defaults new codes to legacy mushaf marks view + edit only", () => {
    expect(DEFAULT_NEW_CODE_PERMISSIONS).toEqual(LEGACY_GRANT_PERMISSIONS);
    expect(LEGACY_GRANT_PERMISSIONS).toEqual({
      mushafMarksView: true,
      mushafMarksEdit: true,
      marksListView: false,
      marksListEdit: false,
      plansView: false,
      plansEdit: false,
      progressView: false,
      heartView: false,
      heartEdit: false,
    });
  });

  describe("normalizePermissions", () => {
    it("enforces *Edit => *View implication across all editable areas", () => {
      const normalized = normalizePermissions({
        ...NO_PERMISSIONS,
        mushafMarksEdit: true,
        marksListEdit: true,
        plansEdit: true,
        heartEdit: true,
      });

      expect(normalized).toEqual({
        mushafMarksView: true,
        mushafMarksEdit: true,
        marksListView: true,
        marksListEdit: true,
        plansView: true,
        plansEdit: true,
        progressView: false,
        heartView: true,
        heartEdit: true,
      });
    });

    it("returns a new object without mutating input", () => {
      const input = { ...NO_PERMISSIONS, plansEdit: true };
      const normalized = normalizePermissions(input);
      expect(input.plansView).toBe(false);
      expect(normalized.plansView).toBe(true);
      expect(normalized).not.toBe(input);
    });
  });

  describe("resolveGrantPermissions", () => {
    it("maps null and undefined to legacy permissions", () => {
      expect(resolveGrantPermissions(null)).toEqual(LEGACY_GRANT_PERMISSIONS);
      expect(resolveGrantPermissions(undefined)).toEqual(LEGACY_GRANT_PERMISSIONS);
      // Returns fresh copies
      expect(resolveGrantPermissions(null)).not.toBe(LEGACY_GRANT_PERMISSIONS);
    });

    it("resolves valid plain objects and normalizes edit -> view", () => {
      expect(
        resolveGrantPermissions({
          plansEdit: true,
          progressView: true,
        })
      ).toEqual({
        ...NO_PERMISSIONS,
        plansView: true,
        plansEdit: true,
        progressView: true,
      });
    });

    it("resolves explicit all-false objects as NO_PERMISSIONS (paused access)", () => {
      expect(resolveGrantPermissions({ ...NO_PERMISSIONS })).toEqual(NO_PERMISSIONS);
    });

    it("fails closed on malformed non-object values", () => {
      expect(resolveGrantPermissions("all")).toEqual(NO_PERMISSIONS);
      expect(resolveGrantPermissions(42)).toEqual(NO_PERMISSIONS);
      expect(resolveGrantPermissions(true)).toEqual(NO_PERMISSIONS);
      expect(resolveGrantPermissions(["mushafMarksView"])).toEqual(NO_PERMISSIONS);
      expect(resolveGrantPermissions(new Date())).toEqual(NO_PERMISSIONS);
    });

    it("fails closed when any known key has a non-boolean value", () => {
      expect(
        resolveGrantPermissions({
          mushafMarksView: "true",
          plansView: true,
        })
      ).toEqual(NO_PERMISSIONS);

      expect(
        resolveGrantPermissions({
          mushafMarksView: true,
          heartEdit: 1,
        })
      ).toEqual(NO_PERMISSIONS);

      expect(
        resolveGrantPermissions({
          progressView: null,
        })
      ).toEqual(NO_PERMISSIONS);
    });
  });

  describe("parsePermissionsInput", () => {
    it("rejects null, undefined, arrays, and primitives", () => {
      for (const bad of [null, undefined, [], "foo", 123, true]) {
        const res = parsePermissionsInput(bad, { requireAtLeastOne: false });
        expect(res.ok).toBe(false);
      }
    });

    it("rejects unknown keys", () => {
      const res = parsePermissionsInput(
        { mushafMarksView: true, adminAccess: true },
        { requireAtLeastOne: false }
      );
      expect(res.ok).toBe(false);
    });

    it("rejects non-boolean values for known keys", () => {
      const res = parsePermissionsInput(
        { mushafMarksView: "yes" },
        { requireAtLeastOne: false }
      );
      expect(res.ok).toBe(false);
    });

    it("defaults omitted keys to false and normalizes edit -> view", () => {
      const res = parsePermissionsInput(
        { heartEdit: true },
        { requireAtLeastOne: true }
      );
      expect(res).toEqual({
        ok: true,
        value: {
          ...NO_PERMISSIONS,
          heartView: true,
          heartEdit: true,
        },
      });
    });

    it("rejects empty permissions when requireAtLeastOne is true", () => {
      expect(
        parsePermissionsInput({}, { requireAtLeastOne: true }).ok
      ).toBe(false);
      expect(
        parsePermissionsInput(NO_PERMISSIONS, { requireAtLeastOne: true }).ok
      ).toBe(false);
    });

    it("allows all-false permissions when requireAtLeastOne is false", () => {
      const res = parsePermissionsInput(NO_PERMISSIONS, {
        requireAtLeastOne: false,
      });
      expect(res).toEqual({ ok: true, value: NO_PERMISSIONS });
    });
  });

  describe("hasAnyPermission & arePermissionsEqual", () => {
    it("detects whether any permission is enabled", () => {
      expect(hasAnyPermission(NO_PERMISSIONS)).toBe(false);
      expect(hasAnyPermission(LEGACY_GRANT_PERMISSIONS)).toBe(true);
      expect(hasAnyPermission({ ...NO_PERMISSIONS, progressView: true })).toBe(
        true
      );
    });

    it("compares permission maps by value", () => {
      expect(
        arePermissionsEqual(LEGACY_GRANT_PERMISSIONS, {
          ...LEGACY_GRANT_PERMISSIONS,
        })
      ).toBe(true);
      expect(
        arePermissionsEqual(LEGACY_GRANT_PERMISSIONS, ALL_GRANT_PERMISSIONS)
      ).toBe(false);
    });
  });

  describe("getPermissionSummaryAreas", () => {
    it("returns empty array when no permissions are granted", () => {
      expect(getPermissionSummaryAreas(NO_PERMISSIONS)).toEqual([]);
    });

    it("collapses view + edit into edit and keeps view-only areas as view", () => {
      expect(
        getPermissionSummaryAreas({
          ...NO_PERMISSIONS,
          mushafMarksEdit: true, // implies view
          marksListView: true,
          progressView: true,
          heartEdit: true,
        })
      ).toEqual([
        { area: "mushafMarks", level: "edit" },
        { area: "marksList", level: "view" },
        { area: "progress", level: "view" },
        { area: "heart", level: "edit" },
      ]);
    });
  });
});
