---
title: Security: Update @capacitor/cli to 8.7.1 (tar 8, xcode 4) and document deferrals
type: chore
date: 2026-12-22
status: implemented
area: ci
issue: 884
---

# Security: Update @capacitor/cli to 8.7.1 (tar 8, xcode 4) and document deferrals

## Summary
Upgrade `@capacitor/cli` from `^8.5.2` to `^8.7.1` to align with `@capacitor/core`, `@capacitor/android`, and `@capacitor/ios` (`8.7.1`, merged in #887). This natively pulls `tar@^8.0.2` (closing all 19 `tar` Dependabot alerts: 18 high, 1 medium) and `xcode@^4.0.0` (dropping `uuid@7.0.3` and closing 1 medium `uuid` alert), eliminating 20 of the 24 non-#754 alerts remaining on `origin/main` (`7175ea50`) without cross-major `overrides` or breaking Node 22 Android CI. The remaining blocked/low-risk items (`eslint@9`, `glob@13`, `minimatch@10`, `css-what@6`, `plist@3`) are explicitly documented below and deferred to #754 / #756 / #759.

## Root Cause / Approach
After PR #885, #886, #887, and #888 merged (`7175ea50`), 52 Dependabot alerts remain:
- **28 alerts** belong to Epic #754 (`next` 26: 3 critical, 9 high, 12 medium, 2 low; `next-intl` 2 medium).
- **20 alerts** come from `@capacitor/cli@8.5.2` pinning `tar@7.5.22` (19 alerts: 18 high, 1 medium) and `xcode@3.0.1` → `uuid@7.0.3` (1 medium). `@capacitor/cli@8.7.1` resolves both natively (`tar@^8.0.2`, `xcode@^4.0.0`) while keeping Node `>=22.0.0` (Android CI runs Node 22).
- **4 medium alerts** + `eslint@9` remain blocked without unsafe cross-major overrides:
  - `eslint` `8.57.1` → `9.x`: blocked by `eslint-config-next@14.2.35` (`peer: eslint ^7.23.0 || ^8.0.0`, legacy `.eslintrc.json`). **0 Dependabot alerts** remain on ESLint itself. Tracked under **#756** (Next 16 foundation).
  - `glob@13.0.7` (1 medium) & `minimatch@10.2.6` (2 medium): pulled by `@capacitor/cli`'s `rimraf@6` (dev-only) and `@sentry/bundler-plugins@10.78.2` (build-time; fixed upstream in `@sentry/nextjs@11.x` under **#754 / #759**).
  - `css-what@6.1.0` (1 medium): pulled by `@svgr/plugin-svgo@8.1.0` (latest release) → `svgo@3.3.5` (build-time SVG loader only).
  - `plist@3.1.1` (`npm audit` high only, **0 Dependabot alerts**): dev-only under `@capacitor/cli` / `native-run` / `simple-plist` (`plist` 5/6 are incompatible majors for `@capacitor/cli` 8 & 9).

## Decision Tree / Algorithm
- `@capacitor/cli`: bump `^8.5.2` → `^8.7.1` (stays in v8, aligns with `@capacitor/{core,android,ios}@8.7.1`, keeps Node `>=22.0.0`).
- Do **not** upgrade `@capacitor/cli` to `9.2.0` (requires Node `>=24.0.0`, which breaks `android-debug.yml` / `android-release.yml` on Node 22).
- Do **not** upgrade `eslint` to `9.x` while on `next@14.2.35` / `eslint-config-next@14.2.35` (blocked by #756).
- Do **not** force cross-major `overrides` for `glob@14`, `minimatch@11`, `css-what@8`, `svgo@4`, or `plist@5`/`6`.

## Verified Test Cases
- `origin/main:package.json` and `package-lock.json` confirm `@capacitor/{core,android,ios}` are already `8.7.1` and zero stale `8.5.2` pins exist in `android/`, `ios/`, `capacitor.config.ts`, `docs/architecture/decisions/`, or `.github/`.
- `android-debug.yml` and `android-release.yml` run Node 22; `@capacitor/cli@8.7.1` declares `engines.node: ">=22.0.0"`.
- Lockfile diff and `npx cap sync` verification results will be recorded in `Decisions Made` after install.

## Files to Change
- `package.json` — bump `@capacitor/cli` from `^8.5.2` to `^8.7.1`.
- `package-lock.json` — regenerated lockfile updating `@capacitor/cli`, `tar`, `xcode`, and removing `uuid@7.0.3`.
- `docs/plans/capacitor-cli-tar8.md` & `docs/plans/INDEX.md` — this plan and generated index.

## Constraints
- Run `npm install` strictly inside the isolated worktree; never touch the main repo's `node_modules`.
- Verify `npx cap sync` does not leave unwanted diffs in `android/` or `ios/` (especially `capacitor.config.ts`'s `server.url` and `native-shell-web` invariants — ADR 0072).
- Run a full `package-lock.json` diff audit to confirm only expected Capacitor CLI dependencies changed.
- Verify `npm ls --all`, `npm run type-check`, `npm run lint`, targeted Vitest tests (`app/components/shell/`), and `npm audit`.

## What NOT to Do
- Do not upgrade `@capacitor/cli` to `9.x` (Node 24 requirement breaks Android CI).
- Do not upgrade `eslint` to `9.x` before #756 (`eslint-config-next@14.2.35` only supports ESLint 7/8).
- Do not force cross-major `overrides` for `glob`, `minimatch`, `css-what`, `svgo`, or `plist`.
- Do not modify `next`, `next-intl`, or `@sentry/nextjs` majors (#754).
- Do not commit any accidental `cap sync` changes to `android/` / `ios/` unless strictly required for version parity.

## Decisions Made
- Lockfile diff audit: 3 changed (`@capacitor/cli` `8.5.2`→`8.7.1`, `tar` `7.5.22`→`8.1.12`, `xcode` `3.0.1`→`4.0.0`), 0 added, 5 removed (`@isaacs/fs-minipass@4.0.1`, `chownr@3.0.0`, `minizlib@3.1.0`, `tar/node_modules/yallist@5.0.0`, `xcode/node_modules/uuid@7.0.3`).
- Verification passed:
  - `npm ls --all`: 0 invalid/missing entries.
  - `npx cap --version`: `8.7.1`; `npx cap ls`: all 5 plugins found for Android & iOS.
  - `npx cap sync`: finished in `0.298s` with zero diff in `android/` or `ios/`.
  - `npm run type-check`: passed.
  - `npm run lint`: passed (0 warnings/errors).
  - Targeted Vitest (`app/components/shell/`): 4/4 files, 15/15 tests passed.
- `npm audit` after update: **23 total** — **1 critical** (`next`, #754), **5 high** (`plist` dev-only chain under `@capacitor/cli` / `native-run` / `simple-plist` / `xcode`, 0 Dependabot alerts), **17 moderate** (deferred to #754 / #756 / #759), **0 low**. Both `tar` and `uuid` alerts are completely eliminated.
- No automated tests added: pure dev-CLI dependency bump with no app source changes.
- Note for release/CI: Android CI workflows (`android-debug.yml`, `android-release.yml`) already use Node 22, satisfying `@capacitor/cli@8.7.1`'s `>=22.0.0` engine requirement. No `next build` needed locally since `@capacitor/cli` is dev-only and never bundled by Next.js (CI will run full E2E/build on PR).
