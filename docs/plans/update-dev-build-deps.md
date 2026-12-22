---
title: Security: Update dev/build tools & safe transitive lockfile dependencies
type: chore
date: 2026-12-22
status: implemented
area: ci
issue: 883
---

# Security: Update dev/build tools & safe transitive lockfile dependencies

## Summary
Update safe same-major dev/build dependencies (`vitest`, `pino-pretty`, `@serwist/next`, `serwist`), refresh same-major transitive packages in `package-lock.json`, and apply minimal scoped same-major `overrides` only where a parent exact-pins a vulnerable older minor/patch (`next`'s `postcss`, `@next/eslint-plugin-next`'s `glob`, `@serwist/next`'s `semver`). This closes the `vite` critical dev-server alert, `cross-spawn` critical (Windows-only), and the bulk of remaining high/moderate/low alerts without crossing major boundaries or touching Next.js 16 (#754) / ESLint 9 / `tar` 8 (#884).

## Root Cause / Approach
After #885, #886, and #887 merged (`27d6f5ef`), 117 GitHub Dependabot alerts remain (5 critical, 60 high, 45 medium, 7 low):
- 49 alerts belong to out-of-scope major upgrades (`next` 26, `tar` 19, `next-intl` 2, `css-what` 1, `xcode/node_modules/uuid@7.0.3` 1).
- The remaining alerts come from outdated dev/build direct deps (`vitest@4.1.10` pulling `vite@8.1.5` and `@vitest/mocker@4.1.10`), older exact-pinned dependencies inside `@serwist/*@9.5.11` (`zod@4.4.1`, `browserslist@4.28.2`, `semver@7.7.4`, `glob@13.0.6`, `minimatch@10.2.5`, `brace-expansion@5.0.7`), older exact-pinned dependencies inside `next@14.2.35` (`postcss@8.4.31`) and `@next/eslint-plugin-next@14.2.35` (`glob@10.3.10`), and stale in-range lockfile resolutions (`fast-uri`, `brace-expansion`, `js-yaml`, `svgo`, `cross-spawn`, `minimatch`, `postcss-selector-parser`, `semver`, `@babel/*`, `baseline-browser-mapping`, `flatted`, `nanoid`, `picomatch`, `source-map-js`, `terser`).

Updating `@serwist/next` and `serwist` within v9 (`^9.5.11` → `^9.6.0`, compatible with `next >= 14.0.0`, `react >= 18.0.0`, `node >= 18.0.0`) naturally updates `zod`, `browserslist`, `glob`, `minimatch`, and `brace-expansion` inside Serwist without broad overrides.

## Decision Tree / Algorithm
- If a direct dependency has a vulnerable version or pins a vulnerable transitive inside the same major → bump it in `package.json` (`vitest@^4.1.12`, `pino-pretty@^13.2.0`, `@serwist/next@^9.6.0`, `serwist@^9.6.0`).
- If a transitive fits its parent's semver range → refresh it via targeted `npm update` inside `package-lock.json` (no `package.json` change, no override).
- If a parent exact-pins a vulnerable transitive and a patched **same-major** version exists → add a **scoped** `overrides` entry (`next.postcss`, `@next/eslint-plugin-next.glob`, `@serwist/next.semver`), then verify via full `next build` + `lint` + `type-check` + targeted Vitest.
- If the only fix is a **cross-major** upgrade (`tar@8`, `css-what@8`, `xcode`'s `uuid@11`, `minimatch@11` under `@capacitor/cli`/`@sentry/bundler-plugins`, `glob@14` under `@capacitor/cli`/`@sentry/bundler-plugins`, `eslint@9`) or Next 16 (`next`, `next-intl`) → **do not** force it here; defer to #884 / #754.
- Note on `overrides` regression guard: if `next.postcss` causes any build/CSS issue during `npx next build`, immediately remove that scoped override and document it for #754 / #756 instead of forcing it.

## Verified Test Cases
- Node engine check (CI uses Node 20, local uses Node 24, Hostinger uses Node 20):
  - `@serwist/next@9.6.0` (`>=18.0.0`), `vitest@4.1.12` (`^20.0.0 || ^22.0.0 || >=24.0.0`), `vite@8.4.5` (`^20.19.0 || >=22.12.0`, same minimum as current `8.1.5`), `brace-expansion@5.1.6` (`20 || >=22`), all other targets support Node 20.
- `vite@8.1.5` → `8.4.5` via `vitest@4.1.12`: closes Critical `CVE-2026-140097` + 5 dev-server alerts + `@vitest/mocker` (2) + `vitest` (1).
- `cross-spawn@7.0.3` → `7.1.2`: closes Critical `CVE-2026-137199` + High `CVE-2026-137197`.
- `@serwist/next` + `serwist` `9.5.11` → `9.6.0`: preserves `defaultCache`, `Serwist`, `manifestTransforms`, `globPublicPatterns`, and `next >= 14.0.0` peer compatibility; updates `zod` (`~4.6.7`), `browserslist` (`^4.29.3`), `glob` (`~14.0.6`), `minimatch` (`^11.0.8` via `glob@14.0.9`, resolved to `11.0.21`), `brace-expansion` (`^5.0.12`).

## Files to Change
- `package.json` — bump `@serwist/next` & `serwist` (`^9.5.11` → `^9.6.0`), `@types/node` (`^20` → `^20.19.0`), `pino-pretty` (`^13.1.3` → `^13.2.0`), `vitest` (`^4.1.10` → `^4.1.12`); add minimal scoped `overrides`: `next.postcss` (`^8.5.23`), `@next/eslint-plugin-next.glob` (`^10.5.0`), `@serwist/next.semver` (`^7.8.6`), and `minimatch@^3.1.2.brace-expansion` (`^1.1.22`).
- `package-lock.json` — regenerated lockfile (119 changed, 9 added, 19 removed; 7 upstream transitive majors noted below).
- `docs/plans/update-dev-build-deps.md` & `docs/plans/INDEX.md` — this plan and generated index.

## Constraints
- Never force cross-major `overrides` in this issue — same-major only (the one exception is `@serwist/next@9.6.0` itself pulling `glob@14` / `minimatch@11` upstream as part of a backwards-compatible minor release).
- Do not touch `node_modules` in the main repo; run `npm install` and verification strictly inside the isolated worktree.
- Verify `app/sw.ts` + `public/sw.js` build output (`globPublicPatterns` stays pinned to the app shell, never `["**/*"]`), `next.config.mjs` rules (`@svgr/webpack`, Serwist, Terser, `onnxruntime-web`), `npm run lint`, `npm run type-check`, `npx next build`, targeted Vitest tests (plus `lib/fq-logger/` for `pino-pretty`), and `extract-translations` sanity check (without dirtying `messages/*.json`).
- Run a thorough diff audit on `package-lock.json` to ensure no unexpected cross-major bumps slipped in (lesson from #882).
- Never use `npm audit fix --force`.

## What NOT to Do
- Do not upgrade `eslint` to 9, `tar` to 8, `@capacitor/cli`, `css-what` to 8, or `xcode`'s `uuid` to 11 (#884).
- Do not upgrade `next` or `next-intl` majors (#754).
- Do not force `minimatch@11` or `glob@14` via `overrides` into `@capacitor/cli` or `@sentry/bundler-plugins`.
- Do not modify `messages/*.json` when sanity-checking `extract-translations.js`.

## Decisions Made
- Pre-check sweep: `vitest.config.ts` uses `oxc.jsx.runtime = "automatic"` and explicit `vitest` imports; `lib/fq-logger/node.ts` imports `pino-pretty` directly (`import PinoPretty from "pino-pretty"`); `extract-translations.js` imports `@babel/parser` and `@babel/traverse` (neither targeted directly, only `@babel/core`/`@babel/runtime`/`@babel/plugin-transform-modules-systemjs` transitives).
- `app/sw.ts` imports `defaultCache` from `@serwist/next/worker` and `CacheFirst`/`NetworkOnly`/`RangeRequestsPlugin`/`Serwist`/`StaleWhileRevalidate` from `serwist`; all remain unchanged in v9.6.0.
- `next.config.mjs` keeps `globPublicPatterns` pinned to app shell files and injects reader/app-shell fallback URLs via `manifestTransforms`. Must verify generated `public/sw.js` after `next build` to confirm both stay intact.
- Issue #883 body contained placeholder `Blocked by #$C3_NUM`; PR #887 (#882) is already merged at `27d6f5ef`.
- `overrides` verification: all 4 scoped overrides resolved cleanly with zero invalid/missing entries in `npm ls --all` (after removing the stale nested `node_modules/next/node_modules/postcss@8.4.31` entry from `package-lock.json` and bumping `@types/node` to `^20.19.0` to match `vite@8.4.5`'s optional peer).
- Lockfile diff audit flagged 7 transitive major bumps, all from upstream minor/patch updates we chose: `glob` 13.0.6→14.0.9, `minimatch` 10.2.5→11.0.21, and `path-scurry` 2.0.2→3.0.3 (all inside `@serwist/next@9.6.0` & `@serwist/build@9.6.0`), plus `jackspeak` 2.3.6→3.4.3 (inside `glob@10.5.0`). No unexpected majors appeared elsewhere.
- `npm audit` after updates: **25 total** — **1 critical** (`next`, #754), **6 high** (`@capacitor/cli` chain: `tar`/`plist`/`native-run`/`simple-plist`/`xcode`, #884), **18 moderate** (all deferred to #884 / #754), **0 low**.
- Additional safe in-range refreshes included: `yaml` (`2.6.0` → `2.9.1`), `ajv` (`6.12.6` → `6.15.0`), `fast-copy` (`4.0.4` → `4.3.6`), `@babel/parser` (`7.29.7` → `7.29.21`), `@babel/traverse` (`7.25.9` → `7.29.20`), `postcss` (`8.5.23` → `8.5.35`), and nested `@capacitor/cli` `glob`/`brace-expansion` (`13.0.6`→`13.0.7`, `5.0.12`→`5.1.6`). `pino-pretty@13.2.0` also adds a nested `sonic-boom@5.0.2` alongside root `4.2.1` (upstream split; smoke test passed).
- Independent read-only review (`opencode/deepseek-v4.1-flash-free`) verdict: **ship as-is** (0 blocking/high findings; noted npm 11 lockfile vs Node 20/npm 10 CI verification on first `npm ci` and minor plan doc nits fixed above).
- Verification passed: `npm ls --all` (zero invalid/missing), `npm run type-check`, `npm run lint` (0 warnings/errors), targeted Vitest (`8/8` files, `60/60` tests), `pino-pretty` smoke test, `extract-translations.js` sanity check (`messages/` restored), `npx next build` (`641/641` static pages, `/sw.js` bundled cleanly with `134` precache entries and zero `quran/pages/` or page-font entries).
- Note on `vitest@4.1.12` / `vite@8.4.5`: Vite emits a non-blocking deprecation note that `vitest.config.ts` uses ESM syntax in a CJS package for a future Vite major (`configLoader: 'native'`). No action needed now.
- No automated tests added: pure dependency/lockfile chore with no app source changes.
