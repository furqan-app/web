---
title: Security - safe same-major patches for critical and high runtime packages
type: chore
date: 2026-12-22
status: implemented
area: ci
issue: 882
---

# Security - safe same-major patches for critical and high runtime packages

## Summary

Patch six runtime dependencies (plus the aligned `eslint-config-next` dev dependency and required `@capacitor/core` peer) within their current major versions to close 4 of the Hostinger/Dependabot critical vulnerabilities and high-severity runtime issues under umbrella issue #232, without taking on major-version breaking changes.

## Root Cause / Approach

Live scans (Hostinger `v1.16.0` on 2026-12-20 and GitHub Dependabot paginated on 2026-12-22) show 43 open Dependabot alerts across the runtime packages targeted here. Staying within current major versions closes every patchable critical/high advisory safely while deferring Next.js 15/16, `next-auth` v5, `@sentry/nextjs` major, `next-intl` v4, and `tar@8` to their dedicated issues (#754, #757, #758, #759, #884).

## Decision Tree / Algorithm

| Package | Current | Target | Reason / Constraints |
|---|---|---|---|
| `mysql2` | `^3.11.3` | `^3.27.0` | Latest `3.x`; closes Dependabot 2 high (`GHSA-3f6p-5ww8-9rcr`, `GHSA-f763-mv98-7rv9`) + 1 medium (`GHSA-rgwj-5xj2-c3m3`) and Hostinger critical `GHSA-jxvc-9hcf-fw42`. Kept in `dependencies` (only imported in `e2e/` and `scripts/e2e-fixture/setup.js`). |
| `next-auth` | `^4.24.10` | `^4.24.15` | Latest `4.24.x`; closes critical `GHSA-7rqj-j65f-68wh`, high `GHSA-xmf8-cvqr-rfgj`, medium `GHSA-5jpx-9hw9-2fx4`, medium `GHSA-x445-f3h2-j279`. `nodemailer` peer is `optional: true` — verify it is not reinstalled. Verify logger payload shape in `app/api/auth/options.ts` against `4.24.15`. |
| `@sentry/nextjs` | `^10.64.0` | `^10.78.2` | Latest `10.x`; closes critical `GHSA-mchm-gjx6-7h55` and refreshes `@opentelemetry/*` dependencies. Keep `experimental.instrumentationHook: true` (ADR 0017) and existing `sentry.*.config.ts` / `instrumentation.ts`. |
| `@capacitor/android` | `^8.5.2` | `^8.7.1` | Latest `8.x`; closes Hostinger Capacitor alerts. Requires peer `@capacitor/core@^8.7.0`. |
| `@capacitor/ios` | `^8.5.2` | `^8.7.1` | Latest `8.x`; stays aligned with `@capacitor/android`. Requires peer `@capacitor/core@^8.7.0`. |
| `@capacitor/core` | `^8.5.2` | `^8.7.1` | Required peer dependency of `@capacitor/android@8.7.1` and `@capacitor/ios@8.7.1`. |
| `next` | `14.2.15` | `14.2.35` | Latest `14.2.x` (exact pin preserved); closes critical `GHSA-f82v-jwr5-mffw` (CVE-2025-29927), high `GHSA-mwv6-3258-q52c` & `GHSA-5j59-xgg2-r9c4`, medium `GHSA-7m27-7ghc-44w9`, `GHSA-4342-x723-ch2f`, `GHSA-g5qg-72qw-gw5v`, `GHSA-xv57-4mr9-wg8v`, and low `GHSA-qpjv-v59x-3qc4`, `GHSA-3h52-269p-cp9r`. |
| `eslint-config-next` | `14.2.15` | `14.2.35` | Exact-aligned with `next`; peer requires `eslint@^7.23.0 \|\| ^8.0.0` (matches `eslint@^8`). |

## Verified Test Cases

- `package-lock.json` diff confirms none of the removed packages from #880/#881 (`nodemailer`, `axios`, `sharp`, `cli-progress`) reappear.
- `@capacitor/cli` stays at `^8.5.2` and `tar` stays on `7.x` (not bumped to `8.x`).
- `app/api/auth/options.ts` logger callback payload shape still matches `node_modules/next-auth/core/routes/*` in `4.24.15`.
- `npx tsc --noEmit`, `npm run lint`, and targeted Vitest suites (`app/middlewares/`, `app/api/auth/`, `app/lib/shell/`, `lib/fq-logger/`) pass.
- `next.config.mjs`, `middleware.ts`, `app/middlewares/auth-middleware.ts`, `sentry.*.config.ts`, and `instrumentation.ts` invariants remain intact.

## Files to Change

- `package.json` — bump the exact versions listed above (keep `next` and `eslint-config-next` pinned to `14.2.35`)
- `package-lock.json` — regenerate via `npm install` in isolated worktree `node_modules`
- `app/api/auth/options.ts` and `app/lib/auth-log.ts` — updated version comments from `next-auth@4.24.10` to `next-auth@4.24.15` after verifying payload shapes in `node_modules/next-auth/core/routes/*`
- `ios/App/CapApp-SPM/Package.swift` — updated `capacitor-swift-pm` pin from `8.5.2` to `8.7.1` via `npx cap update ios` so iOS stays aligned with `@capacitor/ios` and Android
- `docs/architecture/decisions/observability.md` — updated `Next.js 14.2.15` reference to `Next.js 14.2.x`
- `docs/plans/patch-critical-high-runtime-deps.md` — this plan
- `docs/plans/INDEX.md` — regenerated via `gen-plans-index.sh`

## Constraints

- Respect `docs/architecture/decisions/api.md` (middleware chain, `extractUser`, percent-encoded `user` request header forwarding, `_rsc` `Cache-Control: no-store`).
- Respect `docs/architecture/decisions/observability.md` (ADR 0017 DSN-presence gating, keep `experimental.instrumentationHook: true` on Next 14).
- Respect ADR 0080 webpack aliases in `next.config.mjs` (`@tilawa/core` JSON import attribute stripper, `onnxruntime-web/all` alias).
- Respect `docs/architecture/decisions/db.md` (ADR 0010: no raw `mysql2` export in `app/utils/db.ts`).
- Keep `next` and `eslint-config-next` exact-aligned on `14.2.35`.
- Do NOT mutate the main repo's `node_modules` (install inside the worktree directly).
- Zero new unit tests required: this is strictly a same-major dependency patch with no application logic changes; existing auth/middleware/logger/shell Vitest tests and CI (lint, type-check, Vitest, Playwright E2E) verify no regressions.

## What NOT to Do

- Do NOT upgrade `next` to 15 or 16 (tracked in #754).
- Do NOT upgrade `next-auth` to v5 (tracked in #758).
- Do NOT upgrade `@sentry/nextjs` to a new major (tracked in #759).
- Do NOT upgrade `next-intl` to v4 (tracked in #757).
- Do NOT upgrade `@capacitor/cli` to `8.7.1` (pulls `tar@^8.0.2`, tracked in #884).
- Do NOT move `mysql2` to `devDependencies` in this PR (user confirmed keeping this PR strictly version patches).
- Do NOT reinstall `nodemailer` (`next-auth` peer is `optional: true`).
- Do NOT symlink `node_modules` from the main repo into this worktree before running `npm install`.

## Decisions Made

- Include `@capacitor/core@^8.7.1` because `@capacitor/android@8.7.1` and `@capacitor/ios@8.7.1` require peer `@capacitor/core@^8.7.0`.
- Keep `@capacitor/cli` at `^8.5.2` so `tar` remains on `7.x` until #884.
- Keep `mysql2` in `dependencies` for now to preserve single-purpose scope.
- Use `^` ranges for `mysql2`, `next-auth`, `@sentry/nextjs`, and `@capacitor/*` (matching existing `package.json` convention) and exact pins for `next` and `eslint-config-next` (matching existing `package.json` convention).
- Two unavoidable transitive major bumps entered the lockfile from the direct same-major patches: `uuid` (`8.3.2` → `11.1.1`, dual ESM/CJS export, declared by `next-auth@4.24.15`) and `iconv-lite` (`0.6.3` → `0.7.3`, declared by `mysql2@3.27.0`). Neither introduces an app-level breaking change; `xcode` keeps its own nested `uuid@7`.
