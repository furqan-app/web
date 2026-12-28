import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import { generateShareCode } from "@/app/utils/share-code";
import {
  DEFAULT_NEW_CODE_PERMISSIONS,
  LEGACY_GRANT_PERMISSIONS,
  NO_PERMISSIONS,
} from "@/app/lib/mushaf/permissions";

vi.mock("@/app/api/request", () => ({
  extractUser: vi.fn(),
}));

vi.mock("@/app/utils/db", () => ({
  appPrisma: {
    mushafShareCode: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock("@/app/utils/share-code", () => ({
  generateShareCode: vi.fn(() => "ABCD-1234"),
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

describe("/api/mushaf/codes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/mushaf/codes", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest("http://localhost/api/mushaf/codes");
      const res = await GET(req);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 401 });
      expect(appPrisma.mushafShareCode.findMany).not.toHaveBeenCalled();
    });

    it("returns only active codes with normalized permissions and legacy null fallback", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      const createdAt = new Date("2026-01-01T00:00:00.000Z");
      vi.mocked(appPrisma.mushafShareCode.findMany).mockResolvedValueOnce([
        {
          code: "NEW-1111",
          created_at: createdAt,
          permissions: { plansEdit: true },
        },
        {
          code: "OLD-0000",
          created_at: createdAt,
          permissions: null,
        },
      ] as never);

      const req = new NextRequest("http://localhost/api/mushaf/codes");
      const res = await GET(req);
      const json = await res.json();

      expect(appPrisma.mushafShareCode.findMany).toHaveBeenCalledWith({
        where: { owner_user: 10, redeemed_at: null },
        orderBy: { created_at: "desc" },
        select: { code: true, created_at: true, permissions: true },
      });
      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: [
          {
            code: "NEW-1111",
            permissions: {
              ...NO_PERMISSIONS,
              plansView: true,
              plansEdit: true,
            },
          },
          {
            code: "OLD-0000",
            permissions: LEGACY_GRANT_PERMISSIONS,
          },
        ],
      });
    });
  });

  describe("POST /api/mushaf/codes", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(extractUser).mockReturnValueOnce(null);
      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
      });
      const res = await POST(req);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 401 });
      expect(appPrisma.mushafShareCode.create).not.toHaveBeenCalled();
    });

    it("rejects unknown permission keys with 422", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
        body: JSON.stringify({
          permissions: { mushafMarksView: true, bogusKey: true },
        }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await POST(req);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 422 });
      expect(json.message).toMatch(/unknown permission key/i);
      expect(appPrisma.mushafShareCode.create).not.toHaveBeenCalled();
    });

    it("rejects non-boolean permission values with 422", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
        body: JSON.stringify({
          permissions: { mushafMarksView: "yes" },
        }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await POST(req);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 422 });
      expect(appPrisma.mushafShareCode.create).not.toHaveBeenCalled();
    });

    it("rejects all-false permissions with 422", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
        body: JSON.stringify({ permissions: NO_PERMISSIONS }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await POST(req);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 422 });
      expect(json.message).toMatch(/at least one/i);
      expect(appPrisma.mushafShareCode.create).not.toHaveBeenCalled();
    });

    it("rejects empty permissions object with 422", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
        body: JSON.stringify({ permissions: {} }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await POST(req);
      const json = await res.json();

      expect(json).toMatchObject({ success: false, code: 422 });
      expect(appPrisma.mushafShareCode.create).not.toHaveBeenCalled();
    });

    it("creates a code with normalized permissions (*Edit implies *View)", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(generateShareCode).mockReturnValueOnce("CODE-9999");
      vi.mocked(appPrisma.mushafShareCode.create).mockResolvedValueOnce({
        code: "CODE-9999",
      } as never);

      const expected = {
        ...NO_PERMISSIONS,
        heartView: true,
        heartEdit: true,
        progressView: true,
      };

      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
        body: JSON.stringify({
          permissions: { heartEdit: true, progressView: true },
        }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await POST(req);
      const json = await res.json();

      expect(appPrisma.mushafShareCode.create).toHaveBeenCalledWith({
        data: {
          code: "CODE-9999",
          owner_user: 10,
          permissions: expected,
        },
        select: { code: true },
      });
      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: { code: "CODE-9999", permissions: expected },
      });
    });

    it("defaults to DEFAULT_NEW_CODE_PERMISSIONS when body is omitted", async () => {
      vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
      vi.mocked(generateShareCode).mockReturnValueOnce("DEF-0001");
      vi.mocked(appPrisma.mushafShareCode.create).mockResolvedValueOnce({
        code: "DEF-0001",
      } as never);

      const req = new NextRequest("http://localhost/api/mushaf/codes", {
        method: "POST",
      });
      const res = await POST(req);
      const json = await res.json();

      expect(appPrisma.mushafShareCode.create).toHaveBeenCalledWith({
        data: {
          code: "DEF-0001",
          owner_user: 10,
          permissions: DEFAULT_NEW_CODE_PERMISSIONS,
        },
        select: { code: true },
      });
      expect(json).toMatchObject({
        success: true,
        code: 200,
        data: { code: "DEF-0001", permissions: DEFAULT_NEW_CODE_PERMISSIONS },
      });
    });
  });
});
