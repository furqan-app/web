---
title: Next 16 observability migration (Sentry v11)
type: chore
date: 2026-12-27
status: implemented
area: observability
issue: 759
adr: [0017]
---

# Next 16 observability migration (Sentry v11)

## Summary

Upgrade `@sentry/nextjs` from `^10.78.2` to `11.29.0` on top of the Next.js 16.5.3 foundation (#756 / PR #891), migrate client initialization from `sentry.client.config.ts` to `instrumentation-client.ts`, switch `withSentryConfig` to the `@sentry/nextjs/config` entry point, lock down v11's permissive default `dataCollection` across client/server/edge via a shared `lib/sentry/shared.ts` module to preserve anonymized error reporting, and enable error-only `bundleSizeOptimizations` flags to trim the ~404 KB client Sentry chunk flagged in #890.

## Root Cause / Approach

Blocker #756 (PR #891) already upgraded Next.js to `16.5.3`, removed `experimental.instrumentationHook`, kept `instrumentation.ts`'s `onRequestError = Sentry.captureRequestError`, and updated `app/api/webhooks/sentry/route.ts` to `await getLogger()`. Moving from `@sentry/nextjs` v10 to v11 (`11.29.0`) introduces three breaking/behavior changes plus one bundle-size opportunity:

1. **Client entry point:** Next.js 16 uses `instrumentation-client.ts`; `sentry.client.config.ts` is deprecated and ignored by Turbopack. Rename to `instrumentation-client.ts` and do not export `onRouterTransitionStart` while `tracesSampleRate` stays `0`.
2. **Build config import:** `withSentryConfig` moved to `@sentry/nextjs/config` in v11 so `next.config.mjs` does not pull runtime SDK code into the build config.
3. **Privacy regression risk (`dataCollection`):** v11 replaces `sendDefaultPii` with `dataCollection` whose unset defaults enable `userInfo`, `cookies`, `httpBodies`, `databaseQueryData`, and `httpHeaders`. Leaving it unset would contradict the privacy policy ("anonymized crash logs" in `messages/en.json`). Centralizing an explicit restrictive `dataCollection` object in `lib/sentry/shared.ts` (using `httpBodies: []`, not `false`, per `@sentry/core@11.29.0` types) prevents drift across client, server, and edge configs.
4. **Bundle weight (#890 overlap):** On `/ar/pages/1`, the `@sentry/nextjs` client chunk measured 404 KB uncompressed (largest JS chunk, ~2x React 19). v11's preferred top-level `bundleSizeOptimizations` option (works for both webpack and Turbopack) strips dead debug logging, tracing, and replay code with zero runtime architecture changes.

## Decision Tree / Algorithm

| Concern | Decision |
|---|---|
| Package version | Upgrade `@sentry/nextjs` to `^11.29.0` (`11.29.0` installed; lockfile delta `-56` entries: 25 added, 81 removed, 1225 → 1169) |
| `withSentryConfig` import | Import from `@sentry/nextjs/config` instead of `@sentry/nextjs` |
| Client init file | Replace `sentry.client.config.ts` with `instrumentation-client.ts`; omit `onRouterTransitionStart` |
| DSN gating | Unconditional `Sentry.init(SENTRY_SHARED_OPTIONS)` with `dsn: process.env.NEXT_PUBLIC_SENTRY_DSN`; no `NODE_ENV` branching |
| Privacy defaults (`dataCollection`) | Explicit restrictive object in `lib/sentry/shared.ts`, shared by client, server, and edge configs |
| Error-only bundle optimizations | Enable top-level `bundleSizeOptimizations` in `withSentryConfig` (`excludeDebugStatements`, `excludeTracing`, `excludeReplayShadowDom`, `excludeReplayIframe`, `excludeReplayWorker`) |
| `instrumentation.ts` | Keep `register()` dynamic imports for `sentry.server.config` / `sentry.edge.config` and `onRequestError = Sentry.captureRequestError` unchanged |
| Error boundaries & logger bridge | Keep `app/[locale]/error.tsx`, `app/global-error.tsx`, and `lib/fq-logger/sentry-bridge.ts` unchanged |
| Sentry-to-Slack relay | Keep `app/api/webhooks/sentry/route.ts` behavior unchanged; add focused Vitest coverage |
| Bundle measurement | Record production `/ar/pages/1` Sentry client chunk size after `bundleSizeOptimizations` vs #890's 404 KB uncompressed baseline |
| ADR & decisions | Addendum on `docs/architecture/adr/0017-sentry-error-tracking.md` + updated `docs/architecture/decisions/observability.md` |

Exact shared runtime options (`lib/sentry/shared.ts`):

```ts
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
    httpHeaders: { request: false, response: false },
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    frameContextLines: 5,
  } satisfies ExhaustiveDataCollection,
} satisfies Pick<BrowserOptions, "dsn" | "tracesSampleRate" | "dataCollection">;
```

Exact build-time optimizations block (`next.config.mjs`):

```js
bundleSizeOptimizations: {
  excludeDebugStatements: true,
  excludeTracing: true,
  excludeReplayShadowDom: true,
  excludeReplayIframe: true,
  excludeReplayWorker: true,
},
```

## Verified Test Cases

1. **Local / unset DSN:** Running with `NEXT_PUBLIC_SENTRY_DSN=""` initializes `Sentry.init(SENTRY_SHARED_OPTIONS)` unconditionally with no `NODE_ENV` branch and no-ops silently.
2. **Client render / root error:** Triggering `app/[locale]/error.tsx` or `app/global-error.tsx` calls `Sentry.captureException(error)` with the restrictive `dataCollection` config active (verified emitted verbatim in `main-app-3a382a48bdc3d008.js`: `{dsn:...,tracesSampleRate:0,dataCollection:{userInfo:!1,cookies:!1,httpBodies:[],databaseQueryData:!1,httpHeaders:{request:!1,response:!1}}}`).
3. **Server / Route Handler / logger error:** Unhandled server errors propagate to `instrumentation.ts`'s `onRequestError = Sentry.captureRequestError`; non-propagating `logger.error()` calls route through `lib/fq-logger/sentry-bridge.ts` with `redact(rest)` intact.
4. **Sentry-to-Slack webhook relay (`POST /api/webhooks/sentry`):**
   - Missing or mismatched `sentry-hook-signature` → `jsonResponse` envelope (`HTTP 200`, `{ success: false, code: 401, message: "Invalid signature" }`), no Slack fetch.
   - Valid signature + non-`event_alert` resource (e.g. `installation`) → `200` `{ success: true, data: { relayed: false } }`, no Slack fetch.
   - Valid signature + `event_alert` + Slack returns `200` → `200` `{ success: true, data: { relayed: true } }` with formatted Block Kit payload.
   - Valid signature + `event_alert` + Slack returns non-2xx → throws (propagates to `onRequestError`, no duplicate `logger.error()`).
5. **Production build & bundle delta (`npm run e2e:build`, `next build --webpack`):**
   - Zero Sentry deprecation warnings (`withSentryConfig` import and `sentry.client.config.ts` warnings gone); v11's `onRouterTransitionStart` warning is suppressed explicitly via `suppressOnRouterTransitionStartWarning: true` (in addition to pre-existing `silent: true`).
   - Non-fatal upstream Edge warning remains: `process.features` via `@sentry/nextjs/build/esm/common/utils/isBuild.js` -> `next/dist/esm/shared/lib/constants.js`.
   - `.next/prerender-manifest.json`: 620 routes (`604` `/ar/pages/*` + `1` `/en/pages/1` with `revalidate: 300`).
   - `public/sw.js`: contains `/ar/pages/1`, `/en/pages/1`, `/ar/marks`, `/en/marks`, `/ar/search`, `/en/search`, `launch.html`, `offline-ar.html`, `offline-en.html`.
   - `/ar/pages/1` main Sentry client chunk: **404.0 KB** (#890 v10 baseline) → **295.5 KB raw / 87.0 KB gz** (`9943-fd05bd7245957a44.js`, **-108.5 KB / -26.9%**); `replayIntegration`, `startSpan`, and `browserTracingIntegration` all absent.
   - Total `/ar/pages/1` client JS: **1,509 KB (42 files)** → **1,448.2 KB raw / 474.8 KB gz (38 files)**.
6. **Unit tests:** `npx vitest run lib/sentry/shared.test.ts lib/sentry/wiring.test.ts app/api/webhooks/sentry/route.test.ts`; `npm run lint` (now includes `instrumentation-client.ts`); `npm run type-check`.

## Files to Change

- `package.json`, `package-lock.json` — upgrade `@sentry/nextjs` to `^11.29.0` and add `instrumentation-client.ts` to `npm run lint`.
- `lib/sentry/shared.ts` (new) — shared Sentry options (`dsn`, `tracesSampleRate: 0`, exhaustive `dataCollection`) typed via `BrowserOptions["dataCollection"]` + local `DeepRequired`.
- `instrumentation-client.ts` (new, replaces `sentry.client.config.ts`) — calls `Sentry.init(SENTRY_SHARED_OPTIONS)`; omits `onRouterTransitionStart`.
- `sentry.client.config.ts` (delete) — replaced by `instrumentation-client.ts`.
- `sentry.server.config.ts` — calls `Sentry.init(SENTRY_SHARED_OPTIONS)`.
- `sentry.edge.config.ts` — calls `Sentry.init(SENTRY_SHARED_OPTIONS)`.
- `next.config.mjs` — switch import to `import { withSentryConfig } from '@sentry/nextjs/config'`, add `suppressOnRouterTransitionStartWarning: true`, and add top-level `bundleSizeOptimizations` alongside existing `org`, `project`, `authToken`, `silent: true`.
- `lib/sentry/shared.test.ts` (new) — unit tests verifying `tracesSampleRate: 0`, every disabled `dataCollection` category, and `dsn` reading across `NODE_ENV` values.
- `lib/sentry/wiring.test.ts` (new) — unit tests verifying all three init files call `Sentry.init(SENTRY_SHARED_OPTIONS)`, `instrumentation-client.ts` omits `onRouterTransitionStart`, and `next.config.mjs` matches v11 config constraints.
- `app/api/webhooks/sentry/route.test.ts` (new) — unit tests for HMAC verification, `event_alert` filtering, successful relay, and throw-on-Slack-failure (with safe `undefined`-aware env restoration).
- `docs/architecture/adr/0017-sentry-error-tracking.md` — Addendum documenting v11 migration.
- `docs/architecture/decisions/observability.md` — Updated `Error Tracking` decision and constraints.
- `docs/plans/next16-sentry-migration.md`, `docs/plans/INDEX.md` — this plan (`status: implemented`) and regenerated index.

## Constraints

- No `NODE_ENV` branching around `Sentry.init()`; DSN presence is the sole activation gate (ADR 0017).
- Never commit a real `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_WEBHOOK_SECRET`, or `SLACK_WEBHOOK_URL`.
- Never re-add `experimental.instrumentationHook` to `next.config.mjs`.
- Keep `tracesSampleRate: 0`, no `replayIntegration()`, and no `onRouterTransitionStart`.
- Keep `dataCollection` explicitly restrictive (`httpBodies: []`, not `false`) across client, server, and edge configs.
- Keep `app/api/webhooks/sentry/route.ts` behavior intact (HMAC before work, `event_alert` only, throw on Slack failure with no duplicate `logger.error()`).
- Maintain PWA offline parity (`public/sw.js` shells, `globPublicPatterns`) and all 604 `/ar/pages/*` static routes.
- Use `bundleSizeOptimizations` (not deprecated `webpack.treeshake`) with exact v11 casing (`excludeReplayShadowDom`).

## What NOT to Do

- Do not leave `dataCollection` unset or set `sendDefaultPii` (removed in v11).
- Do not pass `httpBodies: false` (v11 expects `[]` to disable body collection).
- Do not use deprecated `webpack.treeshake` when top-level `bundleSizeOptimizations` covers both webpack and Turbopack.
- Do not add performance tracing, session replay, or `onRouterTransitionStart`.
- Do not import `withSentryConfig` from `@sentry/nextjs` (must be `@sentry/nextjs/config`).
- Do not add lazy-loading / dynamic-import wrappers around Sentry client initialization in this task — any deeper client JS deferral or WebView draw-command work belongs in #890.
- Do not modify `app/sw.ts`, `instrumentation.ts`, `app/[locale]/error.tsx`, `app/global-error.tsx`, or `lib/fq-logger/sentry-bridge.ts` unless a v11 type/build error forces a targeted fix.
- Do not change unrelated WebView compositing/CSS (`backdrop-filter`, shadows, paper stack) — tracked in #890.

## Decisions Made

- **Upgrade to `@sentry/nextjs@11.29.0` rather than staying on v10:** User chose latest major now that #756 (Next 16.5.3) is merged.
- **Explicit restrictive `dataCollection` in v11:** Matches v10 privacy posture and `messages/en.json:941` ("anonymized crash logs"); centralized in `lib/sentry/shared.ts` (moved from planned root `sentry.shared.ts` so both `vitest.config.ts` and `npm run lint` include it automatically).
- **Verified v11 `.d.ts` corrections during implementation:**
  - `dataCollection.httpBodies` is `HttpBodyCollectionTarget[]` — **`[]`** disables body collection, not `false`.
  - Top-level `bundleSizeOptimizations` is preferred over deprecated `webpack.treeshake` and uses `excludeDebugStatements`, `excludeTracing`, `excludeReplayShadowDom`, `excludeReplayIframe`, `excludeReplayWorker` (lowercase `om`).
- **Include build-time `bundleSizeOptimizations` in #759:** Reduced main Sentry client chunk on `/ar/pages/1` from `404.0 KB` (#890 baseline) to `295.5 KB` raw / `87.0 KB` gz (`-26.9%`); deeper WebView rendering and lazy-load investigation stays in #890.
- **Webhook test envelope note:** `app/api/webhooks/sentry/route.ts` calls `jsonResponse({ code: 401, message: "Invalid signature" })`, which returns HTTP `200` with `{ success: false, code: 401 }` in the JSON body (standard `app/api/response.ts` helper). Left route behavior unchanged per plan; flagged in report for optional follow-up if HTTP 401 status is desired.
- **Pre-existing v10 baseline build note:** Attempted an in-worktree v10 `e2e:build` before upgrading; both expected deprecation warnings printed verbatim, then the build failed on a transient `fonts.googleapis.com` timeout. After network returned, the v11 build succeeded cleanly in 70s, so bundle comparisons use #890's measured Next 16 + v10.78.2 baseline (`404 KB` / `1,509 KB` total across 42 files).
- **Amend ADR 0017 with an Addendum instead of creating a new ADR:** Core DSN-gating and errors-only architecture remain intact; the Addendum retires the two Next 14 notes and records the v11 constraints.
- **Step 3b verification sweep findings:**
  - *Existing tests:* Zero tests referenced `sentry.client.config.ts`, `withSentryConfig`, or Sentry SDK internals (only a comment in `e2e/tests/offline-pwa.spec.ts:595`).
  - *Service worker:* Sentry does not issue same-origin `GET /api/*` reads; no `app/sw.ts` `NetworkOnly` rule needed.
  - *Offline signals:* Neither `useSession()` nor `navigator.onLine` is touched.
  - *UI affordances:* No UI triggers or breakpoints added, removed, or relocated.
- **DeepSeek review follow-up fixes (`opencode/deepseek-v4.1-flash-free`):**
  - Tightened `lib/sentry/shared.ts` to enumerate all v11 `dataCollection` fields exhaustively via `ExhaustiveDataCollection` (disabling `urlQueryParams`, `stackFrameVariables`, `queues`, `graphQL`, `genAI`, and `mcp` in addition to the original five; keeping `frameContextLines: 5`).
  - Fixed `app/api/webhooks/sentry/route.test.ts` env restoration to `delete` previously unset keys instead of assigning `"undefined"`.
  - Added `suppressOnRouterTransitionStartWarning: true` in `next.config.mjs` and added `instrumentation-client.ts` to `npm run lint`.
  - Rewrote `lib/sentry/shared.test.ts` to test real `NEXT_PUBLIC_SENTRY_DSN` / `NODE_ENV` behavior and added `lib/sentry/wiring.test.ts` covering all three init files and `next.config.mjs`.
  - Corrected lockfile delta count from `-67` to `-56` entries (`25` added, `81` removed; `1225 → 1169`).
