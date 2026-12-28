---
title: Next 16 Auth Verification, proxy.ts Migration, App Router Sweep & Hardening
type: chore
date: 2026-12-28
status: implemented
area: api
issue: 758
---

# Next 16 Auth Verification, proxy.ts Migration, App Router Sweep & Hardening

## Summary

Completes the remaining three subtasks of Epic #754 (`#758`, `#761`, `#762`) in a single PR on top of `origin/main @ f5da47d3` (including Epic `#896`): keeps `next-auth@4.24.15` (npm `latest` stable; skips `5.0.0-beta.32` per the stable-only dependency policy), fixes a relative-URL `NextResponse.redirect()` bug in `app/middlewares/auth-middleware.ts`, migrates `middleware.ts` to Next 16's `proxy.ts` Node.js runtime convention (keeping `edgeLogger` to avoid pulling `pino` into the proxy bundle), finishes the App Router sweep (verified async `params`/`searchParams`/`headers()`, `revalidate = 300`, boundaries, `next/font`, and mushaf constants), cleans up the stale `icon.svg` references, adds contract tests covering auth and App Router invariants, updates docs, and verifies build, lint, type-check, targeted Vitest, and live production SW/route checks.

## Root Cause / Approach

- **Audit of `origin/main @ 70791895`:**
  - PR `#891` (`#756`) already landed `next@16.5.3`, `react@19.3.1`, async `params`/`searchParams` on all 15 pages/layouts and 11 API route handlers, async `getLogger()`/`getNotificationDeps()`, and `not-found.tsx` `headers()` isolation.
  - PR `#892` (`#759`) migrated `@sentry/nextjs` to v11.
  - PR `#893` (`#757` + `#760`) bumped `next-intl@4.17.5`, verified Serwist 9.6.0, fixed React 19 inline `<script>` warnings via `InlineScript`, and added `sw-contract.test.ts` and `i18n-catalog-parity.test.ts`.
- **`#758` (Auth):** `next-auth` npm `latest` is `4.24.15` (already installed, Next 16 & React 19 compatible); `5.0.0-beta.32` is beta and excluded by policy. Fix `app/middlewares/auth-middleware.ts:50` where `NextResponse.redirect(\`/api/auth/signin?callbackUrl=${pathname}\`)` uses a relative URL (throws `TypeError: Invalid URL` in Next.js) to use `new URL(\`/api/auth/signin?callbackUrl=${encodeURIComponent(pathname)}\`, req.url)`. Add `app/__tests__/auth-contract.test.ts` covering `next-auth` stable pin, `protectedRoutes` coverage of `extractUser` API routes, `getServerSession` exclusion from layouts wrapping the 604 pages, grant guard redirects, and `jsonResponse()` discipline (pipe order stays asserted in `app/__tests__/sw-contract.test.ts`).
- **`#761` (App Router & `proxy.ts`):** Rename root `middleware.ts` to `proxy.ts` using Next 16's `proxy.ts` Node.js runtime convention (no deprecation warning). Keep `export default pipeMiddlewares([...])` and `export const config` (or verify `export const proxy` requirement against installed `next@16.5.3` docs in `node_modules/next/dist/docs/`). Keep `edgeLogger` in `auth-middleware.ts` so `pino`/`pino-pretty` stay out of the proxy bundle. Add `app/__tests__/app-router-contract.test.ts` verifying `revalidate = 300`, `dynamicParams = true`, `generateStaticParams`, no un-awaited `params`/`searchParams`/`headers()`, `not-found.tsx` theme/plain-`<a>` rules, `next/font` wiring, and separate `DEFAULT`/`SEEDED`/`CANONICAL`/`PRECACHE` mushaf constants.
- **`#762` (Hardening & Docs):** Remove stale `icon.svg` entries (file no longer exists on disk) from `proxy.ts` matcher, `next.config.mjs` `globPublicPatterns`, and `docs/architecture/decisions/pwa.md`. Update `package.json` `lint` target from `middleware.ts` to `proxy.ts`, update `sw-contract.test.ts` and `i18n-catalog-parity.test.ts` to read `proxy.ts`, update active decision/standard/plan docs (`docs/architecture/decisions/api.md`, `docs/architecture/decisions/pwa.md`, `docs/workflow/check-fq-standards.md` if applicable, `docs/deployment/hostinger.md` Next.js version note), audit `app/[locale]/layout.tsx` network budget, and run live production build + SW + route QA.

## Decision Tree / Algorithm

| Area | Condition | Action |
| --- | --- | --- |
| `#758` dependency | `next-auth` latest stable is `4.24.15`; `5.0.0-beta.32` is beta | Stay on `next-auth@4.24.15`; do not migrate to v5 beta |
| `#758` redirect | Unauthenticated non-JSON request to protected API route | `NextResponse.redirect(new URL(\`/api/auth/signin?callbackUrl=${encodeURIComponent(pathname)}\`, req.url))` |
| `#761` entry file | `middleware.ts` deprecated in Next 16 | Rename to `proxy.ts` (verify default vs named `proxy` export against installed `next@16.5.3` docs) |
| `#761` logger | `proxy.ts` runs on Node.js runtime | Keep `edgeLogger` in `auth-middleware.ts` (avoids bundling `pino`/`pino-pretty` in proxy) |
| `#762` `icon.svg` | `public/icon.svg` does not exist on disk | Remove `icon.svg` from `proxy.ts` matcher, `next.config.mjs` `globPublicPatterns`, and `docs/architecture/decisions/pwa.md` |
| Verification | Local vs CI | Run `lint`, `type-check`, targeted Vitest, `e2e:build`, and live prod SW/route QA locally; full Vitest + Playwright run in CI |

## Verified Test Cases

- Unauthenticated non-JSON `GET /api/plans` → redirects to absolute `http://localhost:3000/api/auth/signin?callbackUrl=%2Fapi%2Fplans` (no `TypeError: Invalid URL`).
- Unauthenticated JSON `POST /api/marks` → returns HTTP 200 envelope `{ success: false, code: 401 }`.
- Authenticated `POST /api/marks` with Arabic name + spoofed `user` header → strips incoming `user`, forwards percent-encoded trusted token via `NextResponse.next({ request: { headers } })`.
- `app/[locale]/layout.tsx` and `app/[locale]/pages/*` never call `getServerSession`.
- `next build --webpack` produces zero `middleware` deprecation warnings, `640` static pages, `.next/prerender-manifest.json` keeps `604` `/ar/pages/*` + `/en/pages/1` (`revalidate: 300`), and `public/sw.js` omits `icon.svg`, fonts, and `public/quran/pages/`.

## Files to Change

- `proxy.ts` (renamed from `middleware.ts`) — Next 16 Node.js proxy convention; remove stale `icon\\.svg` exclusion.
- `app/middlewares/auth-middleware.ts` — fix relative `NextResponse.redirect()` URL; update comment for `proxy.ts`.
- `app/middlewares/auth-middleware.test.ts` — unit tests for redirect URL, JSON 401 envelope, header stripping, ByteString encoding, and pass-through.
- `app/__tests__/auth-contract.test.ts` — auth contract tests (`next-auth` stable pin, `protectedRoutes` coverage of all `extractUser` API routes, `getServerSession` scoping, grant guard redirects, `jsonResponse()` discipline).
- `app/__tests__/app-router-contract.test.ts` — App Router contract tests (`revalidate = 300`, `dynamicParams = true`, `generateStaticParams`, no un-awaited `params`/`searchParams`/`headers()`, `not-found.tsx` theme/plain-`<a>` rules, `next/font`, separate `DEFAULT`/`SEEDED`/`CANONICAL`/`PRECACHE` mushaf constants).
- `app/__tests__/sw-contract.test.ts` — read `proxy.ts` instead of `middleware.ts`; preserve pipe order + static exclusions; drop `icon.svg` assertion; guard `#896` ADR 0086 `NetworkOnly` rules.
- `app/__tests__/i18n-catalog-parity.test.ts` — read `proxy.ts` instead of `middleware.ts`.
- `package.json` — update `lint` script from `middleware.ts` to `proxy.ts`.
- `next.config.mjs` — remove stale `'icon.svg'` from `globPublicPatterns`.
- `app/[locale]/pages/[id]/page.tsx`, `app/api/marks/route.ts`, `app/api/mushaf/codes/route.ts`, `app/api/quran/pages/[pageId]/marks/route.ts`, `app/manifest.ts`, `lib/fq-logger/edge.ts`, `lib/fq-logger/index.ts` — update `middleware.ts` comments to `proxy.ts`.
- `docs/architecture/decisions/{api,i18n,observability,pwa}.md`, `docs/standards/api-conventions.md`, `docs/workflow/check-fq-standards.md` — update `middleware.ts` → `proxy.ts` references, remove `icon.svg`, preserve ADR 0086.
- `docs/plans/next16-auth-router-hardening.md` & `docs/plans/INDEX.md` — this plan and regenerated index.

## Constraints

- Never install prerelease/beta/preview packages (`next-auth@5.0.0-beta.32` is excluded).
- Never call `getServerSession` in `app/[locale]/layout.tsx` or any layout wrapping the 604 pages.
- Preserve ADR 0084 (`ar` 604 static pages + `en` page 1 + ISR `revalidate = 300` behind `withReaderPageGate`).
- Preserve `next.config.mjs` RSC `no-store` header and Serwist `globPublicPatterns` / `manifestTransforms` / `NetworkOnly` ordering / `/api/auth/session` 3s abort.
- Preserve `DEFAULT_MUSHAF_ID`, `SEEDED_WORDS_MUSHAF_ID`, `CANONICAL_PAGE_MUSHAF_ID`, and `PRECACHE_MUSHAF_ID` as distinct constants (ADR 0066).
- Never touch local uncommitted changes in the main repo checkout.

## What NOT to Do

- Do NOT upgrade to `next-auth@5.0.0-beta.32`.
- Do NOT switch `auth-middleware.ts` to `pino`/`nodeLogger` in this PR (keep `edgeLogger` minimal).
- Do NOT reintroduce visual baseline screenshot diffing (removed per ADR 0022).
- Do NOT run full Vitest or Playwright suites locally (rely on CI; run targeted tests + production build + live SW/route QA locally).

## Decisions Made

- Combine `#758`, `#761`, and `#762` into one PR per user directive.
- Stay on `next-auth@4.24.15` (latest stable).
- Migrate `middleware.ts` to `proxy.ts` now while keeping `edgeLogger` in `auth-middleware.ts`.
- Remove stale `icon.svg` entries (absent from `public/`).
