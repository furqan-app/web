---
title: Scale Reader Static Pages Across Locales (Default-Locale SSG + Non-Default ISR + Unified Locale Config)
type: feature
date: 2026-12-16
status: implemented
area: rendering
issue: 234
adr: [0084]
---

# Scale Reader Static Pages Across Locales (Default-Locale SSG + Non-Default ISR + Unified Locale Config)

## Summary

Replace the `604 × N` build-time static generation of `/[locale]/pages/[id]` with default-locale (`ar`) full SSG (`1..604`) plus page-1-only SSG and on-demand ISR (`dynamicParams = true`, `revalidate = 300`) for all non-default locales. Pair this with a mandatory middleware canonical-ID gate (preventing Next.js 14 App Router from caching 404 pages to disk), temporarily gate `/[locale]/pages/vertical` via middleware without deleting its code, fix offline locale switching in `LanguageToggle`, and consolidate all hardcoded locale lists into a single zero-dependency source of truth (`i18n/locales.mjs`) with drift-detection tests.

## Root Cause / Approach

Building all 604 mushaf pages per locale currently generates 1,208 pages (~4 min locally at `experimental.cpus = 2`) and scales linearly to 6,040–12,080 pages at 10–20 locales. Because Quran content now loads from committed local static JSON (ADR 0078) and offline PWA mode already relies exclusively on precached `/{locale}/pages/1` shells + locale-independent page JSON/fonts (ADR 0014), non-default locales do not need 604 pre-rendered HTML documents at build time.

This plan implements **Option B** from [ADR 0084](../architecture/adr/0084-default-locale-ssg-and-non-default-isr.md):
1. **Default-locale full SSG + non-default page-1 SSG & on-demand ISR:** `generateStaticParams({ params })` in `app/[locale]/pages/[id]/page.tsx` returns `1..MAX_MUSHAF_PAGES` when `params.locale === DEFAULT_LOCALE`, and `[{ id: "1" }]` otherwise, with `dynamicParams = true` and `revalidate = 300`.
2. **Mandatory middleware canonical-ID gate:** A dedicated middleware step runs before `withIntl` to validate `/{locale}/pages/{rawId}` (and unprefixed `/pages/{rawId}`) against `/^[1-9]\d{0,2}$/` and `1..MAX_MUSHAF_PAGES`. Non-canonical/invalid IDs — and temporarily disabled `/pages/vertical` — are rewritten to `/{locale}/reader-not-found` so Next.js renders the branded localized `app/[locale]/not-found.tsx` (HTTP 404 + "Return to Reading" link) without ever hitting `[id]/page.tsx` or writing cached 404 files to `.next/server/app`.
3. **Defense-in-depth in-route validation:** `app/[locale]/pages/[id]/page.tsx` validates `locale` against `LOCALES` and `id` with a strict canonical parser (matching `app/[locale]/share/verse/[surah]/[ayah]/params.ts`) before calling `ReaderPage`, returning `notFound()` on invalid input.
4. **Unified single source of truth for locales:** Introduce zero-dependency `i18n/locales.mjs` (+ `i18n/locales.d.ts`) exporting `LOCALES`, `DEFAULT_LOCALE`, `RTL_LOCALES`, `LOCALE_METADATA`, and helper builders. Wire it into `next.config.mjs`, `i18n/routing.ts`, `app/[locale]/layout.tsx`, `app/types/config.ts`, `app/constants/offline.ts`, `app/sw.ts`, `app/lib/shell/app-links.ts`, `app/utils/i18n.ts`, and `app/components/LanguageToggle.tsx`. Guard `public/launch.html` and per-locale static assets (`messages/{locale}.json`, `public/offline-{locale}.html`, `public/quran/reciters-{locale}.json`) with a Vitest drift test.
5. **Offline `LanguageToggle` fix:** When `!navigator.onLine` on non-grant routes, `LanguageToggle` performs a hard document navigation (`hardNavigateIfOffline`) to `/${targetLocale}${pathname}${search}` so the service worker serves the precached target locale shell cleanly instead of failing an RSC soft-nav.

## Decision Tree / Algorithm

See the full build-time and middleware request-gate decision table in [ADR 0084 — Decision](../architecture/adr/0084-default-locale-ssg-and-non-default-isr.md#decision).

Additional middleware details:
- **Unprefixed `/pages/{rawId}`** (e.g. legacy `lastReadPage` redirect from `public/launch.html`): validate `rawId` with the same canonical check; if valid, pass through to `withIntl` (which redirects to `/{detectedLocale}/pages/{rawId}`); if invalid (or `vertical`), rewrite to `/{DEFAULT_LOCALE}/__not-found`.
- **Query strings** (`?highlight=2:255`, etc.): always preserved when passing valid requests through.
- **Temporarily disabled `/pages/vertical`**: kept in `app/[locale]/pages/vertical/page.tsx` with a clear comment pointing to the middleware gate, not deleted; blocked by the middleware gate (rewritten to `/{locale}/reader-not-found`) until re-enabled in a future task.

## Verified Test Cases

| Input / Scenario | Expected Outcome |
|---|---|
| Build with `ar` + `en` | `ar` pre-renders 604 pages (`1..604`); `en` pre-renders 1 page (`1`) + app shells; total reader pages drops from 1,208 to 605. |
| `GET /ar/pages/250` | HTTP 200, `x-nextjs-cache: HIT`, `Cache-Control` includes `s-maxage=300`. |
| `GET /en/pages/250?highlight=2:255` | First request renders on demand (`MISS`) from local `public/quran/` JSON with `?highlight=2:255` preserved and writes `.next/server/app/en/pages/250.{html,rsc,meta}`; second request returns `HIT`. |
| `GET /ar/pages/0`, `/en/pages/605`, `/en/pages/01`, `/en/pages/1.5`, `/en/pages/1e2`, `/en/pages/0x10`, `/en/pages/%31`, `/ar/pages/abc`, Arabic-Indic digits | Rewritten by middleware to `/{locale}/reader-not-found` → HTTP 404, branded `not-found.tsx` ("404" + "Return to Reading" link to `/{locale}/pages/1`), browser URL preserved, **zero** new files written under `.next/server/app`. |
| `GET /ar/pages/vertical` and `GET /en/pages/vertical` | Rewritten by middleware to `/{locale}/reader-not-found` → HTTP 404 (route file retained in codebase with comment for future re-enablement). |
| Offline PWA at `/ar/pages/250` → switch language to `en` via `LanguageToggle` | `hardNavigateIfOffline` triggers document navigation to `/en/pages/250`; SW serves precached `/en/pages/1`; `jumpGateScript` + `ReaderPager` land page 250 with English LTR chrome and zero Arabic/page-1 flash. |
| Unit drift test (`locales-consistency.test.ts`) | Fails CI if `public/launch.html` regex, `messages/{locale}.json`, `public/offline-{locale}.html`, or `public/quran/reciters-{locale}.json` diverges from `i18n/locales.mjs`. |

## Files to Change

- `i18n/locales.mjs` (new) + `i18n/locales.d.mts` (new) — zero-dependency single source of truth for `LOCALES`, `DEFAULT_LOCALE`, `RTL_LOCALES` (including future RTL scripts like `ar`, `ur`, `fa`, `he`), `LOCALE_METADATA`, and locale regex helper.
- `i18n/routing.ts` — consume `LOCALES` and `DEFAULT_LOCALE` from `i18n/locales.mjs`.
- `app/types/config.ts` — derive `Locale` type from `i18n/locales.mjs`.
- `app/utils/i18n.ts` — consume `RTL_LOCALES` from `i18n/locales.mjs`.
- `app/constants/offline.ts` — derive `FALLBACK_LOCALES` from `i18n/locales.mjs`.
- `next.config.mjs` — import `LOCALES` from `./i18n/locales.mjs` for `READER_FALLBACK_SHELL_LOCALES`, `offline-{locale}.html`, and `quran/reciters-{locale}.json` in `globPublicPatterns`.
- `app/sw.ts` — build `isSelfReaderPage` and `isAppShellPage` matchers from `FALLBACK_LOCALES` instead of hardcoded `(ar|en)`.
- `app/lib/shell/app-links.ts` — build `isSafeLocalePath` regex from `LOCALES` instead of hardcoded `(ar|en)`.
- `app/[locale]/layout.tsx` — derive `generateStaticParams()` from `routing.locales` instead of hardcoded `[{ locale: "en" }, { locale: "ar" }]`.
- `app/components/LanguageToggle.tsx` — derive language list from `LOCALE_METADATA` in `i18n/locales.mjs`; use `hardNavigateIfOffline` when offline on non-grant paths.
- `app/middlewares/reader-page-gate-middleware.ts` (new) + `middleware.ts` — add canonical page-ID gate ahead of `withIntl`, rewriting invalid `/{locale}/pages/{rawId}` (and `/pages/vertical`) to `/{locale}/reader-not-found` without touching ISR.
- `app/[locale]/pages/[id]/page.tsx` — branch `generateStaticParams({ params })` (`DEFAULT_LOCALE` → `1..MAX_MUSHAF_PAGES`, others → `[{ id: "1" }]`), set `dynamicParams = true`, keep `revalidate = 300`, add strict canonical ID + locale validation (`notFound()` defense-in-depth).
- `app/[locale]/pages/vertical/page.tsx` — add top comment noting it is temporarily gated in `reader-page-gate-middleware.ts` until vertical mode is revived.
- `app/utils/reader-page-id.ts` (new, or shared helper) — strict canonical page-ID parser (`parseCanonicalPageId`) shared between middleware and `page.tsx`, matching `parseSegment`'s `/^[1-9]\d{0,2}$/` discipline + `1..MAX_MUSHAF_PAGES` range check.
- `app/__tests__/locales-consistency.test.ts` (new) — Vitest unit tests verifying `i18n/locales.mjs` parity with `public/launch.html`, `messages/*.json`, `public/offline-*.html`, `public/quran/reciters-*.json`, `RTL_LOCALES`, `parseCanonicalPageId`, and `generateStaticParams` branching.
- `app/middlewares/__tests__/reader-page-gate-middleware.test.ts` (new) — Vitest unit tests for valid IDs, query preservation, invalid/non-canonical IDs (`0`, `605`, `01`, `1.5`, `1e2`, `0x10`, `%31`, `abc`, Arabic-Indic digits), and `/pages/vertical`.
- `e2e/tests/boundary-recovery.spec.ts` — extend boundary 404 coverage with non-canonical IDs (`01`, `1.5`, `1e2`) and `/pages/vertical` 404 check.
- `e2e/tests/locale-switching.spec.ts` — add production-build E2E test for on-demand non-default locale page (`/en/pages/250`) and offline `ar ↔ en` language toggle preserving page number.
- `docs/architecture/adr/0084-default-locale-ssg-and-non-default-isr.md` — new ADR (created with this plan).
- `docs/architecture/decisions/rendering.md` & `docs/architecture/DECISIONS.md` — amended static generation invariant (updated with this plan).

## Constraints

- **Middleware gate is non-negotiable** (ADR 0084): never enable `dynamicParams = true` on `app/[locale]/pages/[id]/page.tsx` without the middleware rewrite gate in place.
- **Keep `revalidate = 300`** on `app/[locale]/pages/[id]/page.tsx` (ADR 0035 — Hostinger CDN edge-cache poisoning bound).
- **Keep `manifestTransforms` for fallback shells** in `next.config.mjs` — never move them to `additionalPrecacheEntries` or `globPublicPatterns` (ADR 0014 Addendum 8).
- **Do not use `hardNavigateIfOffline` on grant paths** (`/{locale}/mushaf/...`) in `LanguageToggle` — grants are online-only per `app/utils/platform.ts`.
- **Keep `i18n/locales.mjs` zero-dependency plain ESM** so `next.config.mjs`, `app/sw.ts`, TypeScript, and Vitest can all import it cleanly without pulling in `next-intl` or React.
- **No `next/navigation` `useSearchParams()` in `LanguageToggle`** — keep reading `window.location.search` at click time to avoid CSR/Suspense bailouts on statically generated pages.

## What NOT to Do

- **Do NOT return a bare `new NextResponse(null, { status: 404 })` from middleware** — that bypasses `app/[locale]/not-found.tsx`, breaking the branded 404 page, the "Return to Reading" recovery link, and `e2e/tests/boundary-recovery.spec.ts`. Always rewrite to `/{locale}/reader-not-found`.
- **Do NOT move `/pages/[id]` outside `[locale]` (Option C)** — conflicts with `next-intl`, breaks URLs/App Links/CDN caching, and introduces RTL/LTR flicker.
- **Do NOT delete `app/[locale]/pages/vertical/page.tsx`** — user requested keeping the code intact and only gating access for now so it can be revived later.
- **Do NOT add a post-deploy warmer** — `revalidate = 300` makes sweeping all pages incoherent and recreates full static disk cost.
- **Do NOT touch `public/quran/` or `app/sw.ts`'s `PAGES_CACHE_VERSION`** — page JSON and font caches remain completely unchanged and locale-independent.

## Decisions Made

- **Option B chosen over Option A** after second-opinion review (`opencode/deepseek-v4.1-flash-free`, `max` reasoning): at 20 locales Option B builds only 623 pages (half of today's 1,208) while preserving zero cold-render latency for `ar`, with identical hardening requirements.
- **Sweep finding 1 (`e2e/tests/boundary-recovery.spec.ts`):** Existing E2E tests assert the branded `not-found.tsx` UI ("404" text + `<a href="/ar/pages/1">`) on `/ar/pages/0`, `/en/pages/605`, and `/ar/pages/999`. Middleware therefore rewrites invalid IDs to `/{locale}/reader-not-found` instead of returning a bare 404 response.
- **Sweep finding 2 (`app/[locale]/pages/vertical/page.tsx`):** Discovered existing sibling route under `app/[locale]/pages/`. User confirmed `/pages/vertical` has been broken for a while and should be gated (blocked) now while keeping its code in the repo for future revival.
- **Sweep finding 3 (`app/components/LanguageToggle.tsx`):** Currently uses `router.push` without `hardNavigateIfOffline`, making offline locale switching fragile; fixed in this plan while keeping all locale shells precached.
- **Pre-production Hostinger verification (to run on `stg` after merge):** Confirm runtime write permissions on `.next/server/app`, verify `x-nextjs-cache: MISS → HIT` on `/en/pages/250`, verify 0 files written on 100 invalid URLs, and verify `Cache-Control: s-maxage=300` through Hostinger CDN.
