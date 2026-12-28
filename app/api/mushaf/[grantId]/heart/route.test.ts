import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { POST as POST_BATCH } from "./batch/route";
import { extractUser } from "@/app/api/request";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { appPrisma } from "@/app/utils/db";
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

const txDeleteMany = vi.fn();
const txUpsert = vi.fn();

vi.mock("@/app/utils/db", () => ({
  appPrisma: {
    userSurahPageMemorization: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        userSurahPageMemorization: {
          deleteMany: txDeleteMany,
          upsert: txUpsert,
        },
      })
    ),
  },
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

describe("/api/mushaf/[grantId]/heart", () => {
  const context = { params: Promise.resolve({ grantId: "grant-1" }) };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/mushaf/[grantId]/heart", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest("http://localhost/api/mushaf/grant-1/heart");
      const res = await GET(req, context);
      const json = await res.json();
      expect(json).toMatchObject({ success: false, code: 401 });
    });

    it("returns 403 grant_revoked when grant is missing or revoked", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "revoked",
      });

      const req = new NextRequest("http://localhost/api/mushaf/grant-1/heart");
      const res = await GET(req, context);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        code: 403,
        error: "grant_revoked",
      });
      expect(appPrisma.userSurahPageMemorization.findMany).not.toHaveBeenCalled();
    });

    it("returns 403 permission_denied when heartView is disabled", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "forbidden",
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: NO_PERMISSIONS,
      });

      const req = new NextRequest("http://localhost/api/mushaf/grant-1/heart");
      const res = await GET(req, context);
      const json = await res.json();
      expect(json).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
      expect(appPrisma.userSurahPageMemorization.findMany).not.toHaveBeenCalled();
    });

    it("returns records scoped to grant owner_user (not viewer) when heartView is granted", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: { ...NO_PERMISSIONS, heartView: true },
      });

      // Shared physical page 604 stored independently for surahs 112, 113, 114
      const records = [
        { chapter_id: 112, page_number: 604, status: "mastered" },
        { chapter_id: 113, page_number: 604, status: "needs_review" },
      ];
      vi.mocked(appPrisma.userSurahPageMemorization.findMany).mockResolvedValueOnce(
        records as never
      );

      const req = new NextRequest("http://localhost/api/mushaf/grant-1/heart");
      const res = await GET(req, context);
      const json = await res.json();

      expect(requireGrantPermission).toHaveBeenCalledWith(
        "grant-1",
        20,
        "heartView"
      );
      expect(appPrisma.userSurahPageMemorization.findMany).toHaveBeenCalledWith({
        where: { user_id: 10 },
        select: { chapter_id: true, page_number: true, status: true },
        orderBy: [{ chapter_id: "asc" }, { page_number: "asc" }],
      });
      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: { records },
      });
    });
  });

  describe("POST /api/mushaf/[grantId]/heart/batch", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({ chapter_id: 112, updates: [] }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();
      expect(json).toMatchObject({ success: false, code: 401 });
    });

    it("returns 403 permission_denied when grant is view-only (heartEdit is false)", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: false,
        reason: "forbidden",
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: { ...NO_PERMISSIONS, heartView: true },
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({
            chapter_id: 112,
            updates: [{ page_number: 604, status: "mastered" }],
          }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();

      expect(requireGrantPermission).toHaveBeenCalledWith(
        "grant-1",
        20,
        "heartEdit"
      );
      expect(json).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
      expect(txUpsert).not.toHaveBeenCalled();
      expect(txDeleteMany).not.toHaveBeenCalled();
    });

    it("returns 400 on invalid JSON payload", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: ALL_GRANT_PERMISSIONS,
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: "{not-json",
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();
      expect(json).toMatchObject({ success: false, code: 400 });
    });

    it("returns 422 on invalid chapter_id", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: ALL_GRANT_PERMISSIONS,
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({
            chapter_id: 999,
            updates: [{ page_number: 1, status: "mastered" }],
          }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();
      expect(json).toMatchObject({ success: false, code: 422 });
      expect(txUpsert).not.toHaveBeenCalled();
    });

    it("returns 422 on out-of-bounds page_number for the chapter", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: ALL_GRANT_PERMISSIONS,
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({
            chapter_id: 1,
            updates: [{ page_number: 5, status: "mastered" }],
          }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();
      expect(json).toMatchObject({ success: false, code: 422 });
      expect(txUpsert).not.toHaveBeenCalled();
    });

    it("returns 422 on invalid status", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: ALL_GRANT_PERMISSIONS,
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({
            chapter_id: 112,
            updates: [{ page_number: 604, status: "unknown" }],
          }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();
      expect(json).toMatchObject({ success: false, code: 422 });
      expect(txUpsert).not.toHaveBeenCalled();
    });

    it("applies surah-scoped upsert/delete for grant owner_user independently on shared physical pages", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: { ...NO_PERMISSIONS, heartView: true, heartEdit: true },
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({
            chapter_id: 112,
            updates: [{ page_number: 604, status: "mastered" }],
          }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();

      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: { success: true, updatedCount: 1 },
      });
      // Upsert must be keyed by (owner_user=10, chapter_id=112, page_number=604)
      expect(txUpsert).toHaveBeenCalledWith({
        where: {
          user_id_chapter_id_page_number: {
            user_id: 10,
            chapter_id: 112,
            page_number: 604,
          },
        },
        create: {
          user_id: 10,
          chapter_id: 112,
          page_number: 604,
          status: "mastered",
        },
        update: {
          status: "mastered",
        },
      });
      expect(txDeleteMany).not.toHaveBeenCalled();
    });

    it("deletes only the targeted (owner_user, chapter_id, page_number) on unmemorized", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(requireGrantPermission).mockResolvedValueOnce({
        ok: true,
        grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
        permissions: { ...NO_PERMISSIONS, heartView: true, heartEdit: true },
      });

      const req = new NextRequest(
        "http://localhost/api/mushaf/grant-1/heart/batch",
        {
          method: "POST",
          body: JSON.stringify({
            chapter_id: 113,
            updates: [{ page_number: 604, status: "unmemorized" }],
          }),
          headers: { "Content-Type": "application/json" },
        }
      );
      const res = await POST_BATCH(req, context);
      const json = await res.json();

      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: { success: true, updatedCount: 1 },
      });
      expect(txDeleteMany).toHaveBeenCalledWith({
        where: {
          user_id: 10,
          chapter_id: 113,
          page_number: { in: [604] },
        },
      });
      expect(txUpsert).not.toHaveBeenCalled();
    });
  });
});
