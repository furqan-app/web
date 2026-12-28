import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, DELETE } from "./route";
import { extractUser } from "@/app/api/request";
import {
  deleteMark,
  requireGrantPermission,
  withAuthorNames,
} from "@/app/api/mushaf/access";
import { appPrisma } from "@/app/utils/db";
import { enrichMarks } from "@/app/lib/marks/enrich";
import { ALL_GRANT_PERMISSIONS, NO_PERMISSIONS } from "@/app/lib/mushaf/permissions";

vi.mock("@/app/api/request", () => ({
  extractUser: vi.fn(),
}));

vi.mock("@/app/api/mushaf/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/api/mushaf/access")>();
  return {
    ...actual,
    requireGrantPermission: vi.fn(),
    withAuthorNames: vi.fn(),
    deleteMark: vi.fn(),
  };
});

vi.mock("@/app/utils/db", () => ({
  appPrisma: {
    mark: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock("@/app/lib/marks/enrich", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/lib/marks/enrich")>();
  return {
    ...actual,
    enrichMarks: vi.fn(),
  };
});

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
}));

describe("/api/mushaf/[grantId]/marks", () => {
  const context = { params: Promise.resolve({ grantId: "grant-1" }) };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET returns 401 when unauthenticated", async () => {
    vi.mocked(extractUser).mockReturnValueOnce(null);
    const req = new NextRequest("http://localhost/api/mushaf/grant-1/marks");
    const res = await GET(req, context);
    const json = await res.json();
    expect(json).toMatchObject({ success: false, code: 401 });
  });

  it("GET returns 403 permission_denied when marksListView is disabled", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(requireGrantPermission).mockResolvedValueOnce({
      ok: false,
      reason: "forbidden",
      grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
      permissions: NO_PERMISSIONS,
    });

    const req = new NextRequest("http://localhost/api/mushaf/grant-1/marks");
    const res = await GET(req, context);
    const json = await res.json();
    expect(json).toMatchObject({
      success: false,
      code: 403,
      error: "permission_denied",
    });
  });

  it("GET returns 422 on invalid category filter", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(requireGrantPermission).mockResolvedValueOnce({
      ok: true,
      grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
      permissions: ALL_GRANT_PERMISSIONS,
    });

    const req = new NextRequest(
      "http://localhost/api/mushaf/grant-1/marks?category=bogus",
    );
    const res = await GET(req, context);
    const json = await res.json();
    expect(json).toMatchObject({ success: false, code: 422 });
  });

  it("GET returns sorted enriched marks scoped to grant owner", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(requireGrantPermission).mockResolvedValueOnce({
      ok: true,
      grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
      permissions: ALL_GRANT_PERMISSIONS,
    });
    const verseMark = { marked_type: "verse", marked_id: "2:2", from_user: 10 };
    const wordMark = { marked_type: "word", marked_id: "1:1:1", from_user: 20 };
    vi.mocked(appPrisma.mark.findMany).mockResolvedValueOnce([
      verseMark,
      wordMark,
    ] as never);
    vi.mocked(withAuthorNames).mockImplementationOnce(async (m) => m as never);
    vi.mocked(enrichMarks).mockResolvedValueOnce([
      { marked_type: "word", marked_id: "1:1:1" },
    ] as never);

    const req = new NextRequest("http://localhost/api/mushaf/grant-1/marks");
    const res = await GET(req, context);
    const json = await res.json();

    expect(requireGrantPermission).toHaveBeenCalledWith(
      "grant-1",
      20,
      "marksListView",
    );
    expect(appPrisma.mark.findMany).toHaveBeenCalledWith({
      where: { to_user: 10 },
    });
    expect(withAuthorNames).toHaveBeenCalledWith([wordMark, verseMark], 20);
    expect(json).toMatchObject({
      success: true,
      code: 200,
      data: [{ marked_type: "word", marked_id: "1:1:1" }],
    });
  });

  it("DELETE requires marksListEdit and calls deleteMark on grant owner", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(requireGrantPermission).mockResolvedValueOnce({
      ok: true,
      grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
      permissions: ALL_GRANT_PERMISSIONS,
    });
    vi.mocked(deleteMark).mockResolvedValueOnce(true);

    const req = new NextRequest("http://localhost/api/mushaf/grant-1/marks", {
      method: "DELETE",
      body: JSON.stringify({ marked_type: "word", marked_id: "1:1:1" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await DELETE(req, context);
    const json = await res.json();

    expect(requireGrantPermission).toHaveBeenCalledWith(
      "grant-1",
      20,
      "marksListEdit",
    );
    expect(deleteMark).toHaveBeenCalledWith(10, {
      marked_type: "word",
      marked_id: "1:1:1",
    });
    expect(json).toMatchObject({ success: true, code: 200 });
  });

  it("DELETE returns 403 permission_denied when marksListEdit is false", async () => {
    vi.mocked(extractUser).mockReturnValueOnce({ id: 20 } as never);
    vi.mocked(requireGrantPermission).mockResolvedValueOnce({
      ok: false,
      reason: "forbidden",
      grant: { id: "grant-1", owner_user: 10, viewer_user: 20 } as never,
      permissions: { ...NO_PERMISSIONS, marksListView: true },
    });

    const req = new NextRequest("http://localhost/api/mushaf/grant-1/marks", {
      method: "DELETE",
      body: JSON.stringify({ marked_type: "word", marked_id: "1:1:1" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await DELETE(req, context);
    const json = await res.json();

    expect(json).toMatchObject({
      success: false,
      code: 403,
      error: "permission_denied",
    });
    expect(deleteMark).not.toHaveBeenCalled();
  });
});
