import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { extractUser } from "@/app/api/request";
import { appPrisma } from "@/app/utils/db";
import {
  LEGACY_GRANT_PERMISSIONS,
  NO_PERMISSIONS,
} from "@/app/lib/mushaf/permissions";

vi.mock("@/app/api/request", () => ({
  extractUser: vi.fn(),
}));

const txUpdateMany = vi.fn();
const txUpsert = vi.fn();

vi.mock("@/app/utils/db", () => ({
  appPrisma: {
    mushafShareCode: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        mushafShareCode: {
          updateMany: txUpdateMany,
        },
        mushafAccessGrant: {
          upsert: txUpsert,
        },
      })
    ),
  },
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

describe("/api/mushaf/codes/redeem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(extractUser).mockReturnValueOnce(null);
    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "ABCD-1234" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 401 });
    expect(appPrisma.mushafShareCode.findUnique).not.toHaveBeenCalled();
  });

  it("returns 422 on invalid JSON body", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: "{not-json",
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 422 });
    expect(appPrisma.mushafShareCode.findUnique).not.toHaveBeenCalled();
  });

  it("returns 422 when code is missing or blank", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "   " }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 422 });
    expect(appPrisma.mushafShareCode.findUnique).not.toHaveBeenCalled();
  });

  it("returns 404 when code does not exist", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(appPrisma.mushafShareCode.findUnique).mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "MISSING" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 404 });
    expect(appPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 404 when code is already redeemed", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(appPrisma.mushafShareCode.findUnique).mockResolvedValueOnce({
      id: "code-1",
      code: "USED-1111",
      owner_user: 10,
      redeemed_at: new Date("2026-01-01T00:00:00.000Z"),
      permissions: null,
    } as never);

    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "USED-1111" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 404 });
    expect(appPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("blocks self-redemption with 422", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 10 } as never);
    vi.mocked(appPrisma.mushafShareCode.findUnique).mockResolvedValueOnce({
      id: "code-1",
      code: "SELF-1111",
      owner_user: 10,
      redeemed_at: null,
      permissions: null,
    } as never);

    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "SELF-1111" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(json).toMatchObject({ success: false, code: 422 });
    expect(appPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects concurrent race when updateMany affects 0 rows", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(appPrisma.mushafShareCode.findUnique).mockResolvedValueOnce({
      id: "code-1",
      code: "RACE-1111",
      owner_user: 10,
      redeemed_at: null,
      permissions: { plansView: true },
    } as never);
    txUpdateMany.mockResolvedValueOnce({ count: 0 });

    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "RACE-1111" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(txUpdateMany).toHaveBeenCalledWith({
      where: { id: "code-1", redeemed_at: null },
      data: { redeemed_at: expect.any(Date), redeemed_by: 20 },
    });
    expect(txUpsert).not.toHaveBeenCalled();
    expect(json).toMatchObject({ success: false, code: 404 });
  });

  it("atomically redeems a code and upserts grant with normalized permissions", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(appPrisma.mushafShareCode.findUnique).mockResolvedValueOnce({
      id: "code-2",
      code: "GOOD-2222",
      owner_user: 10,
      redeemed_at: null,
      permissions: { marksListEdit: true, progressView: true },
    } as never);
    txUpdateMany.mockResolvedValueOnce({ count: 1 });
    txUpsert.mockResolvedValueOnce({ id: "grant-42" });

    const expectedPermissions = {
      ...NO_PERMISSIONS,
      marksListView: true,
      marksListEdit: true,
      progressView: true,
    };

    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "  GOOD-2222  " }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(appPrisma.mushafShareCode.findUnique).toHaveBeenCalledWith({
      where: { code: "GOOD-2222" },
    });
    expect(txUpdateMany).toHaveBeenCalledWith({
      where: { id: "code-2", redeemed_at: null },
      data: { redeemed_at: expect.any(Date), redeemed_by: 20 },
    });
    expect(txUpsert).toHaveBeenCalledWith({
      where: {
        owner_user_viewer_user: {
          owner_user: 10,
          viewer_user: 20,
        },
      },
      update: { permissions: expectedPermissions },
      create: {
        owner_user: 10,
        viewer_user: 20,
        permissions: expectedPermissions,
      },
      select: { id: true },
    });
    expect(json).toMatchObject({
      success: true,
      code: 200,
      data: { grantId: "grant-42", permissions: expectedPermissions },
    });
  });

  it("falls back to LEGACY_GRANT_PERMISSIONS when redeeming a legacy null-permissions code", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(appPrisma.mushafShareCode.findUnique).mockResolvedValueOnce({
      id: "code-legacy",
      code: "OLD-0000",
      owner_user: 10,
      redeemed_at: null,
      permissions: null,
    } as never);
    txUpdateMany.mockResolvedValueOnce({ count: 1 });
    txUpsert.mockResolvedValueOnce({ id: "grant-legacy" });

    const req = new NextRequest("http://localhost/api/mushaf/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "OLD-0000" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    const json = await res.json();

    expect(txUpsert).toHaveBeenCalledWith({
      where: {
        owner_user_viewer_user: {
          owner_user: 10,
          viewer_user: 20,
        },
      },
      update: { permissions: LEGACY_GRANT_PERMISSIONS },
      create: {
        owner_user: 10,
        viewer_user: 20,
        permissions: LEGACY_GRANT_PERMISSIONS,
      },
      select: { id: true },
    });
    expect(json).toMatchObject({
      success: true,
      code: 200,
      data: { grantId: "grant-legacy", permissions: LEGACY_GRANT_PERMISSIONS },
    });
  });
});
