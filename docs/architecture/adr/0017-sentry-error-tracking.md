# ADR 0017: Sentry Error Tracking via DSN-Presence Gating

**Date:** 2026-07-07
**Status:** Accepted

## Context

The app has no error-tracking or centralized logging today — unhandled exceptions in Server Components, Route Handlers, middleware, or client render just surface as Next.js's default (or blank) error UI, with no record anywhere once the request ends. We want production errors to be captured and reported to Sentry, without adding overhead or noise to local development, and without requiring a code change to switch an environment's reporting on or off. Hostinger's build pipeline clones the repo fresh per deploy and does not read `.env.local`, so any build-time secret (e.g. a source-map upload token) must come from Hostinger's own build-env-var panel, confirmed available.

## Options Considered

**Option A — `NODE_ENV` check**
Gate `Sentry.init()` behind `process.env.NODE_ENV === "production"`. Simple, but ties error reporting to the build mode rather than to whether reporting is actually configured — a `next build` run locally would start reporting to prod's Sentry project.

**Option B — DSN-presence gating**
Read the DSN from an env var (`NEXT_PUBLIC_SENTRY_DSN`) and always call `Sentry.init({ dsn })`. The Sentry SDK already no-ops (does not send events) when `dsn` is `undefined`. Leaving the var unset in `.env.local` and setting it only in Hostinger's build/runtime env makes "on in prod, off in dev" fall out of environment configuration, with no branching code to maintain or forget.

## Decision

Option B. Sentry is initialized unconditionally in `sentry.client.config.ts`, `sentry.server.config.ts`, and `sentry.edge.config.ts`, reading `dsn: process.env.NEXT_PUBLIC_SENTRY_DSN`. The var is left empty in `.env.local`/`.env.example` and set only in Hostinger's panel, so dev and any local `next build` stay silent by default.

Scope is errors only: `tracesSampleRate: 0`, no `replayIntegration()`. Server/edge/Server-Component errors are captured via the standard `instrumentation.ts` `onRequestError = Sentry.captureRequestError` hook — no per-route try/catch needed. Client render errors are captured via two boundaries: `app/[locale]/error.tsx` (nested inside `[locale]/layout.tsx`, so `Nav`, `NextIntlClientProvider`, and theme classes stay mounted — deliberately not bare `app/error.tsx`, which sits outside that layout and would lose all three) and `app/global-error.tsx` (root-layout-crashing last resort; replaces `app/layout.tsx` entirely, so it renders its own `<html>`/`<body>` with plain inline-safe CSS rather than theme tokens, since the theme flash-prevention script never runs when it activates).

Since this repo is on Next.js 14.2.15 (pre-15), `experimental.instrumentationHook: true` must remain in `next.config.mjs` for `instrumentation.ts` to run — Next 15 makes this the default and the flag becomes a no-op, but it cannot be removed before upgrading.

Source-map upload (`withSentryConfig`'s `authToken`/`org`/`project`) is a separate, build-time-only concern: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` are read only inside `next.config.mjs` at build time and are never bundled into client code.

## Consequences

- **+** No environment-branching code (`if (NODE_ENV === ...)`) to keep in sync across three init files — one env var, unset by default, controls everything.
- **+** A developer can opt into local testing of error reporting just by setting `NEXT_PUBLIC_SENTRY_DSN` in their own `.env.local`, with no code change.
- **+** Server/Route Handler errors need no per-route instrumentation — `onRequestError` covers them automatically, keeping `app/api/**/route.ts` and `jsonResponse()` untouched.
- **-** Because gating relies on the var being genuinely absent in every non-prod environment, a stray `NEXT_PUBLIC_SENTRY_DSN` committed to a shared env file (rather than set only in Hostinger's panel) would silently start reporting dev/test errors into the prod Sentry project. Keep it out of `.env.production` (committed) and `.env.example` (placeholder only).
- **-** `experimental.instrumentationHook: true` is a reminder that this integration is version-coupled to Next 14; do not delete it as "probably unnecessary" without checking the installed Next.js major version first.
- **-** `sentry.client.config.ts` triggers a `@sentry/nextjs` deprecation warning at build time recommending a move to the `instrumentation-client.ts` convention. **Do not act on it yet:** that convention was introduced in Next.js **v15.3** (confirmed against Next's own docs) — this repo is pinned to 14.2.15, which does not load that filename at all, so renaming today would silently disable all client-side error capture. Revisit this only when the app upgrades to Next 15.3+ (or adopts Turbopack, which the warning also references).

## Addendum (2026-12-27, #759 — Next.js 16 + `@sentry/nextjs` v11)

Following the Next.js 16.5.3 foundation upgrade (#756 / PR #891), both deferred Next 14 constraints above are retired and the SDK moves to `@sentry/nextjs` v11 (`11.29.0`):

1. **`experimental.instrumentationHook` removed:** Already dropped in `next.config.mjs` by #891; `instrumentation.ts` runs automatically in Next.js 16.
2. **`sentry.client.config.ts` → `instrumentation-client.ts`:** With Next.js 16.5.3, client initialization moves to the native `instrumentation-client.ts` convention. Because `tracesSampleRate` stays `0`, do **not** export `onRouterTransitionStart = Sentry.captureRouterTransitionStart` (navigation tracing stays out of scope); `suppressOnRouterTransitionStartWarning: true` suppresses v11's build warning explicitly rather than relying on `silent: true`.
3. **Config import path:** `withSentryConfig` is imported from `@sentry/nextjs/config` in v11 (not `@sentry/nextjs`) so build-time config does not pull runtime SDK code into `next.config.mjs`.
4. **Explicit privacy gate (`dataCollection`):** `@sentry/nextjs` v11 replaces `sendDefaultPii` with `dataCollection`, and leaving `dataCollection` unset defaults to **permissive** collection. To preserve anonymized error reporting ("anonymized crash logs" in `messages/en.json`), `lib/sentry/shared.ts` enumerates every category exhaustively against `BrowserOptions["dataCollection"]` so future SDK updates adding new keys fail `type-check`: all runtime user/request/query/stack-variable/queue/graphQL/genAI/mcp fields are disabled (`httpBodies: []`, not `false`), keeping only `frameContextLines: 5` (source code context).
5. **Error-only bundle optimizations:** To address the ~404 KB uncompressed `@sentry/nextjs` client chunk flagged in #890 without adding lazy-loading complexity yet, `withSentryConfig` enables the v11 top-level `bundleSizeOptimizations` block (`excludeDebugStatements`, `excludeTracing`, `excludeReplayShadowDom`, `excludeReplayIframe`, `excludeReplayWorker`), preferred over deprecated `webpack.treeshake` because it covers both webpack and Turbopack. This keeps error capture (`captureException`, `captureRequestError`) intact while stripping dead tracing/replay/debug code (measured on `/ar/pages/1`: `404 KB` → `295.5 KB` raw / `87.0 KB` gz, `-26.9%`).

Core DSN-presence gating (no `NODE_ENV` branching) and errors-only scope (`tracesSampleRate: 0`, no replay) remain unchanged.
