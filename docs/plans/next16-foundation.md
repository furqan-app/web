---
title: "Next 16 foundation: Next + React 19 + next-intl 4 + ESLint 9 + async sweep"
type: chore
date: 2026-12-22
status: implemented
area: ci
issue: 756
---

# Next 16 foundation: Next + React 19 + next-intl 4 + ESLint 9 + async sweep

## Summary

Upgrade Furqan from Next.js `14.2.35` / React `18` / `next-intl` `^3.25.1` / ESLint `8.57.1` to Next.js `16.5.3` / React `19.3.1` / `next-intl` `4.17.4` / ESLint `9.39.5` (flat config) while retaining `next-auth@4.24.15`, `@sentry/nextjs@10.78.2`, and `@serwist/next@9.6.0` (with `--webpack`). Pull in the mandatory async `params`/`searchParams` sweep, async `getLogger()` (`await headers()` across async call sites, sync `logger` singleton for NextAuth's 2 synchronous framework logger hooks), async `getNotificationDeps()` across all 6 route callers, and a locale-preserving root + `[locale]` 404 fix that restores all `604` `/ar/pages/*` static pages.

## Root Cause / Approach

The `#755` compatibility spike, binary-search SSG isolation, and OpenCode DeepSeek plan review proved six facts on `origin/main @ 4c9ed440`:

1. `next-intl@3.25.1` does not declare Next 16 peer support; `next-intl@4.17.4` is required alongside Next 16 (and resolves its 2 medium Dependabot alerts).
2. `next-auth@4.24.15` already declares `next ^16` and React 19 peers (`v5` is still `5.0.0-beta.32`). `@serwist/next@9.6.0` is already latest with no Turbopack support (`--webpack` mandatory). `@sentry/nextjs@10.78.2` supports Next 16 without v11's broader default `dataCollection`.
3. `next lint` is removed in Next 16; `eslint-config-next@16.5.3` requires `eslint >= 9` and `typescript >= 4.8.4 < 6.1.0` (do NOT upgrade to TS 7). `.eslintrc.json` must migrate to ESLint 9 flat config.
4. Synchronous `params` (15 pages/layouts incl. `generateMetadata` in `share/verse` + 11 API/`ort` route handlers), synchronous `searchParams` (`app/[locale]/mushaf/page.tsx:14-17`), synchronous `getLogger()` (`lib/fq-logger/index.ts:20-21`), and synchronous `getNotificationDeps()` (`app/lib/notifications/deps.ts:25-26`, 6 route files) block both `tsc` and runtime on Next 16.
5. Root `app/not-found.tsx` calls `useTranslations()` outside `[locale]` without `setRequestLocale`, triggering `next-intl`'s `await headers()` fallback inside the root boundary and silently forcing every route in the entire app to `ƒ` Dynamic (`prerender-manifest.json` dropped to `1` route).
6. **`app/[locale]/not-found.tsx` delegates directly to `app/not-found.tsx`**, so hardcoding `messages/ar.json` inside `Custom404` would break English `/en/...` 404s. Extracting shared label-prop rendering keeps root 404 static (reading `ar` from `messages/ar.json`) while `app/[locale]/not-found.tsx` renders localized labels via `NextIntlClientProvider` (`useTranslations()`).

## Decision Tree / Algorithm

| Area | Decision | Why |
|---|---|---|
| Core majors | `next@16.5.3`, `react@19.3.1`, `react-dom@19.3.1`, `@types/react@19.3.4`, `@types/react-dom@19.3.0`, `next-intl@4.17.4`, `eslint@9.39.5`, `eslint-config-next@16.5.3`, `react-test-renderer@19.3.1`, `@types/react-test-renderer@19.3.1` | Clean `npm install` with zero fatal `ERESOLVE` errors; eliminates all `26` `next` + `2` `next-intl` Dependabot alerts (`28/32` total). |
| Retained majors | Keep `next-auth@4.24.15`, `@sentry/nextjs@10.78.2`, `@serwist/next@9.6.0`, `serwist@9.6.0`, `typescript@^5` | All declare Next 16 peer support; avoids beta auth rewrite, Sentry v11 default `dataCollection` risk, and TS 7 incompatibility. |
| Bundler | Add `--webpack` to `dev`, `build`, `build:local`, and `e2e:build` | Custom webpack (`@svgr/webpack`, `@tilawa/core`, `onnxruntime-web/all`, `@serwist/next@9.6.0`) requires `--webpack`; Next 16 defaults to Turbopack. |
| `next.config.mjs` | Remove `eslint` block and `experimental.instrumentationHook`; add `agentRules: false` and `experimental.agentUpgrade: false`; keep `experimental.cpus`, `headers()` RSC `no-store`, `globPublicPatterns`, `manifestTransforms`, and `webpack()` | `eslint` and `instrumentationHook` are removed/invalid in Next 16; `agentRules: false` / `agentUpgrade: false` prevent `next dev` from auto-mutating `AGENTS.md`; `cpus` is still valid; all other blocks enforce active ADRs. |
| `middleware.ts` | Keep `middleware.ts` as-is (do NOT rename to `proxy.ts`) | Preserves edge-compatible `next-auth/jwt` + `lib/fq-logger/edge` and strict pipe order (`withInit -> withRequestId -> withReaderPageGate -> withIntl -> withAuth`). |
| Root + Locale 404 | Extract shared `NotFoundView` taking `labels` props. `app/not-found.tsx` wraps it in `<DocumentShell locale="ar">` with `messages/ar.json` (zero `headers()`). `app/[locale]/not-found.tsx` (`"use client"`) reads localized `ar`/`en` labels from `NextIntlClientProvider`. Add `app/[locale]/[...rest]/page.tsx` calling `notFound()` so unmatched `/en/*` and `/ar/*` paths (e.g. `/en/nonexistent`) hit `app/[locale]/not-found.tsx` in the right locale | Eliminates the global dynamic bailout while preserving localized `/ar` and `/en` 404s per `decisions/i18n.md`. |
| Root `app/layout.tsx` (`DocumentShell`) | Calling `useLocale()` above `[locale]` forced every route dynamic even after fixing `app/not-found.tsx`. Extract `<html>`/`<body>`, fonts, metadata, viewport, and theme inline script into `app/components/DocumentShell.tsx`; make `app/layout.tsx` a pass-through (`return children;`) importing `globals.css`; render `<DocumentShell locale={locale}>` in `app/[locale]/layout.tsx` (keeping `div[dir]` for `e2e/tests/boundary-recovery.spec.ts`) | Preserves correct `<html lang>` and `<body dir>` for both `ar` and `en` and restores all `604` `/ar/pages/*` + `/en/pages/1` static pages. Architectural caveat: Next docs expect `<html>`/`<body>` in root layout; revisit with route groups if a future Next release enforces it. |
| `lib/fq-logger/index.ts` | Make `getLogger()` `async` (`await headers()`). Update all async call sites to `await getLogger()`. For NextAuth's 2 synchronous framework callbacks (`app/api/auth/options.ts:66-72`), use the already-exported synchronous `logger` singleton directly (no fire-and-forget `void getLogger().then(...)`) | Preserves `x-request-id` correlation in all async request paths while eliminating unhandled-rejection/request-scope loss risks in Node 22. |
| `getNotificationDeps()` | Make `getNotificationDeps()` `async` (`app/lib/notifications/deps.ts:25-26`) and `await` all 6 route handler files (10 call sites) | Keeps notification dispatch logs request-id correlated without calling sync `getLogger()`. |
| `async params` / `searchParams` | Type page/layout/route `params` and `searchParams` as `Promise<...>` and `await` them (incl. `generateMetadata` at `app/[locale]/share/verse/[surah]/[ayah]/page.tsx:39`); keep `generateStaticParams` parameter types synchronous | Required by Next 16; resolves the 50 `tsc` errors measured in `#755`. |
| Typegen / `type-check` | Update `package.json` `type-check` to run `next typegen && tsc --noEmit` and verify on a clean checkout (`rm -rf .next`) | Ensures Next 16 generated route/param types exist before `tsc` on clean CI runners. |
| ESLint | Migrate `.eslintrc.json` to native `eslint.config.mjs` (`eslint-config-next/core-web-vitals` + `eslint-config-next/typescript` + `globalIgnores` for `app/generated/`, `.next/`, `public/sw.js`); switch `lint` from `next lint` to `eslint app components lib i18n middleware.ts instrumentation.ts`. Disable the 5 new React Compiler rules (`set-state-in-effect`: 46, `refs`: 32, `immutability`: 5, `preserve-manual-memoization`: 3, `purity`: 2 — 88 hits total) to keep `#756` scoped; clean up all 20 unused `eslint-disable` warnings | `next lint` is removed in Next 16; keeps lint green (`0 errors, 0 warnings`) without rewriting 88 hooks in the upgrade PR. |
| Node version | Update `.github/workflows/ci.yml:35` and `.github/workflows/e2e.yml:46` to `node-version: 22`; update `.github/workflows/e2e.yml:17-18` (`.eslintrc.json` -> `eslint.config.mjs`); update `docs/deployment/hostinger.md:124` to `22.x` | Aligns CI and docs with Hostinger production (`22.x`) and Android workflows (`22`). |
| Vitest failures | Fix `next-intl` ESM resolution in `vitest.config.ts` (verify `test.server.deps.inline: ['next-intl']`), update `app/api/auth/options.test.ts:24-30` to async `getLogger` mock (+ test auth logger callbacks), fix `react-test-renderer@19` / cleanup errors across the 5 failing tests + `MemorizationListeningWave.test.tsx`, and assess `strip-json-import-attrs.test.mjs` | Keeps full unit test suite green under React 19 + Next 16 + `next-intl@4`. |
| Decision docs | Update `docs/architecture/decisions/observability.md:16` (`experimental.instrumentationHook`) and `docs/architecture/decisions/testing.md:43` (`.eslintrc.json` -> `eslint.config.mjs`, note `cpus` stays) | Keeps active decision docs aligned with shipped code. |

## Verified Test Cases

From `#755` spike measurements:
1. Unmodified `origin/main` + Next 16 -> `prerender-manifest.json` has `1` route (`/manifest.webmanifest`), `0` `/ar/pages/*`.
2. `await params` only (keeping `app/not-found.tsx` `useTranslations()`) -> still `1` route, `0` `/ar/pages/*`.
3. Plain `app/not-found.tsx` + `await params` + real `next.config.mjs` + real `middleware.ts` -> all `604` `/ar/pages/*` (`revalidate: 300`) + `['/en/pages/1']` (`revalidate: 300`) + `/ar`, `/en`, `/ar/search`, `/en/search`, `/ar/reader-not-found`, `/en/reader-not-found`, `/manifest.webmanifest` restored.
4. `tsc --noEmit` -> `50` known errors prior to sweep.

Hard post-implementation acceptance gates:
- Clean-checkout `rm -rf .next && npm run type-check` (with `next typegen`) passes with `0` errors.
- `npm run lint` (ESLint 9 flat config) passes cleanly with `0` warnings/errors.
- `npm test` (Vitest) passes with `0` failures and `0` uncaught errors.
- `npm run build:local` (with `--webpack`) exits `0`, produces `public/sw.js` containing `/ar/pages/1` and `/en/pages/1`.
- **Scripted `prerender-manifest.json` assertion**: confirms all `604` `/ar/pages/1..604` (`revalidate: 300`), `/en/pages/1` (`revalidate: 300`), zero `/en/pages/2..604`, plus `/ar`, `/en`, `/ar/search`, `/en/search`, `/ar/reader-not-found`, `/en/reader-not-found`, `/manifest.webmanifest`.
- Smoke test built server (`next start`): `/ar/pages/1`, `/en/pages/1`, `/ar`, `/en`, `/api/auth/providers`, `/sw.js`, `/manifest.webmanifest` return `200`; `/ar/pages/1` does **not** return `Cache-Control: private, no-cache, no-store`; `/en/nonexistent` renders English 404 (not Arabic).
- Playwright E2E: added catch-all localized 404 spec in `e2e/tests/boundary-recovery.spec.ts` (asserting HTTP 404, localized `/en`/`/ar` links, and restored `html[lang]`, `html[dir]`, and `.theme-*` class after hydration). Full Playwright E2E runs in CI.

## Files to Change

- `package.json`, `package-lock.json`, `tsconfig.json`, `next-env.d.ts` — upgrade Next 16, React 19, `next-intl` 4, ESLint 9, `eslint-config-next` 16, `react-test-renderer` 19 + types; add `--webpack` to `dev`, `build`, `build:local`, `e2e:build`; update `lint` to `eslint`; add `next typegen` to `type-check`; Next 16 auto-updates `tsconfig.json` (`jsx: react-jsx`, `target: ES2017`) and `next-env.d.ts`.
- `next.config.mjs` — remove `eslint` and `experimental.instrumentationHook`; add `agentRules: false` and `experimental.agentUpgrade: false`; keep `experimental.cpus`, `headers()`, `globPublicPatterns`, `manifestTransforms`, `webpack()`.
- `eslint.config.mjs` (new), `.eslintrc.json` (removed) — native ESLint 9 flat config with `globalIgnores`.
- `app/components/DocumentShell.tsx` (new), `app/layout.tsx`, `app/[locale]/layout.tsx` — shared `<html>`/`<body>` + fonts + metadata/viewport + theme script; pass-through root layout (`return children;`) importing `globals.css`; locale layout renders `<DocumentShell locale={locale}>` and keeps `div[dir]` for `e2e/tests/boundary-recovery.spec.ts`.
- `app/components/NotFoundView.tsx` (new), `app/components/ThemeClassSync.tsx` (new), `app/components/ThemeClassSync.test.tsx` (new), `app/hooks/use-theme.ts`, `app/not-found.tsx`, `app/[locale]/not-found.tsx`, `app/[locale]/[...rest]/page.tsx` (new) — shared `NotFoundView` taking `labels` + `locale`; `ThemeClassSync` restores `.theme-*`, `lang`, and `dir` on Next 16's `<html id="__next_error__">` 404 recovery shell using exported `getInitialTheme`/`applyThemeClass`; root reads `messages/ar.json` inside `<DocumentShell locale="ar">`; `[locale]` uses `useTranslations()` inside `NextIntlClientProvider`; `[...rest]` catch-all routes unmatched `/ar/*` and `/en/*` URLs to localized 404.
- `e2e/tests/boundary-recovery.spec.ts` — add test covering unmatched `/en/nonexistent` and `/ar/nonexistent` localized 404 links and restored `html[lang]`, `html[dir]`, and `.theme-*` class.
- `app/global-error.tsx`, `app/manifest.ts`, `app/middlewares/reader-page-gate-middleware.ts`, `app/components/reader/ReaderPager.tsx` — updated stale comments and removed unused `eslint-disable` comments.
- `scripts/webpack/strip-json-import-attrs.cjs`, `scripts/webpack/strip-json-import-attrs.test.mjs` — updated Next 14 comments; test asserts raw `@tilawa/core` dist files actually contain JSON import attributes and transformed output has zero remaining attributes and parses cleanly.
- `lib/fq-logger/index.ts` — make `getLogger()` `async` using `await headers()`.
- `app/api/auth/options.ts` — `await getLogger()` on async callbacks (lines 17, 30, 92, 107, 129); sync `logger` singleton on NextAuth's sync framework logger hooks (lines 66–72).
- `app/api/auth/options.test.ts` — update `getLogger` mock to async and verify logger callbacks.
- `app/api/mushaf/[grantId]/pages/[pageId]/marks/route.ts`, `app/api/mushaf/codes/redeem/route.ts`, `app/api/mushaf/codes/route.ts`, `app/api/mushaf/grants/[grantId]/route.ts`, `app/api/mushaf/grants/route.ts`, `app/api/quran/pages/[pageId]/marks/route.ts`, `app/api/webhooks/sentry/route.ts` — update `getLogger()` calls to `await getLogger()`.
- `app/lib/notifications/deps.ts` + all 6 callers: `app/api/cron/reminders/route.ts:42`, `app/api/notifications/daily-reminder/route.ts:115,174`, `app/api/notifications/device-tokens/route.ts:26,43`, `app/api/notifications/push-subscription/route.ts:43,65`, `app/api/notifications/test/route.ts:20`, `app/api/plans/[planId]/route.ts:51,84` — make `getNotificationDeps()` `async` and `await` every call site.
- Async `params` pages/layouts (15 files): `app/[locale]/layout.tsx`, `app/[locale]/page.tsx`, `app/[locale]/heart/page.tsx`, `app/[locale]/marks/page.tsx`, `app/[locale]/mushaf/page.tsx` (+ async `searchParams`), `app/[locale]/mushaf/[grant]/layout.tsx`, `app/[locale]/mushaf/[grant]/pages/[id]/page.tsx`, `app/[locale]/mushaf/[grant]/search/page.tsx`, `app/[locale]/pages/layout.tsx`, `app/[locale]/pages/[id]/page.tsx`, `app/[locale]/plans/page.tsx`, `app/[locale]/privacy/page.tsx`, `app/[locale]/reader-not-found/page.tsx`, `app/[locale]/search/page.tsx`, `app/[locale]/share/verse/[surah]/[ayah]/page.tsx` (incl. `generateMetadata` at line 39).
- Async `params` route handlers (11 files): `app/api/mushaf/[grantId]/pages/[pageId]/marks/route.ts`, `app/api/mushaf/grants/[grantId]/route.ts`, `app/api/plans/[planId]/progress/route.ts`, `app/api/plans/[planId]/route.ts`, `app/api/quran/juz/[juzNumber]/bounds/route.ts`, `app/api/quran/pages/[pageId]/bounds/route.ts`, `app/api/quran/pages/[pageId]/marks/route.ts`, `app/api/quran/recitations/[reciterId]/chapters/[chapterId]/route.ts`, `app/api/quran/verses/[verseKey]/route.ts`, `app/api/quran/verses/[verseKey]/stop-point/route.ts`, `app/ort/[...path]/route.ts` (+ `app/ort/[...path]/route.test.ts` if passing mock context).
- `vitest.config.ts` and spike-failing tests: `app/components/recitation/MemorizationListeningWave.test.tsx`, `app/components/plans/QuantityStepper.test.tsx`, `app/components/ui/__tests__/ui-primitives.test.tsx`, `app/components/QuranSafha.test.tsx`, `app/components/shell/NativeSignInErrorNotice.test.tsx`, `scripts/webpack/strip-json-import-attrs.test.mjs`, `app/components/plans/PlansWidget.smart-completion.test.tsx`, `app/lib/notifications/render-context.test.ts`.
- `.github/workflows/ci.yml`, `.github/workflows/e2e.yml`, `.github/workflows/android-debug.yml`, `.github/workflows/android-release.yml`, `docs/deployment/hostinger.md`, `README.md`, `AGENTS.md`, `docs/standards/styling.md`, `docs/architecture/decisions/{api,nav,observability,pwa,reader,recitation,rendering,sharing,testing}.md`, `docs/plans/INDEX.md`.

## Constraints

- Preserve ADR 0084: `ar` pre-renders all `604` pages (`revalidate = 300`); `en` pre-renders page `1` only + ISR behind `withReaderPageGate` (do NOT pre-render `604` pages per locale).
- Preserve `decisions/i18n.md`: localized `/ar` and `/en` 404s stay in their respective catalogues (do NOT render `/en` 404 in Arabic).
- Preserve `next.config.mjs` `headers()` RSC `no-store` rule (Hostinger cache poisoning fix).
- Preserve `middleware.ts` pipe order and static-asset `config.matcher` exclusions.
- Preserve Serwist `globPublicPatterns`, `manifestTransforms`, `NetworkOnly` ordering, and `/api/auth/session` 3s abort (`app/sw.ts`).
- Preserve DSN-gated Sentry with no `NODE_ENV` branching.
- Preserve 2-CPU local build cap (`experimental.cpus`).
- Never upgrade `typescript` to `7.x` (`eslint-config-next@16.5.3` rejects `>=6.1.0`).

## What NOT to Do

- Do NOT migrate to `next-auth@5` (`5.0.0-beta.32`) — tracked/revised in `#758`.
- Do NOT upgrade to `@sentry/nextjs@11` — broader default `dataCollection` requires an explicit privacy decision (`#759`).
- Do NOT switch to Turbopack or `@serwist/turbopack` — Serwist `9.6.0` requires `--webpack` (`#760`).
- Do NOT rename `middleware.ts` to `proxy.ts` in this PR (`proxy` is Node-runtime only and changes the edge auth/logger assumption).
- Do NOT use `void getLogger().then(...)` inside NextAuth's synchronous logger callbacks (Node 22 unhandled rejection risk).
- Do NOT hardcode `<html lang="ar">` for `/en` if `app/layout.tsx` `useLocale()` breaks static generation.
- Do NOT make `generateStaticParams`'s argument type a `Promise` — Next keeps `generateStaticParams({ params })` synchronous.
- Do NOT use `typescript.ignoreBuildErrors: true` in the final PR.

## Decisions Made

- Extract shared `NotFoundView` with `labels` props: `app/not-found.tsx` reads `messages/ar.json` directly (zero `headers()`), while `app/[locale]/not-found.tsx` uses `useTranslations()` inside `NextIntlClientProvider` (fixes Blocking #1 from OpenCode DeepSeek review).
- `lib/fq-logger/index.ts` `getLogger()` becomes `async` (`await headers()`), updating all async call sites to `await getLogger()`; NextAuth's 2 synchronous framework logger hooks (`app/api/auth/options.ts:66-72`) use the synchronous `logger` singleton directly (avoids unhandled rejections).
- `getNotificationDeps()` becomes `async` with all 6 route callers updated.
- Retain `next-auth@4.24.15`, `@sentry/nextjs@10.78.2`, `@serwist/next@9.6.0` during `#756`.
- Added `app/[locale]/[...rest]/page.tsx` catch-all calling `notFound()` so unmatched `/ar/*` and `/en/*` paths render localized 404s instead of falling back to root `app/not-found.tsx`.
- Extracted `app/components/DocumentShell.tsx` and turned `app/layout.tsx` into a pass-through (`return children;`) because calling `useLocale()` above `[locale]` forced every route dynamic under Next 16 + `next-intl@4`.
- Added `app/components/ThemeClassSync.tsx` (reusing `applyThemeClass`/`getInitialTheme` from `app/hooks/use-theme.ts` and `getLanguageDirection` from `app/utils/i18n.ts`) inside `NotFoundView.tsx` and passed `locale` for `/${locale}` and `/${locale}/mushaf` links after browser QA caught missing theme classes and OpenCode review flagged missing `lang`/`dir` attributes on Next 16's `__next_error__` 404 recovery shell.
- Disabled Next 16's automatic `AGENTS.md` mutations via `agentRules: false` and `experimental.agentUpgrade: false` in `next.config.mjs` (kept `AGENTS.md` free of auto-generated Next blocks).
- Disabled 5 React Compiler ESLint rules in `eslint.config.mjs` (88 pre-existing hits) to keep `#756` focused; triage in a follow-up issue.
