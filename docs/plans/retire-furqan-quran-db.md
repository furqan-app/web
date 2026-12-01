---
title: Retire furqan_quran database
type: chore
date: 2026-11-29
status: implemented
area: db
issue: 751
adr: [0078]
---

# Retire furqan_quran database

## Summary

Complete the final retirement of the read-only `furqan_quran` MySQL database (`#747` Child 4): remove `quranPrisma` and `prisma/quran/`, convert shared Quran types in `app/types/prisma.ts` to plain TypeScript interfaces matching the committed static JSON under `public/quran/`, remove `quran-db` and `quran-db-e2e` Docker services, remove `scripts/quran-seed/`, `scripts/dev/populate-qcf-v2-local.js`, `scripts/e2e-fixture/generate.js`, and `e2e/fixtures/quran-fixture.sql`, migrate `scripts/generate-mushaf-thumbnails.js` to read page-1 static JSON, strip `QURAN_DATABASE_URL` and Quran-DB hooks from env files, npm scripts, CI workflows, and Hostinger deployment docs, and update all active architecture/standards docs to reflect the single-DB (`furqan_app`) architecture under ADR 0078.

## Approach

With `#748` (DB-free static JSON generator), `#749` (reader/sidebar SSR and `/api/quran/*` cutover), and `#750` (local-only search and static plans/share/marks reads) merged, no runtime feature reads `furqan_quran`. Retiring the second database touches four layers cleanly:

1. **Application types & DB client (`app/types/prisma.ts`, `app/utils/db.ts`, `prisma/quran/`):** Replace `Prisma.*GetPayload` imports from `@/app/generated/quran-client` with plain TypeScript types matching `public/quran/pages/{mushafId}/{page}.json` and `public/quran/rubs.json` (`audio_url: string | null`, `hizb_position: string | null`, etc.) so all 10 consumer files keep their existing imports untouched. Remove `QuranPrismaClient` / `quranPrisma` from `app/utils/db.ts` while retaining `appPrisma`, `AppPrismaClient`, and the non-production `globalThis` cache guard. Delete `prisma/quran/`.
2. **Scripts & E2E fixtures (`scripts/`, `e2e/fixtures/`):** Update `scripts/generate-mushaf-thumbnails.js` to read verse `1:1` word glyphs from `public/quran/pages/{mushafId}/1.json` (using pre-resolved `word.glyph`, zero DB connection). Delete `scripts/quran-seed/`, `scripts/dev/populate-qcf-v2-local.js`, `scripts/e2e-fixture/generate.js`, and `e2e/fixtures/quran-fixture.sql`. Simplify `scripts/e2e-fixture/setup.js` to reset and seed only `APP_DATABASE_URL` (`app-db-e2e`).
3. **Containers, env templates, npm scripts, & CI/Release workflows:** Remove `quran-db`, its `phpmyadmin` dependency/host entry, and `quran_mysql_data` volume from `compose.yml`; remove `quran-db-e2e` from `compose.e2e.yml` and `.github/workflows/e2e.yml`; remove `QURAN_DATABASE_URL` from `.env.example` and `.env.e2e`; remove `quran-studio`, `quran-generate`, `quran-db-push`, `seed:quran`, `e2e:generate-fixture` from `package.json` and simplify `prisma-generate` and `postinstall` to `prisma/app/schema.prisma` only; prune `prisma/quran/schema.prisma` and `scripts/quran-seed/` checks from `.github/workflows/cut-release.yml` while keeping `prisma/app/migrations/` detection intact.
4. **Documentation:** Update `docs/architecture/DECISIONS.md` (single-DB non-negotiable invariant + Databases domain summary), `docs/architecture/decisions/db.md` (mark `Database Split` and `Local Development Databases` sections `superseded by ADR 0078 / #751 (2026-11-29)` without deleting history; update `Database Connection` and `PageMetadata` to single-DB `furqan_app`), `docs/architecture/decisions/{testing,release,rendering}.md`, `docs/standards/database.md`, `docs/deployment/hostinger.md`, `app/utils/mushaf-editions.ts` comments, `AGENTS.md`, and `README.md`.

## Decision Tree / Algorithm

| Surface / Artifact | Action | Verification Condition |
|---|---|---|
| `app/types/prisma.ts` | Replace `@/app/generated/quran-client` `Prisma` payloads with explicit structural types matching `public/quran/` JSON | `npx tsc --noEmit` and existing unit tests pass with `app/generated/quran-client` deleted |
| `app/utils/db.ts` | Remove `QuranPrismaClient` and `quranPrisma`; preserve `appPrisma` + HMR `globalThis` cache | Zero `quranPrisma` or `quran-client` symbols anywhere in `app/` |
| `prisma/quran/` | Delete schema directory | `npm run postinstall` generates only `app/generated/app-client` |
| `scripts/generate-mushaf-thumbnails.js` | Read `verse_key === "1:1"` glyphs from `public/quran/pages/{mushafId}/1.json` | Script parses cleanly with zero DB imports (`node -c`) |
| `scripts/quran-seed/`, `scripts/dev/populate-qcf-v2-local.js`, `scripts/e2e-fixture/generate.js`, `e2e/fixtures/quran-fixture.sql` | Delete legacy DB seeders and SQL fixture | Zero `scripts/quran-seed` imports anywhere in `scripts/` |
| `scripts/e2e-fixture/setup.js` | Reset and seed only `APP_DATABASE_URL` (`prisma/app/schema.prisma` + test user `id=1`) | E2E runs with only `app-db-e2e` container |
| `compose.yml`, `compose.e2e.yml`, `.env.example`, `.env.e2e`, `package.json`, `.github/workflows/{e2e,cut-release}.yml` | Remove `quran-db`, `quran-db-e2e`, `QURAN_DATABASE_URL`, and Quran-DB scripts/checks | Production `next build` and CI E2E pass with `QURAN_DATABASE_URL` unset |
| `docs/architecture/DECISIONS.md`, `decisions/{db,testing,release,rendering}.md`, `docs/standards/database.md`, `docs/deployment/hostinger.md`, `AGENTS.md`, `README.md` | Document single-DB `furqan_app` architecture and mark superseded two-DB sections per `DECISIONS.md` protocol | No contradictory active instruction remains for `QURAN_DATABASE_URL` or `quranPrisma` |

## Verified Test Cases

| Case | Expected outcome |
|---|---|
| Remove `app/generated/quran-client` and run `npm run postinstall` | Only `app/generated/app-client` is generated; exits `0` |
| Run `npm run lint`, `npm run type-check`, `npm test` | Zero lint errors, zero TypeScript errors, all Vitest unit tests pass (including `scripts/quran-static/__tests__/generate.test.mjs` and static-data/search/plans/marks/share tests) |
| Run production `next build` without `QURAN_DATABASE_URL` and without `quran-db` container running | Build succeeds and statically generates all 604 pages |
| Search across `app/`, `scripts/`, `e2e/`, `.github/`, `prisma/`, `package.json`, `compose*.yml`, `.env.example`, `.env.e2e` | Zero hits for `quranPrisma`, `quran-client`, `QURAN_DATABASE_URL`, `prisma/quran`, `quran-seed`, `quran-fixture`, or `quran-db` (excluding `scripts/quran-static/__tests__/generate.test.mjs`'s negative regression regex) |
| Run GitHub Actions `CI` and `E2E tests` on PR with single `app-db-e2e` service | Both workflows finish green |

## Files to Change

- `app/types/prisma.ts` — convert `WordWithVerse`, `VerseForMark`, `PageMetadataWithChapter`, and `RubWithVerses` to plain structural TypeScript types without `quran-client`
- `app/utils/db.ts` — remove `QuranPrismaClient` / `quranPrisma`, keep `AppPrismaClient` / `appPrisma`
- `app/utils/mushaf-editions.ts` — update comment references from `scripts/quran-seed/` to `scripts/quran-static/generate.js`
- `prisma/quran/schema.prisma` — delete file and directory
- `scripts/generate-mushaf-thumbnails.js` — read verse `1:1` glyphs from `public/quran/pages/{mushafId}/1.json` instead of `quranPrisma`
- `scripts/quran-seed/*` — delete entire directory
- `scripts/dev/populate-qcf-v2-local.js` — delete obsolete local `furqan_quran` script
- `scripts/e2e-fixture/generate.js` — delete SQL fixture generator
- `e2e/fixtures/quran-fixture.sql` — delete SQL fixture dump
- `scripts/e2e-fixture/setup.js` — remove `QURAN_DATABASE_URL`, `prisma/quran/schema.prisma`, and SQL import; keep `APP_DATABASE_URL` reset + user `id=1` seed
- `package.json` — remove `quran-studio`, `quran-generate`, `quran-db-push`, `seed:quran`, `e2e:generate-fixture`; keep only `prisma/app/schema.prisma` in `prisma-generate` and `postinstall`
- `compose.yml` & `compose.env.example` — remove `quran-db` service, `QURAN_DB_*` defaults, `quran_mysql_data` volume, and `phpmyadmin`'s `quran-db` host/dependency
- `compose.e2e.yml` — remove `quran-db-e2e` service; keep `app-db-e2e`
- `.env.example` & `.env.e2e` — remove `QURAN_DATABASE_URL`
- `.github/workflows/e2e.yml` — remove `quran-db-e2e` service container
- `.github/workflows/cut-release.yml` — remove `prisma/quran/schema.prisma` and `scripts/quran-seed/` change warnings; preserve `prisma/app/migrations/` check
- `docs/architecture/DECISIONS.md` — update two-DB invariant/row to single-DB `furqan_app` (`appPrisma` + static JSON per ADR 0078)
- `docs/architecture/decisions/db.md` — mark `Database Split` and `Local Development Databases` `superseded by ADR 0078 / #751 (2026-11-29)` and update `Database Connection` + `PageMetadata`
- `docs/architecture/decisions/testing.md`, `docs/architecture/decisions/release.md`, `docs/architecture/decisions/rendering.md` — remove stale `furqan_quran` / `quran-db-e2e` / `scripts/quran-seed/` references
- `docs/standards/database.md` — update stack, client imports, and migrations sections to single-DB `furqan_app` (`appPrisma` + `?connection_limit=1`)
- `docs/deployment/hostinger.md` — remove `furqan_quran` DB creation, `mysqldump`, import, and `QURAN_DATABASE_URL` setup steps; keep `furqan_app` deploy/backup/cron steps
- `AGENTS.md` & `README.md` — update project DB description and command lists to single-DB `furqan_app`

## Constraints

- `furqan_app` (`prisma/app/schema.prisma`, `prisma/app/migrations/`, `appPrisma`, dev port `3308`, e2e port `3310`) stays completely untouched.
- Scalar Quran references (`marked_id`, `page_number`, `verse_key`, `trackUnits`, etc.) remain scalar columns in `furqan_app` — never re-add Quran content tables to `furqan_app`.
- Preserve `connection_limit=1` env var guidance and non-production `globalThis` caching on `appPrisma` in `app/utils/db.ts`.
- Follow `DECISIONS.md` supersession protocol: mark superseded sections in `docs/architecture/decisions/db.md` with `**Status:** superseded by ADR 0078 / #751 (2026-11-29)` instead of erasing history.
- Keep `app/types/prisma.ts` exported type signatures compatible with all existing imports (`@/app/types/prisma` and `@/app/components/Quran*`).

## What NOT to Do

- Do not modify `prisma/app/schema.prisma`, `prisma/app/migrations/`, or any `appPrisma` query across `app/`.
- Do not remove `app-db` (port `3308`) or `app-db-e2e` (port `3310`) or test user `id=1` seeding from `scripts/e2e-fixture/setup.js`.
- Do not remove `scripts/quran-static/generate.js` or any `generate:quran*` npm script — that is the active static pipeline under ADR 0078.
- Do not delete historical ADRs (`0008`, `0009`) or archived plan files in `docs/plans/archive/`.
- Do not remove the negative regex guard (`expect(code).not.toMatch(/quranPrisma|QURAN_DATABASE_URL|dotenv/)`) in `scripts/quran-static/__tests__/generate.test.mjs`.

## Decisions Made

- **Codebase sweep (`app/`, `scripts/`, `e2e/`, `.github/`, docs) surfaced three items beyond the issue summary:**
  - `app/types/prisma.ts` still imported `Prisma` from `@/app/generated/quran-client` for 4 types (`WordWithVerse`, `VerseForMark`, `PageMetadataWithChapter`, `RubWithVerses`) used by 10 reader/sidebar files; converting those to plain TypeScript types avoids editing any consumer file.
  - `scripts/generate-mushaf-thumbnails.js` still queried `quranPrisma` for verse `1:1` glyphs; updating it to read `public/quran/pages/{mushafId}/1.json` eliminates its DB dependency, while obsolete `scripts/dev/populate-qcf-v2-local.js` can be deleted cleanly.
  - `.github/workflows/cut-release.yml` checked `prisma/quran/schema.prisma` and `scripts/quran-seed/` on release cuts; those two obsolete checks will be pruned while keeping `prisma/app/migrations/` intact.
- **No new ADR needed:** ADR 0078 already covers the static cutover and explicitly anticipated `#751` retiring `furqan_quran`.
