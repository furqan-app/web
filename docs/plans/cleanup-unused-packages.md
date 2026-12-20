---
title: Security cleanup - remove unused packages and move @capacitor/cli to devDependencies
type: chore
date: 2026-12-20
status: implemented
area: ci
issue: 880
---

# Security cleanup - remove unused packages and move @capacitor/cli to devDependencies

## Summary

Remove verified unused direct packages from `package.json` and `package-lock.json` and reclassify `@capacitor/cli` from `dependencies` to `devDependencies`. Based on `origin/main` (`v1.16.0`), this eliminates 31 Hostinger alerts tied to `axios` (27 `axios`, 3 `follow-redirects`, 1 `form-data`) and 2 high Hostinger alerts tied to `sharp` with zero application behavior change, establishing a clean baseline for subsequent security tasks under #232 (#881–#884).

## Root Cause / Approach

Over time, features and one-off scripts were retired or replaced without pruning their packages:

- `axios` and `cli-progress` were introduced in commit `95c991de` for the `furqan_quran` database seeder (`scripts/quran-seed/`), which was retired per ADR 0078.
- `@types/react-window` was introduced in commit `d63671d4` for vertical Quran reading before migrating to `react-virtuoso`; `react-window` itself is not installed.
- `@types/dom-navigation` was introduced in commit `37cf40a4` (ADR 0045) before `app/utils/navigation-api.ts` introduced minimal structural types (`FQNavigation`, `FQNavigateEvent`) under ADR 0074.
- `sharp` was introduced in commit `039066d7` for `scripts/generate-pwa-icons.js`, which no longer exists on `origin/main`; `scripts/generate-mushaf-thumbnails.js` uses `@playwright/test` (`chromium`), and there are zero `next/image` or `sharp` imports in the codebase.
- `@capacitor/cli` was placed in `dependencies` in commit `d6040986`, but it is only referenced as a TypeScript type import in `capacitor.config.ts` and as a CLI tool during native sync.

## Decision Tree / Algorithm

| Package | Action | Rule / Verification Gate |
|---|---|---|
| `axios` | Remove from `dependencies` | Zero imports on `origin/main`; confirm `axios`, `follow-redirects`, and `form-data` are removed from `package-lock.json` (no other parent depends on them). |
| `cli-progress` | Remove from `dependencies` | Zero references on `origin/main`. |
| `@types/react-window` | Remove from `devDependencies` | `react-window` is not installed; zero references on `origin/main`. |
| `@types/dom-navigation` | Remove from `devDependencies` conditionally | Remove first, then run `npm run type-check`; if any TypeScript error references missing global `Navigation`/`NavigateEvent` types, restore it and record the reason. |
| `sharp` | Remove from `devDependencies` | Zero `sharp` imports, zero `next/image` imports, and `scripts/generate-pwa-icons.js` is absent; confirm no other lockfile entry lists `sharp` as a required dependency. |
| `@capacitor/cli` | Move `dependencies` -> `devDependencies` | Keep the exact version range (`^8.5.2`); do not upgrade `tar` or `@capacitor/cli` here (deferred to #884). |
| `@capacitor/splash-screen` | Keep unchanged | Added in `v1.16.0`; referenced in `android/capacitor.settings.gradle` and `ios/App/CapApp-SPM/Package.swift`. |
| `@quran-lab/tajweedformer` | Keep unchanged | Added in `v1.16.0`; dynamically imported in `app/lib/recitation-tracker/tajweedformer-adapter.ts`. |
| `@capacitor/browser`, `react-test-renderer`, `@types/react-test-renderer`, `eslint-config-next`, `dotenv-cli`, `@prisma/client` | Keep unchanged | Verified active in `android/`, unit tests, `.eslintrc.json`, `package.json` scripts, and runtime DB client. |

## Verified Test Cases

- `axios` removal -> Removes `axios`, `follow-redirects`, and `form-data` from `package-lock.json` without affecting `app/`, `components/`, `lib/`, or `scripts/`.
- `sharp` removal -> `scripts/generate-mushaf-thumbnails.js` continues using Playwright `chromium`; zero `next/image` call sites break. (Only unrelated prose/identifier occurrences of the word `sharp` exist in `app/lib/recitation-tracker/gate.ts` and `gate.test.ts`.)
- `@types/dom-navigation` conditional removal -> `app/utils/navigation-api.ts` and `app/hooks/use-close-on-back-gesture.ts` use `FQNavigation` and `FQNavigateEvent`; `npm run type-check` acts as the authoritative gate against any ambient global reference.
- `@capacitor/cli` move to `devDependencies` -> `capacitor.config.ts` type import still resolves during `npm run type-check`, and Hostinger's `npm install && npm run build` installs `devDependencies` (same as `typescript`, `tailwindcss`, and `@svgr/webpack`). Note: `tar` alerts remain in `package-lock.json` until #884.

## Files to Change

- `package.json` — remove `axios`, `cli-progress`, `@types/react-window`, `sharp`, conditionally remove `@types/dom-navigation`, and move `@capacitor/cli` from `dependencies` to `devDependencies`.
- `package-lock.json` — regenerated via `npm uninstall` / `npm install --save-dev @capacitor/cli@^8.5.2` (minimal diff; no unrelated bumps).

## Constraints

- Execute on the `chore/880-cleanup-unused-packages` branch created from `origin/main` (`v1.16.0`, commit `0903759f`).
- Do not upgrade any remaining package versions in this task — version patches belong in #882 and #883, and major upgrades belong in #884 or Epic #754.
- Do not remove `nodemailer` or `@types/nodemailer` here — handled in #881.
- Preserve `@capacitor/cli`'s version range (`^8.5.2`) when moving it to `devDependencies` so `tar` and native plugin behavior stay unchanged.
- Do not commit lockfile churn from unrelated packages; inspect `package-lock.json` diff before shipping.
- Verify with `npm run type-check`, `npm run lint`, targeted Vitest tests covering navigation/back-gesture and shell/recitation (`npx vitest run app/hooks/ app/utils/ app/lib/shell/`), and `npx next build` (or `npm run build` where the app DB is running — do not mutate prod DB). Also confirm `node scripts/generate-mushaf-thumbnails.test.mjs` if applicable.

## What NOT to Do

- Do not remove `@capacitor/browser` (wired into `android/capacitor.settings.gradle` and `android/app/capacitor.build.gradle`).
- Do not remove `react-test-renderer` or `@types/react-test-renderer` (used in unit tests).
- Do not remove `eslint-config-next` (extended by `.eslintrc.json`) or `dotenv-cli` (used via `dotenv` binary in `package.json` scripts).
- Do not remove `@capacitor/splash-screen` or `@quran-lab/tajweedformer` (both actively used on `origin/main` `v1.16.0`).
- Do not remove `sharp` by ignoring `next/image` without confirming zero imports first (already confirmed zero imports on `origin/main`).
- Do not bundle `npm audit fix` or transitive overrides into this task.

## Decisions Made

- **Umbrella & sequencing (#232):** Split the 261 Hostinger vulnerabilities (9 critical, 119 high, 115 moderate, 12 low, 6 unknown) and 178 Dependabot alerts into five safety-ordered tasks (#880–#884), linking Next.js 16 + `next-intl` majors to existing Epic #754 instead of duplicating them.
- **Keep `@types/dom-navigation` gated on `tsc`:** Step 3b sweep initially flagged `@types/dom-navigation` as zero-import, then `git log -S` revealed commit `37cf40a4` (ADR 0045) added it for ambient Navigation API globals. Further inspection showed `app/utils/navigation-api.ts` now defines `FQNavigation`/`FQNavigateEvent` structurally (ADR 0074), so removal is safe only if `npm run type-check` passes cleanly.
- **No ADR needed:** Removing unused packages from retired/superseded features (ADR 0078, ADR 0074) introduces no new architectural constraint.
- **Step 3b sweep results:**
  - Existing tests: `git grep` on `origin/main` found zero test imports of `axios`, `cli-progress`, `react-window`, or `sharp` (only the English adjective `sharp` in `gate.ts`/`gate.test.ts`).
  - Service worker / offline signals: unaffected — none of the removed packages run in `app/sw.ts` or browser runtime.
  - "Unused" claims verified against `origin/main` `git ls-tree`, `git grep`, `git log -S`, and `package-lock.json` parent lookup (`sharp` is referenced only by root `devDependencies`).
  - UI affordances: none removed or relocated.
- **CI vs local build:** Verification uses `npm run type-check`, `npm run lint`, targeted Vitest tests, and `npx next build` (full `prisma migrate deploy` + full suite remain CI-managed per `AGENTS.md`). Note that moving `@capacitor/cli` to `devDependencies` improves runtime classification, while `tar` remains in `package-lock.json` until #884.
