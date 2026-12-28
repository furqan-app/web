import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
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
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

describe("/api/mushaf/grants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(extractUser).mockReturnValueOnce(null);
    const req = new NextRequest("http://localhost/api/mushaf/grants");
    const res = await GET(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 401 });
    expect(appPrisma.mushafAccessGrant.findMany).not.toHaveBeenCalled();
  });

  it("lists accessible and owned grants with normalized permissions and user names only", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
    const createdAt = new Date("2026-01-02T00:00:00.000Z");

    // First call: viewer_user = 10 (accessible); second call: owner_user = 10 (viewers)
    vi.mocked(appPrisma.mushafAccessGrant.findMany)
      .mockResolvedValueOnce([
        {
          id: "g-accessible",
          owner_user: 20,
          viewer_user: 10,
          created_at: createdAt,
          permissions: { heartEdit: true },
        },
        {
          id: "g-legacy",
          owner_user: 30,
          viewer_user: 10,
          created_at: createdAt,
          permissions: null,
        },
      ] as never)
      .mockResolvedValueOnce([
        {
          id: "g-owned",
          owner_user: 10,
          viewer_user: 40,
          created_at: createdAt,
          permissions: { progressView: true },
        },
      ] as never);

    vi.mocked(appPrisma.user.findMany).mockResolvedValueOnce([
      { id: 20, name: "Sheikh Ahmad" },
      { id: 30, name: "Legacy Owner" },
      { id: 40, name: "Student Ali" },
    ] as never);

    const req = new NextRequest("http://localhost/api/mushaf/grants");
    const res = await GET(req);
    const json = await res.json();

    expect(appPrisma.mushafAccessGrant.findMany).toHaveBeenNthCalledWith(1, {
      where: { viewer_user: 10 },
      orderBy: { created_at: "desc" },
    });
    expect(appPrisma.mushafAccessGrant.findMany).toHaveBeenNthCalledWith(2, {
      where: { owner_user: 10 },
      orderBy: { created_at: "desc" },
    });
    expect(appPrisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: [20, 30, 40] } },
      select: { id: true, name: true },
    });
    expect(json).toMatchObject({
      success: true,
      code: 200,
      data: {
        accessible: [
          {
            grantId: "g-accessible",
            user: { id: 20, name: "Sheikh Ahmad" },
            permissions: {
              ...NO_PERMISSIONS,
              heartView: true,
              heartEdit: true,
            },
          },
          {
            grantId: "g-legacy",
            user: { id: 30, name: "Legacy Owner" },
            permissions: LEGACY_GRANT_PERMISSIONS,
          },
        ],
        viewers: [
          {
            grantId: "g-owned",
            user: { id: 40, name: "Student Ali" },
            permissions: {
              ...NO_PERMISSIONS,
              progressView: true,
            },
          },
        ],
      },
    });
  });

  it("skips user lookup when there are no grants", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
    vi.mocked(appPrisma.mushafAccessGrant.findMany)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([] as never);

    const req = new NextRequest("http://localhost/api/mushaf/grants");
    const res = await GET(req);
    const json = await res.json();

    expect(appPrisma.user.findMany).not.toHaveBeenCalled();
    expect(json).toMatchObject({
      success: true,
      code: 200,
      data: { accessible: [], viewers: [] },
    });
  });
});
