import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const service = vi.hoisted(() => vi.fn());
vi.mock("@/app/lib/plans/service", () => ({ getTodayAssignmentsForUser: service }));
import { GET } from "./route";

describe("today assignments account guard", () => {
  it("rejects a response to a stale account before fetching assignments", async () => {
    service.mockClear();
    const request = new NextRequest("http://localhost/api/plans/today?date=2026-12-29&expectedUserId=1", { headers: { user: JSON.stringify({ id: 2 }) } });
    expect((await (await GET(request)).json()).code).toBe(409);
    expect(service).not.toHaveBeenCalled();
  });
  it("preserves requests that do not use the optional guard", async () => {
    service.mockResolvedValue({ data: [] });
    const request = new NextRequest("http://localhost/api/plans/today?date=2026-12-29", { headers: { user: JSON.stringify({ id: 2 }) } });
    await GET(request);
    expect(service).toHaveBeenCalledWith(2, "2026-12-29");
  });
});
