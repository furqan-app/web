import type { BrowserOptions } from "@sentry/nextjs";

type DeepRequired<T> = T extends (...args: never) => unknown
  ? T
  : T extends readonly unknown[]
    ? T
    : T extends object
      ? { [K in keyof T]-?: DeepRequired<T[K]> }
      : T;

type ExhaustiveDataCollection = DeepRequired<
  NonNullable<BrowserOptions["dataCollection"]>
>;

/**
 * Shared Sentry runtime options across client (`instrumentation-client.ts`),
 * server (`sentry.server.config.ts`), and edge (`sentry.edge.config.ts`).
 *
 * DSN presence is the sole activation gate — no NODE_ENV branching (ADR 0017).
 * `@sentry/nextjs` v11 defaults `dataCollection` permissively when omitted, so
 * every category is enumerated exhaustively: all runtime user/request/query
 * data is disabled (matching "anonymized crash logs" in our privacy policy),
 * while `frameContextLines: 5` keeps source code context around stack frames.
 *
 * Typing with `ExhaustiveDataCollection` breaks `type-check` if a future SDK
 * update adds a new data-collection category, forcing an explicit decision.
 * Note: `httpBodies` takes `[]` (not `false`) to disable body collection in v11.
 */
export const SENTRY_SHARED_OPTIONS = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    httpHeaders: {
      request: false,
      response: false,
    },
    graphQL: {
      document: false,
      variables: false,
    },
    genAI: {
      inputs: false,
      outputs: false,
    },
    mcp: {
      inputs: false,
      outputs: false,
    },
    frameContextLines: 5,
  } satisfies ExhaustiveDataCollection,
} satisfies Pick<BrowserOptions, "dsn" | "tracesSampleRate" | "dataCollection">;
