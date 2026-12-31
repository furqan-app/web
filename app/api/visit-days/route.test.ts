import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({ findMany: vi.fn(), createMany: vi.fn() }));
vi.mock("@/app/utils/db", () => ({ appPrisma: { visitDay: db } }));
import { GET, POST } from "./route";

function request(method: string, user: number | null, body?: unknown) {
  return new NextRequest("http://localhost/api/visit-days", {
    method,
    headers: { "content-type": "application/json", ...(user == null ? {} : { user: JSON.stringify({ id: user }) }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(() => { vi.clearAllMocks(); });
describe("visit-day endpoint", () => {
  it("requires an authenticated user and rejects account switches", async () => {
    expect((await (await GET(request("GET", null))).json()).code).toBe(401);
    expect((await (await POST(request("POST", 2, { userId: "1", dates: ["2026-12-29"] }))).json()).code).toBe(409);
    const noId = new NextRequest("http://localhost/api/visit-days", { headers: { user: JSON.stringify({ email: "user@example.test" }) } });
    expect((await (await GET(noId)).json()).code).toBe(401);
    expect(db.findMany).not.toHaveBeenCalled();
    expect(db.createMany).not.toHaveBeenCalled();
  });
  it("deduplicates dates and binds writes to the authenticated account", async () => {
    db.createMany.mockResolvedValue({ count: 1 });
    const response = await (await POST(request("POST", 2, { userId: "2", dates: ["2026-12-29", "2026-12-29"] }))).json();
    expect(response.success).toBe(true);
    expect(db.createMany).toHaveBeenCalledWith({ data: [{ user_id: 2, date: "2026-12-29" }], skipDuplicates: true });
  });
  it("rejects malformed dates and scopes reads to the authenticated account", async () => {
    expect((await (await POST(request("POST", 2, { userId: "2", dates: ["2026-02-29"] }))).json()).code).toBe(422);
    db.findMany.mockResolvedValue([{ date: "2026-12-29" }]);
    const response = await (await GET(request("GET", 2))).json();
    expect(response.data).toEqual({ userId: "2", dates: ["2026-12-29"] });
    expect(db.findMany).toHaveBeenCalledWith({ where: { user_id: 2 }, select: { date: true }, orderBy: { date: "asc" } });
  });
});
