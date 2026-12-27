import { afterEach, describe, expect, it, vi } from "vitest";

const restoreEnv = (key: string, value: string | undefined) => {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
};

const loadSharedOptions = async () => {
  vi.resetModules();
  const mod = await import("./shared");
  return mod.SENTRY_SHARED_OPTIONS;
};

describe("SENTRY_SHARED_OPTIONS", () => {
  const originalDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    restoreEnv("NEXT_PUBLIC_SENTRY_DSN", originalDsn);
    restoreEnv("NODE_ENV", originalNodeEnv);
    vi.resetModules();
  });

  it("keeps performance tracing disabled (ADR 0017)", async () => {
    const options = await loadSharedOptions();
    expect(options.tracesSampleRate).toBe(0);
  });

  it("disables every runtime PII and payload category in v11 dataCollection", async () => {
    const { dataCollection } = await loadSharedOptions();

    expect(dataCollection.userInfo).toBe(false);
    expect(dataCollection.cookies).toBe(false);
    expect(dataCollection.httpBodies).toEqual([]);
    expect(dataCollection.urlQueryParams).toBe(false);
    expect(dataCollection.databaseQueryData).toBe(false);
    expect(dataCollection.queues).toBe(false);
    expect(dataCollection.stackFrameVariables).toBe(false);
    expect(dataCollection.httpHeaders).toEqual({ request: false, response: false });
    expect(dataCollection.graphQL).toEqual({ document: false, variables: false });
    expect(dataCollection.genAI).toEqual({ inputs: false, outputs: false });
    expect(dataCollection.mcp).toEqual({ inputs: false, outputs: false });
    expect(dataCollection.frameContextLines).toBe(5);
  });

  it("reads DSN solely from NEXT_PUBLIC_SENTRY_DSN regardless of NODE_ENV", async () => {
    const env = process.env as Record<string, string | undefined>;
    const testDsn = "https://public@sentry.example/1";

    for (const mode of ["development", "production", "test"]) {
      env.NODE_ENV = mode;
      delete env.NEXT_PUBLIC_SENTRY_DSN;
      expect((await loadSharedOptions()).dsn).toBeUndefined();

      env.NEXT_PUBLIC_SENTRY_DSN = testDsn;
      expect((await loadSharedOptions()).dsn).toBe(testDsn);
    }
  });
});
