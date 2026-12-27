import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInit } = vi.hoisted(() => ({
  mockInit: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  init: mockInit,
}));

const repoRoot = path.resolve(__dirname, "../..");

describe("Sentry v11 config wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("initializes client, server, and edge runtimes with SENTRY_SHARED_OPTIONS and omits onRouterTransitionStart", async () => {
    const { SENTRY_SHARED_OPTIONS } = await import("./shared");

    const clientMod = await import("../../instrumentation-client");
    expect(mockInit).toHaveBeenLastCalledWith(SENTRY_SHARED_OPTIONS);
    expect("onRouterTransitionStart" in clientMod).toBe(false);

    await import("../../sentry.server.config");
    expect(mockInit).toHaveBeenLastCalledWith(SENTRY_SHARED_OPTIONS);

    await import("../../sentry.edge.config");
    expect(mockInit).toHaveBeenLastCalledWith(SENTRY_SHARED_OPTIONS);

    expect(mockInit).toHaveBeenCalledTimes(3);
  });

  it("configures next.config.mjs with @sentry/nextjs/config, error-only bundleSizeOptimizations, and no instrumentationHook", () => {
    const nextConfigSource = readFileSync(
      path.join(repoRoot, "next.config.mjs"),
      "utf8",
    );

    expect(nextConfigSource).toContain(
      "import { withSentryConfig } from '@sentry/nextjs/config';",
    );
    expect(nextConfigSource).not.toContain("from '@sentry/nextjs';");
    expect(nextConfigSource).not.toContain("instrumentationHook");
    expect(nextConfigSource).toContain("suppressOnRouterTransitionStartWarning: true");
    expect(nextConfigSource).toContain("bundleSizeOptimizations:");
    for (const flag of [
      "excludeDebugStatements: true",
      "excludeTracing: true",
      "excludeReplayShadowDom: true",
      "excludeReplayIframe: true",
      "excludeReplayWorker: true",
    ]) {
      expect(nextConfigSource).toContain(flag);
    }
  });
});
