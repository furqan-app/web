import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listPlans, POST as createPlan } from "./route";
import { GET as getToday } from "./today/route";
import { PATCH as patchPlan } from "./[planId]/route";
import {
  GET as getHistory,
  POST as checkOffProgress,
  DELETE as uncheckProgress,
} from "./[planId]/progress/route";
import { GET as getProgress } from "../progress/route";
import { GET as getStreak } from "../streak/route";
import { extractUser } from "@/app/api/request";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import {
  checkOffProgressForUser,
  createPlanForUser,
  getDashboardForUser,
  getPlanForTargetUser,
  getPlanHistoryForUser,
  getStreakForUser,
  getTodayAssignmentsForUser,
  listPlansForUser,
  patchPlanForUser,
  uncheckProgressForUser,
} from "@/app/lib/plans/service";
import {
  ALL_GRANT_PERMISSIONS,
  NO_PERMISSIONS,
} from "@/app/lib/mushaf/permissions";

vi.mock("@/app/api/request", () => ({
  extractUser: vi.fn(),
}));

vi.mock("@/app/api/mushaf/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/api/mushaf/access")>();
  return {
    ...actual,
    requireGrantPermission: vi.fn(),
  };
});

vi.mock("@/app/lib/plans/service", () => ({
  listPlansForUser: vi.fn(),
  createPlanForUser: vi.fn(),
  getTodayAssignmentsForUser: vi.fn(),
  getPlanForTargetUser: vi.fn(),
  patchPlanForUser: vi.fn(),
  getPlanHistoryForUser: vi.fn(),
  checkOffProgressForUser: vi.fn(),
  uncheckProgressForUser: vi.fn(),
  getDashboardForUser: vi.fn(),
  getStreakForUser: vi.fn(),
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

const OWNER_ID = 10;
const VIEWER_ID = 20;
const grant = { id: "grant-1", owner_user: OWNER_ID, viewer_user: VIEWER_ID };
const grantCtx = { params: Promise.resolve({ grantId: "grant-1" }) };
const planCtx = { params: Promise.resolve({ grantId: "grant-1", planId: "42" }) };

const jsonReq = (url: string, method: string, body: unknown) =>
  new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("grant-scoped plans, progress & streak routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(extractUser).mockReturnValue({ id: VIEWER_ID } as never);
  });

  describe("revoked vs permission_denied error codes", () => {
    it("returns 403 grant_revoked when grant is revoked", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "revoked",
      });

      const res = await listPlans(
        new NextRequest("http://localhost/api/mushaf/grant-1/plans"),
        grantCtx
      );
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "grant_revoked",
      });
    });

    it("returns 403 permission_denied when grant lacks plansView", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "forbidden",
        grant: grant as never,
        permissions: NO_PERMISSIONS,
      });

      const res = await listPlans(
        new NextRequest("http://localhost/api/mushaf/grant-1/plans"),
        grantCtx
      );
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });
  });

  describe("plansView vs plansEdit enforcement", () => {
    it("GET /plans requires plansView and queries owner_user", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true },
      });
      vi.mocked(listPlansForUser).mockResolvedValueOnce({ data: [] });

      const res = await listPlans(
        new NextRequest("http://localhost/api/mushaf/grant-1/plans"),
        grantCtx
      );
      expect(requireGrantPermission).toHaveBeenCalledWith("grant-1", VIEWER_ID, "plansView");
      expect(listPlansForUser).toHaveBeenCalledWith(OWNER_ID);
      expect(await res.json()).toMatchObject({ success: true, data: [] });
    });

    it("GET /plans/today requires plansView and passes date + owner_user", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true },
      });
      vi.mocked(getTodayAssignmentsForUser).mockResolvedValueOnce({ data: [] });

      const res = await getToday(
        new NextRequest("http://localhost/api/mushaf/grant-1/plans/today?date=2026-12-28"),
        grantCtx
      );
      expect(requireGrantPermission).toHaveBeenCalledWith("grant-1", VIEWER_ID, "plansView");
      expect(getTodayAssignmentsForUser).toHaveBeenCalledWith(OWNER_ID, "2026-12-28");
      expect(await res.json()).toMatchObject({ success: true, data: [] });
    });

    it("POST /plans rejects viewer with plansView only", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "forbidden",
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true },
      });

      const res = await createPlan(
        jsonReq("http://localhost/api/mushaf/grant-1/plans", "POST", {
          template_key: "custom",
        }),
        grantCtx
      );
      expect(requireGrantPermission).toHaveBeenCalledWith("grant-1", VIEWER_ID, "plansEdit");
      expect(createPlanForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });

    it("GET /plans/[planId]/progress requires plansView", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true },
      });
      vi.mocked(getPlanHistoryForUser).mockResolvedValueOnce({ data: [] });

      const res = await getHistory(
        new NextRequest("http://localhost/api/mushaf/grant-1/plans/42/progress"),
        planCtx
      );
      expect(requireGrantPermission).toHaveBeenCalledWith("grant-1", VIEWER_ID, "plansView");
      expect(getPlanHistoryForUser).toHaveBeenCalledWith(OWNER_ID, 42);
      expect(await res.json()).toMatchObject({ success: true, data: [] });
    });

    it("DELETE /plans/[planId]/progress requires plansEdit", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true, plansEdit: true },
      });
      vi.mocked(uncheckProgressForUser).mockResolvedValueOnce({
        data: { track_key: "reading", date: "2026-12-28" },
      });

      const res = await uncheckProgress(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42/progress", "DELETE", {
          track_key: "reading",
          date: "2026-12-28",
        }),
        planCtx
      );
      expect(requireGrantPermission).toHaveBeenCalledWith("grant-1", VIEWER_ID, "plansEdit");
      expect(uncheckProgressForUser).toHaveBeenCalledWith(OWNER_ID, 42, {
        track_key: "reading",
        date: "2026-12-28",
      });
      expect(await res.json()).toMatchObject({ success: true });
    });
  });

  describe("cross-domain Heart Pulse permission guards", () => {
    it("POST /plans rejects heart-pulse without heartView", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true, plansEdit: true },
      });

      const res = await createPlan(
        jsonReq("http://localhost/api/mushaf/grant-1/plans", "POST", {
          template_key: "heart-pulse",
        }),
        grantCtx
      );
      expect(createPlanForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });

    it("POST /plans allows heart-pulse when plansEdit && heartView", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: {
          ...NO_PERMISSIONS,
          plansView: true,
          plansEdit: true,
          heartView: true,
        },
      });
      vi.mocked(createPlanForUser).mockResolvedValueOnce({ data: { id: 99 } as never });

      const res = await createPlan(
        jsonReq("http://localhost/api/mushaf/grant-1/plans", "POST", {
          template_key: "heart-pulse",
        }),
        grantCtx
      );
      expect(createPlanForUser).toHaveBeenCalledWith(OWNER_ID, {
        template_key: "heart-pulse",
      });
      expect(await res.json()).toMatchObject({ success: true, data: { id: 99 } });
    });

    it("PATCH /plans/[planId] rejects heart-pulse edit without heartView", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true, plansEdit: true },
      });
      vi.mocked(getPlanForTargetUser).mockResolvedValueOnce({
        id: 42,
        user_id: OWNER_ID,
        template_key: "heart-pulse",
      } as never);

      const res = await patchPlan(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42", "PATCH", {
          status: "paused",
        }),
        planCtx
      );
      expect(patchPlanForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });

    it("PATCH /plans/[planId] passes skipReminders: true for grant edits", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: ALL_GRANT_PERMISSIONS,
      });
      vi.mocked(getPlanForTargetUser).mockResolvedValueOnce({
        id: 42,
        user_id: OWNER_ID,
        template_key: "heart-pulse",
      } as never);
      vi.mocked(patchPlanForUser).mockResolvedValueOnce({
        data: { id: 42, status: "paused", params: {} },
      });

      const res = await patchPlan(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42", "PATCH", {
          status: "paused",
        }),
        planCtx
      );
      expect(patchPlanForUser).toHaveBeenCalledWith(
        OWNER_ID,
        42,
        { status: "paused" },
        { skipReminders: true }
      );
      expect(await res.json()).toMatchObject({ success: true });
    });

    it("POST /plans/[planId]/progress rejects heart-pulse hifz check-off without heartEdit", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: {
          ...NO_PERMISSIONS,
          plansView: true,
          plansEdit: true,
          heartView: true,
          heartEdit: false,
        },
      });
      vi.mocked(getPlanForTargetUser).mockResolvedValueOnce({
        id: 42,
        user_id: OWNER_ID,
        template_key: "heart-pulse",
      } as never);

      const res = await checkOffProgress(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42/progress", "POST", {
          track_key: "hifz",
          date: "2026-12-28",
          range_start: 1,
          range_end: 1,
        }),
        planCtx
      );
      expect(checkOffProgressForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });

    it("POST /plans/[planId]/progress rejects heart-pulse motafallit check-off without heartEdit", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: {
          ...NO_PERMISSIONS,
          plansView: true,
          plansEdit: true,
          heartView: true,
          heartEdit: false,
        },
      });
      vi.mocked(getPlanForTargetUser).mockResolvedValueOnce({
        id: 42,
        user_id: OWNER_ID,
        template_key: "heart-pulse",
      } as never);

      const res = await checkOffProgress(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42/progress", "POST", {
          track_key: "motafallit",
          date: "2026-12-28",
          range_start: 1,
          range_end: 2,
        }),
        planCtx
      );
      expect(checkOffProgressForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });

    it("POST /plans/[planId]/progress allows heart-pulse hifz check-off with heartEdit", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: {
          ...NO_PERMISSIONS,
          plansView: true,
          plansEdit: true,
          heartView: true,
          heartEdit: true,
        },
      });
      vi.mocked(getPlanForTargetUser).mockResolvedValueOnce({
        id: 42,
        user_id: OWNER_ID,
        template_key: "heart-pulse",
      } as never);
      vi.mocked(checkOffProgressForUser).mockResolvedValueOnce({
        data: { id: 1, track_key: "hifz", date: "2026-12-28", range_start: "1", range_end: "1" },
      });

      const res = await checkOffProgress(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42/progress", "POST", {
          track_key: "hifz",
          date: "2026-12-28",
          range_start: 1,
          range_end: 1,
        }),
        planCtx
      );
      expect(checkOffProgressForUser).toHaveBeenCalledWith(OWNER_ID, 42, {
        track_key: "hifz",
        date: "2026-12-28",
        range_start: 1,
        range_end: 1,
      });
      expect(await res.json()).toMatchObject({ success: true });
    });

    it("POST /plans/[planId]/progress allows non-mutating heart-pulse qareeb track with plansEdit alone", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: {
          ...NO_PERMISSIONS,
          plansView: true,
          plansEdit: true,
          heartView: true,
          heartEdit: false,
        },
      });
      vi.mocked(getPlanForTargetUser).mockResolvedValueOnce({
        id: 42,
        user_id: OWNER_ID,
        template_key: "heart-pulse",
      } as never);
      vi.mocked(checkOffProgressForUser).mockResolvedValueOnce({
        data: { id: 2, track_key: "qareeb", date: "2026-12-28", range_start: "1", range_end: "5" },
      });

      const res = await checkOffProgress(
        jsonReq("http://localhost/api/mushaf/grant-1/plans/42/progress", "POST", {
          track_key: "qareeb",
          date: "2026-12-28",
          range_start: 1,
          range_end: 5,
        }),
        planCtx
      );
      expect(checkOffProgressForUser).toHaveBeenCalled();
      expect(await res.json()).toMatchObject({ success: true });
    });
  });

  describe("progress and streak permissions", () => {
    it("GET /progress requires progressView", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "forbidden",
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true },
      });

      const res = await getProgress(
        new NextRequest("http://localhost/api/mushaf/grant-1/progress?date=2026-12-28"),
        grantCtx
      );
      expect(requireGrantPermission).toHaveBeenCalledWith("grant-1", VIEWER_ID, "progressView");
      expect(getDashboardForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });

    it("GET /progress returns owner dashboard when progressView is enabled", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, progressView: true },
      });
      vi.mocked(getDashboardForUser).mockResolvedValueOnce({ data: { streaks: {} } as never });

      const res = await getProgress(
        new NextRequest("http://localhost/api/mushaf/grant-1/progress?date=2026-12-28"),
        grantCtx
      );
      expect(getDashboardForUser).toHaveBeenCalledWith(OWNER_ID, "2026-12-28");
      expect(await res.json()).toMatchObject({ success: true });
    });

    it("GET /streak allows plansView alone", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, plansView: true },
      });
      vi.mocked(getStreakForUser).mockResolvedValueOnce({
        data: { streakLength: 3, longestStreak: 3, week: [] },
      });

      const res = await getStreak(
        new NextRequest("http://localhost/api/mushaf/grant-1/streak?date=2026-12-28"),
        grantCtx
      );
      expect(getStreakForUser).toHaveBeenCalledWith(OWNER_ID, "2026-12-28");
      expect(await res.json()).toMatchObject({
        success: true,
        data: { streakLength: 3, week: [] },
      });
    });

    it("GET /streak allows progressView alone", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, progressView: true },
      });
      vi.mocked(getStreakForUser).mockResolvedValueOnce({
        data: { streakLength: 5, longestStreak: 5, week: [] },
      });

      const res = await getStreak(
        new NextRequest("http://localhost/api/mushaf/grant-1/streak?date=2026-12-28"),
        grantCtx
      );
      expect(getStreakForUser).toHaveBeenCalledWith(OWNER_ID, "2026-12-28");
      expect(await res.json()).toMatchObject({
        success: true,
        data: { streakLength: 5, week: [] },
      });
    });

    it("GET /streak denies when neither plansView nor progressView is enabled", async () => {
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: grant as never,
        permissions: { ...NO_PERMISSIONS, mushafMarksView: true },
      });

      const res = await getStreak(
        new NextRequest("http://localhost/api/mushaf/grant-1/streak?date=2026-12-28"),
        grantCtx
      );
      expect(getStreakForUser).not.toHaveBeenCalled();
      expect(await res.json()).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
    });
  });
});
