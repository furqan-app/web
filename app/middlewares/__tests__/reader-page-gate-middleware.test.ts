import { describe, expect, it, vi } from "vitest";
import { NextFetchEvent, NextRequest, NextResponse } from "next/server";
import { withReaderPageGate } from "../reader-page-gate-middleware";

function runGate(
  url: string,
  opts?: { headers?: Record<string, string>; cookie?: string },
) {
  const next = vi.fn(() => NextResponse.next());
  const handler = withReaderPageGate(next);
  const headers = new Headers(opts?.headers);
  if (opts?.cookie) {
    headers.set("cookie", opts.cookie);
  }
  const req = new NextRequest(url, { headers });
  const event = {} as NextFetchEvent;
  const res = NextResponse.next();
  return { promise: handler(req, event, res), next };
}

describe("withReaderPageGate (ADR 0084)", () => {
  it.each([
    "https://furqan.athar-group.com/ar/pages/1",
    "https://furqan.athar-group.com/ar/pages/604",
    "https://furqan.athar-group.com/en/pages/250",
    "https://furqan.athar-group.com/en/pages/250?highlight=2:255&highlight-type=selection",
    "https://furqan.athar-group.com/pages/42",
    "https://furqan.athar-group.com/ar/marks",
    "https://furqan.athar-group.com/en/search?q=test",
    "https://furqan.athar-group.com/ar/mushaf/grant-1/pages/1",
    "https://furqan.athar-group.com/api/health",
  ])("passes valid or non-reader request through: %s", async (url) => {
    const { promise, next } = runGate(url);
    await promise;
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["https://furqan.athar-group.com/ar/pages/0", "/ar/reader-not-found", "ar"],
    [
      "https://furqan.athar-group.com/en/pages/605",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/en/pages/01",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/en/pages/1.5",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/en/pages/1e2",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/en/pages/0x10",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/en/pages/%31",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/ar/pages/abc",
      "/ar/reader-not-found",
      "ar",
    ],
    [
      "https://furqan.athar-group.com/ar/pages/%D9%A2%D9%A5%D9%A0",
      "/ar/reader-not-found",
      "ar",
    ],
    [
      "https://furqan.athar-group.com/ar/pages/vertical",
      "/ar/reader-not-found",
      "ar",
    ],
    [
      "https://furqan.athar-group.com/en/pages/vertical",
      "/en/reader-not-found",
      "en",
    ],
    [
      "https://furqan.athar-group.com/pages/vertical",
      "/ar/reader-not-found",
      "ar",
    ],
    ["https://furqan.athar-group.com/pages/999", "/ar/reader-not-found", "ar"],
  ])(
    "rewrites invalid or gated reader path %s to %s with locale and request-id headers",
    async (url, expectedRewritePath, expectedLocale) => {
      const { promise, next } = runGate(url, {
        headers: { "x-request-id": "req-test-123" },
      });
      const result = (await promise) as NextResponse;
      expect(next).not.toHaveBeenCalled();
      const rewriteHeader = result.headers.get("x-middleware-rewrite");
      expect(rewriteHeader).not.toBeNull();
      expect(new URL(rewriteHeader!).pathname).toBe(expectedRewritePath);
      expect(
        result.headers.get("x-middleware-request-x-next-intl-locale"),
      ).toBe(expectedLocale);
      expect(result.headers.get("x-middleware-request-x-request-id")).toBe(
        "req-test-123",
      );
    },
  );

  it("respects NEXT_LOCALE cookie on unprefixed invalid /pages/{id}", async () => {
    const { promise, next } = runGate(
      "https://furqan.athar-group.com/pages/0",
      { cookie: "NEXT_LOCALE=en" },
    );
    const result = (await promise) as NextResponse;
    expect(next).not.toHaveBeenCalled();
    expect(
      new URL(result.headers.get("x-middleware-rewrite")!).pathname,
    ).toBe("/en/reader-not-found");
    expect(result.headers.get("x-middleware-request-x-next-intl-locale")).toBe(
      "en",
    );
  });
});
