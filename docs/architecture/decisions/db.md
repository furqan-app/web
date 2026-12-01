# Db — Decisions

Active decisions for the `furqan_app` database, static Quran JSON pipeline, and PageMetadata (legacy `furqan_quran` DB sections retained below as superseded history). Part of `docs/architecture/decisions/`; always-loaded index is [`../DECISIONS.md`](../DECISIONS.md).

---

## Database Connection

**Status:** active (updated `#751` — single DB `furqan_app`)

**Decision:** Application data (`furqan_app`) runs on MySQL port **3308** in local dev (`compose.yml`'s `app-db`, user `app_user`; phpMyAdmin on `8081`). All DB queries go through `appPrisma` exported from `app/utils/db.ts` (client generated to `app/generated/app-client` from `prisma/app/schema.prisma`, using versioned migrations per [ADR 0051](../adr/0051-prisma-migrations-app-db.md)). `PrismaClient` is constructed **without an explicit datasource URL** so Prisma reads `APP_DATABASE_URL` at query time via schema `env()`. See [ADR 0010](../adr/0010-prisma-no-explicit-datasource-url.md) and [ADR 0078](../adr/0078-static-quran-indexes-without-db.md). Quran content is no longer stored in MySQL (`furqan_quran` retired in `#751`).

**Constraints:**
- Do not use port 3306 in dev — `app-db` runs on **3308**.
- `Chapter.pages` in static `public/quran/chapters.json` is a `"startPage-endPage"` string (e.g. `"1-21"`), not an array.
- Do not pass explicit datasource URLs to PrismaClient constructors — `new URL()` at module scope crashes Next.js builds when env vars are absent (ADR 0010).
- `connection_limit=1` must be embedded in `APP_DATABASE_URL` (e.g. `?connection_limit=1`) rather than added programmatically. Hostinger caps at 75 connections per DB user; with worker processes during builds/SSR, keeping `connection_limit=1` avoids exhausting the cap.
- Never store Quran content tables in `furqan_app`: keep `Mark`/`User`/`UserPlan` Quran links as scalar references (`marked_id`, `page_number`, etc.) alongside static JSON under `public/quran/`.
- There is no raw `mysql2` connection export from `db.ts` — if a raw connection is ever needed, create it inside the function that uses it, not at module scope.
- In dev, `appPrisma` is cached on `globalThis` (guarded to `NODE_ENV !== "production"`) so Next.js HMR reuses the same client/pool across module reloads instead of opening new connections on every edit. See `docs/plans/fix-dev-hmr-prisma-connections.md`. Do not remove this guard as "unnecessary".

---

## Database Split (Quran vs Application)

**Status:** superseded by ADR 0078 / #751 (2026-11-29)

**Decision:** Quran content and application data lived in two separate MySQL databases, each with its own Prisma schema and generated client. See [ADR 0008](../adr/0008-quran-app-database-split.md). (`#748`–`#751` moved all Quran content reads/generation to static JSON under `public/quran/` and retired `furqan_quran`, `quranPrisma`, and `prisma/quran/`; only `furqan_app` remains, keeping its scalar-only references intact.)

| Domain | Database | Env var | Client | Models |
|---|---|---|---|---|
| Quran content (read-only, portable) | `furqan_quran` | `QURAN_DATABASE_URL` | `quranPrisma` | `Chapter`, `Verse`, `Word`, `PageMetadata`, `Rub`, `RubVerseMapping` |
| Application data (mutable, shared remote) | `furqan_app` | `APP_DATABASE_URL` | `appPrisma` | `User`, `Mark` |

Schemas live at `prisma/quran/schema.prisma` and `prisma/app/schema.prisma`; clients generate to `app/generated/quran-client` and `app/generated/app-client` (imported via `@/app/generated/…`) and are both re-exported from `app/utils/db.ts`. `furqan_app` uses **versioned Prisma migrations** (`migrate dev` locally, `migrate deploy` in the build script) — see [ADR 0051](../adr/0051-prisma-migrations-app-db.md). `furqan_quran` is applied with `prisma db push --force-reset` by the seeder (ADR 0009) — no migration history, by design.

`app/generated/` is git-ignored (build artifact). A `postinstall` script regenerates both clients on `npm install` (no `.env.local` needed — `prisma generate` reads no DB URL), so CI/builds always have them. `npm run prisma-generate` runs both; per-domain scripts are `quran-generate`/`app-generate`, `quran-studio`/`app-studio`, `quran-db-push` (Quran only — App DB schema changes use `app-migrate-dev`).

**Constraints:**
- **Never add a foreign key or Prisma relation that crosses the two domains.** `Mark`/`User` reference Quran locations and users by scalar id only (`marked_id`, `page_number`, `from_user`, `to_user`). A cross-domain relation would make the databases inseparable and break the future device-local Quran DB (mobile). This is the load-bearing invariant of the split.
- Use `quranPrisma` for Quran content queries, `appPrisma` for user/interaction queries. Never reach for a single `prisma` — it no longer exists.
- Prisma types (`Verse`, `Mark`, `Prisma`, etc.) import from the correct generated client output path, not `@prisma/client`.
- The Quran schema must stay self-contained and provider-agnostic (no dependency on the app schema) so it can ship as a device-local DB later.

---

## Local Development Databases (Docker & Seeding)

**Status:** superseded by ADR 0078 / #751 (2026-11-29)

**Decision:** Local dev previously ran two MySQL 8.0 containers (`quran-db` on 3307 + `app-db` on 3308) with a destructive QDC database seeder (`scripts/quran-seed/`). After `#751`, `compose.yml` runs only `app-db` (`furqan_app` on 3308) + `phpmyadmin` (`8081`), and `npm run generate:quran` regenerates `public/quran/` directly from QDC without any Quran DB container.

**Seeding:** `furqan_quran` is (re)generated by the reproducible seeder — see [ADR 0009](../adr/0009-reproducible-quran-seeder.md). One command runs `prisma db push --force-reset` (Prisma owns the schema), fetches `chapters` (QDC `/chapters`) and `verses`+`words` (QDC by-page), and **derives** `page_metadata`/`rubs`/`rub_verse_mappings` from `verses` in FK order. It is destructive and refuses without `--force`. This replaces the earlier one-time path (scraper for `verses`/`words`/`page_metadata` + `quran_db.sql` dump-copy for `chapters`/`rubs`/`rub_verse_mappings`). App tables `users`/`marks` → `npm run app-db-push`.

**Constraints:**
- Prisma owns the `furqan_quran` schema; the seeder never hand-writes DDL. `hizbs`/`hizb_verse_mappings` are not in the Prisma schema and are out of scope until the models are added.
- `Verse.rub_el_hizb_number` is a **global** rub index (1–240), not within-hizb 1–4 — the seeder groups by it directly to build `rubs`/`rub_verse_mappings` (same fact behind the page-metadata `hizb_number*4 - rub_el_hizb_number` math). QDC `chapters.pages` is an array → store as `"start-end"` string; `translated_name` is an object → store `.name`.
- `Verse.text_uthmani`/`Verse.text_imlaei_simple` hold **full verse text** and are `String @db.Text` — Prisma's default `VARCHAR(191)` overflows on long verses (e.g. 2:282). Word-level text columns (`Word.text_uthmani`, `code_v1`, `code_v2`, `qpc_uthmani_hafs`, `text`) are single-word and correctly stay plain `String`; don't widen those "for consistency."
- If a compose DB container ever comes up with a host-port conflict, it can end up detached from the compose network (no service-name DNS — phpMyAdmin can't resolve it); `docker compose down && docker compose up -d` recreates it cleanly. Check `ss -tlnp | grep 3307` before starting if the scraper project's own MySQL (also 3307) might be running.
- `Word.audio_url`'s trailing file number is rewritten to always equal `Word.position` for `char_type_name === "word"` rows — QDC's raw number double-counts Rub-el-hizb/waqf marks it fuses into the adjacent word's `text_uthmani` instead of giving them their own row (see ADR 0009 Addendum 2026-07-15). Never trust the raw QDC `audio_url` number as-is.

---

## PageMetadata

**Status:** active

**Decision:** Per-page structural info (`surah_id`, `juz_number`, `hizb_number`, `hizb_position`) is derived in memory at static-generation time by `scripts/quran-static/generate.js` and emitted into `public/quran/pages/{mushafId}/{page}.json`. Not computed at request runtime.

**`hizb_position` values:** `null` (no new rub starts on this page), `"hizb"`, `"hizb-quarter"`, `"hizb-half"`, `"hizb-three-quarters"`.

---

## Build-Generated Static Quran Indexes (DB-Free Pipeline)

**Status:** active

**Decision:** All committed Quran text, division, and layout JSON under `public/quran/` (excluding `reciters-*.json`, which is generated from MP3Quran by `scripts/quran-reciters/generate.js`) is generated by a single DB-free QDC pipeline (`scripts/quran-static/generate.js` via `npm run generate:quran`, with individual `generate:quran-*` scripts delegating to it with zero DB dependency). Existing client assets (`chapters.json`, `juz-starts.json`, `search-index.json`, `pages/{mushafId}/{page}.json`, `verse-pages/{mushafId}.json`) are emitted byte-identically alongside four server/service indexes (`page-bounds/{mushafId}.json`, `rubs.json`, `verses.json`, `words.json`). See [ADR 0078](../adr/0078-static-quran-indexes-without-db.md).

**Constraints:**
- **Atomic writes only:** Fetch all pages across all registered mushaf editions into memory and run `validateLayouts` and completeness checks before writing any file; write via two-phase temp staging, rename, and destination rollback so partial failures never corrupt `public/quran/`.
- **Byte-for-byte parity on existing outputs:** Preserve `pageMetadata.id` deterministic numbering (`mushaf 2` → `1..604`, `mushaf 19` → `605..1208`, `mushaf 1` → `1209..1812`) and exact field ordering across `chapters.json`, `juz-starts.json`, `search-index.json`, `pages/*/*.json`, and `verse-pages/*.json`; verify via `--verify-existing`.
- **Zero client precache growth:** Keep `page-bounds/*.json`, `rubs.json`, `verses.json`, and `words.json` excluded from `globPublicPatterns` in `next.config.mjs` and `app/sw.ts` precache flows so mobile PWA and Capacitor memory/storage never grow.
- **Edition vs riwayah separation:** Edition-scoped files stay keyed by `{mushafId}` (`pages`, `verse-pages`, `page-bounds`), while text/division indexes (`chapters`, `juz-starts`, `search-index`, `rubs`, `verses`, `words`) remain grouped by riwayah semantics (Hafs today) so future riwayat (e.g., Warsh, Qaloon) can be added cleanly.
- **Server-side read split (`app/lib/quran/static-data.ts`):** Cache shared aggregate indexes (`rubs.json`, `verses.json`, `words.json`, `page-bounds/{mushafId}.json`, `verse-pages/{mushafId}.json`) once per process with promise eviction on failure so transient read errors recover; keep per-page reads (`pages/{mushafId}/{page}.json` in `getPageWords`) direct and uncached from disk so SSR builds and dynamic grant renders never retain 23 MB+ of page JSON per edition in Node RAM.
