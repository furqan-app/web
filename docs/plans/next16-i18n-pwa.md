---
title: "Next 16 i18n & PWA verification, next-intl patch, and contract tests"
type: chore
date: 2026-12-27
status: implemented
area: pwa
issue: 757
---

# Next 16 i18n & PWA verification, next-intl patch, and contract tests

Covers both **#757** (`next-intl` v4 migration verification) and **#760** (`@serwist/next` / `serwist` verification) in one PR, unblocked by #756 (#891) and #759 (#892).

## Summary

Both major-compat bumps already landed on `origin/main` in #891 (`next-intl@4.17.4`, `@serwist/next@9.6.0`, `serwist@9.6.0`, `--webpack`). This task enforces the team's **latest stable only (no prerelease/preview)** policy — staying on `@serwist/next@9.6.0` / `serwist@9.6.0` instead of `10.0.0-preview.14` — patches `next-intl` from `4.17.4` to latest stable `4.17.5`, removes 10 orphaned empty top-level duplicate keys from `messages/en.json`, corrects one stale `NetworkFirst` comment in `app/sw.ts`, adds targeted unit tests locking down the i18n catalog/wiring and Serwist/SW invariants, and runs production-build + `public/sw.js` + `prerender-manifest.json` + browser QA verification.

## Root Cause / Approach

Read-only audit of `origin/main @ 182b3e1f` found:

1. **No direct prereleases anywhere** in `origin/main:package.json` or `package-lock.json` (only two upstream transitive pins inside dev tooling: `eslint-plugin-react/node_modules/resolve@2.0.0-next.5` and `gensync@1.0.0-beta.2`).
2. **Packages vs npm `latest` stable:** `next@16.5.3`, `react@19.3.1`, `react-dom@19.3.1`, `@sentry/nextjs@11.29.0`, `@serwist/next@9.6.0`, `serwist@9.6.0`, `next-auth@4.24.15`, and `eslint-config-next@16.5.3` match `latest`. Only `next-intl` is one patch behind (`4.17.4` -> `4.17.5`). `@serwist/next@10.0.0-preview.14` is a preview release and must not be installed.
3. **`next-intl` v4 APIs already adopted:** `i18n/routing.ts` uses `defineRouting` + `createNavigation`; `i18n/request.ts` uses `await requestLocale`; all `[locale]` async pages/layouts call `setRequestLocale`; zero deprecated v3 APIs (`unstable_setRequestLocale`, `createSharedPathnamesNavigation`, `createLocalizedPathnamesNavigation`) exist.
4. **Orphaned empty keys in `messages/en.json` lines 900–909:** `overline`, `title`, `tagline`, `recommendedSurahs`, `searchLabel`, `searchPlaceholder`, `searchClear`, `noMatches`, `verseSearchHint`, and `viewingChipGeneric` are empty top-level duplicates; all active callers are namespaced (`home.*`, `privacy.*`, `reader.viewingChipGeneric`, `tafsir.*`, `offlineTafsir.*`).
5. **Stale comment in `app/sw.ts:679`:** describes `isSelfReaderPage` as `NetworkFirst` instead of the ADR 0014 Addendum 4/6 `CacheFirst` + four-row decision tree.
6. **Missing automated contract tests:** no unit test currently locks down `app/sw.ts` rule ordering (`NetworkOnly` ahead of `...defaultCache`, 3s `/api/auth/session` `AbortController`, `request.mode === "navigate"` guards, `activate` stale-cache cleanup), `next.config.mjs` Serwist pins (`globPublicPatterns`, `manifestTransforms`, never `additionalPrecacheEntries`), or `messages/{ar,en}.json` key/empty-string parity.

## Decision Tree / Algorithm

| Area | Decision | Reason |
|---|---|---|
| `next-intl` | Bump `4.17.4` -> `4.17.5` (latest stable) | Single patch behind `latest`; no breaking changes; keeps v4 runtime verified. |
| `@serwist/next` / `serwist` | Stay on `9.6.0` with `--webpack` | Latest stable; `10.0.0-preview.14` is preview (violates stable-only policy). |
| `messages/en.json` | Delete 10 orphaned empty top-level duplicate keys (lines 900–909) | Eliminates dead key-parity noise without changing any active UI copy. |
| `app/sw.ts` | Fix stale `NetworkFirst` comment at line 679; change logic only if build/QA reveals a real defect | All invariants already match `decisions/pwa.md`. |
| Unit tests | Add `app/__tests__/sw-contract.test.ts` and extend `app/__tests__/locales-consistency.test.ts` (or dedicated `app/__tests__/i18n-catalog-parity.test.ts`) | Locks down ADR 0014, 0049, 0060, 0061, 0066, 0080, 0084, 0085 and prevents orphaned/missing i18n keys. |
| Verification | Fresh `npm install`, `type-check`, `lint`, targeted Vitest, local prod build (`next build --webpack`), inspect `public/sw.js` & `.next/prerender-manifest.json`, browser QA (ar/en + clean console + offline SW checks) | Proves runtime parity for both #757 and #760 on Next 16.5.3. |

## Verified Test Cases

- `messages/ar.json` vs `messages/en.json` key parity after removing the 10 empty top-level `en.json` keys: only the intentional Arabic ICU plural subkeys under `notifications.types.plansDailyReminder.{multipleTasks,singlePage}` differ; zero empty-string values in either catalog; zero missing `en` keys referenced by `ar` (outside Arabic-only plural categories).
- `public/sw.js` after production build: contains `/{ar,en}/pages/1`, `/{ar,en}`, `/{ar,en}/marks`, `/{ar,en}/search`, `launch.html`, `offline-{ar,en}.html`, `quran/chapters.json`, `quran/search-index.json`, `quran/verse-pages/*.json`, `quran/reciters-{ar,en}.json`, icons; contains **zero** `fonts/v1`, `fonts/v2`, `fonts/v4`, or `quran/pages/` precache entries.
- `.next/prerender-manifest.json` after production build: contains all `604` `/ar/pages/*` routes plus `/en/pages/1` with `revalidate: 300`.
- `middleware.ts` preserves pipe order (`withInit -> withRequestId -> withReaderPageGate -> withIntl -> withAuth`) and matcher exclusions (`launch.html`, `offline-[a-z-]+\.html`, `sw.js`, `manifest.webmanifest`, `icons/*`, `fonts/*`, `quran/*`, `ort/*`).
- Browser QA on production build: `/ar`, `/en`, `/ar/pages/1`, `/en/pages/1`, `/ar/plans`, `/en/plans`, `/ar/search`, `/en/search` render with right `lang`/`dir`, localized numerals/plurals, and zero `MISSING_MESSAGE` / deprecation errors in console; service worker registers cleanly and serves offline fallback shells when offline.

## Files to Change

- `package.json` & `package-lock.json` — bump `next-intl` to `^4.17.5`.
- `messages/en.json` — remove the 10 orphaned empty top-level duplicate keys (`overline`, `title`, `tagline`, `recommendedSurahs`, `searchLabel`, `searchPlaceholder`, `searchClear`, `noMatches`, `verseSearchHint`, `viewingChipGeneric`).
- `app/sw.ts` — fix stale `NetworkFirst` comment on line 679 (no behavioral change unless build/QA surfaces a real bug).
- `app/components/InlineScript.tsx` & `app/components/InlineScript.test.tsx` — shared Server Component wrapping synchronous parse-time inline `<script>` tags inside `<span hidden suppressHydrationWarning dangerouslySetInnerHTML={...} />` with case-insensitive `</script` escaping, fixing React 19's client-side `<script>` Console Error on soft navigation without breaking pre-paint execution.
- `app/components/reader/ReaderPage.tsx` — use `InlineScript` for `jumpGateScript` and `coverRevealScript` (ADR 0014 Addendum 7 / ADR 0065).
- `app/[locale]/share/verse/[surah]/[ayah]/page.tsx` — use `InlineScript` for the redirect script.
- `app/middlewares/intl-middleware.ts` — hoist `createMiddleware(routing)` to module scope.
- `messages/ar.json` — add missing `zero` plural category to `notifications.types.plansDailyReminder.singlePage`.
- `app/__tests__/sw-contract.test.ts` — new unit test verifying `app/sw.ts`, `next.config.mjs`, and `middleware.ts` PWA/SW invariants (with `NetworkOnly`, `AUTH_SESSION_NETWORK_TIMEOUT_MS = 3000`, and `PRECACHE_MUSHAF_ID` checks; no lock-in on missing `public/icon.svg`).
- `app/__tests__/i18n-catalog-parity.test.ts` — new unit test verifying `messages/{ar,en}.json` parity (allowing Arabic-only ICU plural subkeys), non-empty values, and `next-intl` v4 API usage (no deprecated v3 imports).
- `docs/plans/next16-i18n-pwa.md` & `docs/plans/INDEX.md` — this plan and regenerated index.

## Constraints

- **Stable-only dependencies:** never upgrade to `preview`/`beta`/`alpha`/`rc`/`canary` releases; stop and ask the user before moving above `latest` stable.
- `ar` default, RTL direction via `app/utils/i18n.ts`, six-category ICU plurals for counting strings in `messages/ar.json`, Arabic-Indic date numerals via `ar-u-nu-arab` (`decisions/i18n.md`).
- Domain-agnostic `components/ui/` stays translation-free (props only).
- `middleware.ts` pipe order and static-asset matcher exclusions stay unchanged (`decisions/api.md`).
- Never unconditionally precache page fonts or page JSON for regular visitors; `globPublicPatterns` stays pinned to the app shell; reader/app shells enter via `manifestTransforms` only (`decisions/pwa.md`).
- `PRECACHE_MUSHAF_ID` stays independent of `DEFAULT_MUSHAF_ID` (ADR 0066); deferred count walk stays; `NetworkOnly` rules and 3s `/api/auth/session` abort stay ahead of `...defaultCache`.
- All `604` `/ar/pages/*` routes + `/en/pages/1` (`revalidate: 300`) stay statically generated/ISR.
- Serwist is disabled in dev; verify PWA behavior against a production build (`next build --webpack` + `next start`).

## What NOT to Do

- Do not install `@serwist/next@10.0.0-preview.14`, `serwist@10.0.0-preview.14`, or `next-auth@5` beta.
- Do not switch away from `--webpack` to Turbopack.
- Do not rename `middleware.ts` to `proxy.ts` (tracked in #761).
- Do not modify `components/ui/*` or fix pre-existing inline data-field locale ternaries (tracked in #767).
- Do not alter copy beyond deleting the 10 dead empty duplicate keys in `messages/en.json`.
- Do not touch bulk-download UX, tajweed opt-in precache, or `PAGES_CACHE_VERSION`.
- Do not run full Vitest or full Playwright E2E suites locally by default (CI runs them).

## Decisions Made

- **Combine #757 and #760 into one PR (`chore/757-760-next16-i18n-pwa`):** user requested combining both remaining verification tasks since #891 already landed both major/minor bumps.
- **Stable-only dependency rule (user directive, 2026-12-27):** always target `latest` stable; never install prerelease/preview/beta versions; stop and ask if any doc/plan suggests one. Audited `origin/main` lockfile: zero direct prereleases.
- **Keep `eslint@9.39.5`:** `eslint@10.17.0` is outside #757/#760 scope.
- **Step 3b verification sweep:**
  - *Existing tests:* only `app/components/MarkModal.test.ts:177` and `app/components/plans/plans-ui.test.ts:4` import `messages/en.json`; neither reads any of the 10 empty top-level duplicate keys. No unit test currently checks `app/sw.ts` or `next.config.mjs` Serwist pins.
  - *Service worker:* no new `GET /api/*` client reads are added.
  - *Offline signals:* neither `useSession()` nor `navigator.onLine` behavior changes.
  - *UI affordances:* no UI controls are moved or removed.
- **Verification results (2026-12-27):**
  - Targeted Vitest (`6` files, `102` tests): passed — including new `app/__tests__/sw-contract.test.ts` (6 tests) and `app/__tests__/i18n-catalog-parity.test.ts` (5 tests).
  - During test authoring, confirmed `components/ui/number-combobox.tsx` and `components/ui/time-combobox.tsx` import `useLocale` (for digit/time formatting) and NOT `useTranslations`/`getTranslations`; scoped the test to the documented `decisions/i18n.md` rule (no translation hooks in `components/ui/`). Pre-existing AM/PM ternary in `time-combobox.tsx` remains out of scope (#767).
  - `npm run type-check` (`next typegen && tsc --noEmit`) and `npm run lint`: 0 errors, 0 warnings.
  - `npm run e2e:build` (`next build --webpack`): passed (`640/640` static pages in `34.0s`); `.next/prerender-manifest.json` has `620` routes (`604` `/ar/pages/*` + `/en/pages/1`, `revalidate: 300`). Harmless new webpack cache warning emitted by `next-intl@4.17.5` transitive `@eloqnt/messages/dist/format-DTerskjh.mjs` dynamic `import()`.
  - `public/sw.js` (`65,356` bytes, `165` precache entries): all expected app shells (`/ar`, `/en`, `/ar/marks`, `/en/marks`, `/ar/search`, `/en/search`, `/ar/pages/1`, `/en/pages/1`, `/launch.html`, `/offline-{ar,en}.html`, `quran/{chapters,search-index,reciters-*,verse-pages/*}.json`, `/icons/*`) present; zero `/fonts/v1|v2|v4/` or `public/quran/pages/` precache leaks. Note: `public/icon.svg` no longer exists on disk (moved under `public/icons/` previously); harmless stale entry in `globPublicPatterns`, left untouched.
  - Live production browser QA (`next start -p 3005`): 11/11 static assets HTTP `200` (no locale redirect), `/` `307 -> /ar`, `/ar?_rsc=qa123` `Cache-Control: no-store`, 14/14 routes passed exact `lang`/`dir` and localized copy (incl. Arabic-Indic numerals `جزء ١ · الحزب ١`, `ديسمبر ٢٠٢٦`, and localized `/ar`/`/en` 404s), 0 `MISSING_MESSAGE`/`FORMATTING_ERROR`/hydration console errors, SW activated & controlling (`pages-v2` only `28` visited entries — no bulk precache), 7/7 offline routes + unvisited `/ar` & `/en` offline fallback docs (`offline-ar.html` / `offline-en.html`) served cleanly.
  - Not run locally (covered by CI on PR): full Vitest suite and full Playwright E2E suite.
- **Dev-server catch & OpenCode DeepSeek review follow-ups (2026-12-27):**
  - Testing `next dev` on `/ar/pages/1` surfaced React 19's Console Error (`Encountered a script tag while rendering React component`) at `ReaderPage.tsx:76-77` (`jumpGateScript`, `coverRevealScript`) and the same pattern at `share/verse/[surah]/[ayah]/page.tsx:109`.
  - Read-only review via `opencode/deepseek-v4.1-flash-free` (`--read-only`, verdict: **Approve with minor changes**, 0 blocking) confirmed `<span hidden suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '<script>...</script>' }} />` preserves parse-time execution on SSR/offline shells, eliminates the React 19 Console Error on soft-nav, avoids inert `<template>`, and beats `next/script` `beforeInteractive` and moving scripts to `DocumentShell` `<head>`.
  - Applied: extracted `app/components/InlineScript.tsx` (+ `InlineScript.test.tsx`), switched `ReaderPage.tsx` and `share/verse/[surah]/[ayah]/page.tsx` to it, hoisted `intlMiddleware = createMiddleware(routing)` in `app/middlewares/intl-middleware.ts`, added `notifications.types.plansDailyReminder.singlePage.zero` in `messages/ar.json`, strengthened `sw-contract.test.ts` (`new NetworkOnly()` per rule, `AUTH_SESSION_NETWORK_TIMEOUT_MS = 3000`, `PRECACHE_MUSHAF_ID` source check) and dropped the missing `'icon.svg'` assertion. Note: pre-existing inline ICU plurals missing `zero` remain out of scope (#767); `next-env.d.ts` gets rewritten by `next dev` and must be restored before committing.
