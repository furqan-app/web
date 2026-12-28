import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getToken } from "next-auth/jwt";
import { withAuth } from "./auth-middleware";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn(),
}));

const mockWarn = vi.fn();
vi.mock("@/lib/fq-logger/edge", () => ({
  edgeLogger: {
    child: () => ({
      warn: mockWarn,
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    }),
  },
}));

const mockGetToken = vi.mocked(getToken);
const dummyEvent = {} as NextFetchEvent;

describe("withAuth middleware", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes unprotected routes straight through without calling getToken", async () => {
    const next = vi.fn((_req, _ev, res) => res);
    const req = new NextRequest("http://localhost:3000/api/cron/reminders");
    const init = NextResponse.next();

    const res = await withAuth(next)(req, dummyEvent, init);

    expect(mockGetToken).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(req, dummyEvent, init);
    expect(res).toBe(init);
  });

  it("does not protect /api/auth/session", async () => {
    const next = vi.fn((_req, _ev, res) => res);
    const req = new NextRequest("http://localhost:3000/api/auth/session");
    await withAuth(next)(req, dummyEvent, NextResponse.next());

    expect(mockGetToken).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("returns HTTP 200 JSON envelope code 401 for unauthenticated JSON requests", async () => {
    mockGetToken.mockResolvedValue(null);
    const next = vi.fn();
    const req = new NextRequest("http://localhost:3000/api/marks", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });

    const res = (await withAuth(next)(
      req,
      dummyEvent,
      NextResponse.next(),
    )) as NextResponse;

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      success: false,
      code: 401,
    });
    expect(mockWarn).toHaveBeenCalledWith("auth.denied", {
      pathname: "/api/marks",
      reason: "no_token",
    });
  });

  it("redirects unauthenticated non-JSON requests to an absolute signin URL", async () => {
    mockGetToken.mockResolvedValue(null);
    const next = vi.fn();
    const req = new NextRequest("https://furqan.athar-group.com/api/plans");

    const res = (await withAuth(next)(
      req,
      dummyEvent,
      NextResponse.next(),
    )) as NextResponse;

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://furqan.athar-group.com/api/auth/signin?callbackUrl=%2Fapi%2Fplans",
    );
    expect(mockWarn).toHaveBeenCalledWith("auth.redirect_to_signin", {
      pathname: "/api/plans",
    });
  });

  it("strips spoofed user header and forwards percent-encoded trusted token on request headers", async () => {
    const trustedToken = { id: 7, email: "user@example.com", name: "محمد أحمد" };
    mockGetToken.mockResolvedValue(trustedToken);

    let capturedRes: NextResponse | undefined;
    const next = vi.fn((_req, _ev, res: NextResponse) => {
      capturedRes = res;
      return res;
    });

    const req = new NextRequest("http://localhost:3000/api/quran/pages/1/marks", {
      headers: {
        user: JSON.stringify({ id: 999, email: "attacker@example.com" }),
      },
    });

    await withAuth(next)(req, dummyEvent, NextResponse.next());

    expect(next).toHaveBeenCalledTimes(1);
    expect(capturedRes).toBeDefined();
    // Must not echo user token on browser-visible response headers.
    expect(capturedRes!.headers.get("user")).toBeNull();
    const forwarded = capturedRes!.headers.get("x-middleware-request-user");
    expect(forwarded).toBe(encodeURIComponent(JSON.stringify(trustedToken)));
    expect(JSON.parse(decodeURIComponent(forwarded!))).toEqual(trustedToken);
  });
});
