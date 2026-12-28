import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH, DELETE } from "./route";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import {
  LEGACY_GRANT_PERMISSIONS,
  NO_PERMISSIONS,
} from "@/app/lib/mushaf/permissions";

vi.mock("@/app/api/request", () => ({
  extractUser: vi.fn(),
}));

vi.mock("@/app/utils/db", () => ({
  appPrisma: {
    mushafAccessGrant: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

describe("/api/mushaf/grants/[grantId]", () => {
  const context = { params: Promise.resolve({ grantId: "grant-1" }) };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/mushaf/grants/[grantId]", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1");
      const res = await GET(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 401 });
      expect(appPrisma.mushafAccessGrant.findUnique).not.toHaveBeenCalled();
    });

    it("returns normalized permissions and ownerName for viewer", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
        permissions: { plansEdit: true },
      } as never);
      vi.mocked(appPrisma.user.findUnique).mockResolvedValueOnce({
        name: "Owner Name",
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1");
      const res = await GET(req, context);
      const json = await res.json();

      expect(appPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 10 },
        select: { name: true },
      });
      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: {
          grantId: "grant-1",
          ownerName: "Owner Name",
          permissions: {
            ...NO_PERMISSIONS,
            plansView: true,
            plansEdit: true,
          },
        },
      });
    });

    it("falls back to LEGACY_GRANT_PERMISSIONS when stored permissions are null", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
        permissions: null,
      } as never);
      vi.mocked(appPrisma.user.findUnique).mockResolvedValueOnce({
        name: "Owner Name",
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1");
      const res = await GET(req, context);
      const json = await res.json();

      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: {
          grantId: "grant-1",
          ownerName: "Owner Name",
          permissions: LEGACY_GRANT_PERMISSIONS,
        },
      });
    });

    it("returns 403 grant_revoked when grant is missing", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce(null);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1");
      const res = await GET(req, context);
      const json = await res.json();

      expect(json).toMatchObject({
        success: false,
        code: 403,
        error: "grant_revoked",
      });
    });

    it("returns 403 grant_revoked when caller is neither viewer nor owner", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 99 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
        permissions: null,
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1");
      const res = await GET(req, context);
      const json = await res.json();

      expect(json).toMatchObject({
        success: false,
        code: 403,
        error: "grant_revoked",
      });
    });
  });

  describe("PATCH /api/mushaf/grants/[grantId]", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "PATCH",
        body: JSON.stringify({ permissions: NO_PERMISSIONS }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await PATCH(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 401 });
      expect(appPrisma.mushafAccessGrant.update).not.toHaveBeenCalled();
    });

    it("returns 404 when grant does not exist", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce(null);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "PATCH",
        body: JSON.stringify({ permissions: NO_PERMISSIONS }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await PATCH(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 404 });
      expect(appPrisma.mushafAccessGrant.update).not.toHaveBeenCalled();
    });

    it("rejects non-owner (including viewer) with 403 permission_denied", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
        permissions: null,
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "PATCH",
        body: JSON.stringify({ permissions: NO_PERMISSIONS }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await PATCH(req, context);
      const json = await res.json();

      expect(json).toMatchObject({
        success: false,
        code: 403,
        error: "permission_denied",
      });
      expect(appPrisma.mushafAccessGrant.update).not.toHaveBeenCalled();
    });

    it("allows owner to pause a grant with all-false permissions", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
        permissions: LEGACY_GRANT_PERMISSIONS,
      } as never);
      vi.mocked(appPrisma.mushafAccessGrant.update).mockResolvedValueOnce({
        id: "grant-1",
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "PATCH",
        body: JSON.stringify({ permissions: NO_PERMISSIONS }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await PATCH(req, context);
      const json = await res.json();

      expect(appPrisma.mushafAccessGrant.update).toHaveBeenCalledWith({
        where: { id: "grant-1" },
        data: { permissions: NO_PERMISSIONS },
      });
      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: { grantId: "grant-1", permissions: NO_PERMISSIONS },
      });
    });

    it("rejects invalid permissions payload with 422", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
        permissions: LEGACY_GRANT_PERMISSIONS,
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "PATCH",
        body: JSON.stringify({
          permissions: { unknownPermission: true },
        }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await PATCH(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 422 });
      expect(appPrisma.mushafAccessGrant.update).not.toHaveBeenCalled();
    });
  });

  describe("DELETE /api/mushaf/grants/[grantId]", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "DELETE",
      });
      const res = await DELETE(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 401 });
      expect(appPrisma.mushafAccessGrant.delete).not.toHaveBeenCalled();
    });

    it("returns 404 when grant does not exist", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce(null);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "DELETE",
      });
      const res = await DELETE(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 404 });
      expect(appPrisma.mushafAccessGrant.delete).not.toHaveBeenCalled();
    });

    it("allows owner to revoke a grant", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
      } as never);
      vi.mocked(appPrisma.mushafAccessGrant.delete).mockResolvedValueOnce({
        id: "grant-1",
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "DELETE",
      });
      const res = await DELETE(req, context);
      const json = await res.json();

      expect(appPrisma.mushafAccessGrant.delete).toHaveBeenCalledWith({
        where: { id: "grant-1" },
      });
      expect(json).toMatchObject({ success: true, code: 200 });
    });

    it("allows viewer to remove themselves from a grant", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
      } as never);
      vi.mocked(appPrisma.mushafAccessGrant.delete).mockResolvedValueOnce({
        id: "grant-1",
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "DELETE",
      });
      const res = await DELETE(req, context);
      const json = await res.json();

      expect(appPrisma.mushafAccessGrant.delete).toHaveBeenCalledWith({
        where: { id: "grant-1" },
      });
      expect(json).toMatchObject({ success: true, code: 200 });
    });

    it("rejects unrelated third party with 403", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 99 } as never);
      vi.mocked(appPrisma.mushafAccessGrant.findUnique).mockResolvedValueOnce({
        id: "grant-1",
        owner_user: 10,
        viewer_user: 20,
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/grants/grant-1", {
        method: "DELETE",
      });
      const res = await DELETE(req, context);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 403 });
      expect(appPrisma.mushafAccessGrant.delete).not.toHaveBeenCalled();
    });
  });
});
