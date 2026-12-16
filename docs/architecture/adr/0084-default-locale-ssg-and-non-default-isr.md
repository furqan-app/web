# ADR 0084: Default-Locale Full SSG, Non-Default Locale On-Demand ISR, and Middleware Page-ID Gate

**Date:** 2026-12-16
**Status:** Accepted

## Context

Furqan's reader route (`app/[locale]/pages/[id]/page.tsx`) previously pre-rendered all 604 mushaf pages for every configured locale (`604 × N`, currently 1,208 pages for `ar` and `en`, taking ~4 minutes locally under `experimental.cpus = 2`). As Furqan prepares to scale to 10–20+ locales, `604 × N` build-time SSG becomes 6,040–12,080 pages per deploy, threatening CI/Hostinger build budgets and disk usage. Meanwhile, Quran content moved from MySQL to committed local static JSON under `public/quran/` (ADR 0078), eliminating per-request DB queries, and the PWA offline architecture already relies exclusively on precached `/{locale}/pages/1` fallback shells plus locale-independent JSON + fonts (ADR 0014 Addenda 3–10).

## Options Considered

**Option A — Page-1 SSG per locale + on-demand ISR (`2..604`) for all locales**
Build only `/{locale}/pages/1` for every locale (`1 × N` pages) and render `2..604` on demand via Next.js ISR (`dynamicParams = true`, `revalidate = 300`). Saves ~604 renders (~1–2 min) over Option B, but exposes the majority default locale (`ar`) to post-deploy cold renders while still requiring the exact same middleware hardening.

**Option B — Full 604-page SSG for default locale (`ar`) + page-1 SSG and on-demand ISR for all other locales**
Branch `generateStaticParams({ params })` on `params.locale === DEFAULT_LOCALE`: pre-render `1..MAX_MUSHAF_PAGES` for `ar` and `[{ id: "1" }]` for every non-default locale, with `dynamicParams = true`, `revalidate = 300`, and a mandatory middleware canonical-ID gate before App Router routing. Keeps build size flat at `604 + (N - 1)` (623 pages at 20 locales — half of today's 1,208) while preserving zero cold-render latency for `ar`.

**Option C — Move `/pages/[id]` outside `[locale]` (locale-agnostic reader route)**
Build 604 URLs total and resolve UI language/direction client-side. Conflicts with `next-intl` `localePrefix: "always"`, breaks existing `/{locale}/pages/*` URLs and Android Verified App Links, breaks Hostinger CDN caching without `Vary`, introduces RTL/LTR hydration flicker, and breaks per-locale PWA fallback shells.

## Decision

Adopt **Option B** with two non-negotiable invariants:

1. **Middleware canonical page-ID gate (required whenever `dynamicParams = true`):**
   In Next.js 14 App Router, calling `notFound()` inside an ISR route (`dynamicParams = true`, `revalidate = 300`) still caches the 404 entry to disk under `.next/server/app/<path>.html` + `.rsc` + `.meta`. Without an edge gate, enumerable invalid URLs (`/ar/pages/99999999`) cause unbounded disk/inode growth on Hostinger. Middleware therefore validates `/{locale}/pages/{rawId}` **before** App Router routing:

   | Incoming path under `/{locale}/pages/{rawId}` | Action | Disk write to `.next/server/app`? |
   |---|---|---|
   | Canonical integer `1..MAX_MUSHAF_PAGES` matching `/^[1-9]\d{0,2}$/` (query strings preserved) | Pass through to `withIntl` → App Router (`ar`: static HIT; non-default: on-demand ISR `MISS` → `HIT`) | Valid pages only (bounded to `604 × N`) |
   | Non-canonical / out-of-range / invalid (e.g. `0`, `605`, `01`, `1.5`, `1e2`, `0x10`, `%31`, `abc`, Arabic-Indic digits) or temporarily disabled `/pages/vertical` | `NextResponse.rewrite` to fixed non-ISR `/{locale}/reader-not-found` (preserving `x-request-id` and setting `X-NEXT-INTL-LOCALE`) → invokes `app/[locale]/not-found.tsx` inside `app/[locale]/layout.tsx` (HTTP 404 + localized "Return to Reading" link), keeping browser URL unchanged | **None (0 files)** |

   `app/[locale]/pages/[id]/page.tsx` also validates `id` with the same strict parser (`parseCanonicalPageId`) and calls `notFound()` as defense-in-depth.

2. **Single source of truth for locales (`i18n/locales.mjs`):**
   Every runtime and build-time consumer (`next.config.mjs`, `i18n/routing.ts`, `app/[locale]/layout.tsx`, `app/constants/offline.ts`, `app/sw.ts`, `app/lib/shell/app-links.ts`, `app/utils/i18n.ts`, `app/components/LanguageToggle.tsx`, `app/types/config.ts`) reads from a zero-dependency plain ESM module `i18n/locales.mjs`, with a Vitest assertion guarding `public/launch.html` and per-locale static assets (`messages/{locale}.json`, `public/offline-{locale}.html`, `public/quran/reciters-{locale}.json`) against drift.

## Consequences

- **+** Build-time reader pages drop immediately from 1,208 to 605 (~50% reduction) and stay flat at `604 + (N - 1)` even at 20+ locales.
- **+** Default locale (`ar`) retains 100% pre-built static HTML on disk after every deploy with zero cold-render latency.
- **+** Offline PWA reading and offline locale switching remain intact: all locale page-1 shells stay precached via `manifestTransforms`, and `LanguageToggle` uses `hardNavigateIfOffline` when offline.
- **+** Branded 404 UX and recovery links (`e2e/tests/boundary-recovery.spec.ts`) are preserved without exposing `.next/server/app` to unbounded 404 disk writes.
- **-** Non-default locales incur a fast local-JSON server render on the first cold visit to each page after a deploy (before Next.js + Hostinger CDN cache it); Option B introduces locale asymmetry that requires explicit E2E coverage on non-default locales against a production build.
- **-** `next start` on Hostinger must retain write permission on `.next/server/app` so on-demand ISR entries persist across requests (until the next deploy wipes `.next`).
- **-** Adding a new locale still adds ~57 KB gzipped to Serwist's install-time precache manifest for its fallback shells; if locale count grows large enough to threaten install reliability, lazy per-locale shell caching will be evaluated separately.
