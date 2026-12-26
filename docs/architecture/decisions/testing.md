# Testing — Decisions

Active decisions for testing & CI — Playwright e2e, CI gates, dev ergonomics. Part of `docs/architecture/decisions/`; always-loaded index is [`../DECISIONS.md`](../DECISIONS.md).

---

## E2E Testing (Behavioral Playwright Suite)

**Status:** active

**Decision:** Playwright (`@playwright/test`) drives behavioral/functional end-to-end tests against the full committed static Quran JSON under `public/quran/` (all 604 pages) and a **dedicated, disposable** `app-db-e2e` MySQL container (`compose.e2e.yml` locally on port `3310`, separate from dev's `compose.yml`; GitHub Actions service container in `.github/workflows/e2e.yml`). CI and local test runs reset `app-db-e2e` via `npm run e2e:setup`, seed test user `id=1`, then run `next build && next start` (legacy `quran-db-e2e` and `quran-fixture.sql` were retired in `#751` after static JSON cutover under ADR 0078). Sibling functional test suites exercise reader navigation, search, sidebar drawer, settings persistence, and word marking. Visual screenshot diffing (`toHaveScreenshot`) and committed baseline PNGs are deprecated and removed (ADR 0022 Addendum 2026-08-27). See [ADR 0022](../adr/0022-visual-e2e-testing.md).

**Constraints:**
- Never point `e2e:setup` (or `compose.e2e.yml`) at the dev database in `compose.yml` (`app-db` on 3308) — it force-resets `furqan_app_e2e` on every run (`app-db-e2e` on port 3310).
- `app-db-e2e` gets its Prisma schema pushed via `prisma db push` in `e2e:setup`; test suites create and manage any required app-level seed or session fixtures explicitly.
- Quran content in E2E comes directly from committed `public/quran/` static JSON (regenerated via `npm run generate:quran`), requiring no SQL fixture load.
- On failure in CI, the Playwright HTML report is uploaded as a standard GitHub Actions artifact (`playwright-report/`). Dedicated `gh-pages` deployments and sticky PR comments for screenshot diffing are discontinued.
- Tests assert behavioral outcomes and interactive state transitions (DOM visibility, navigation URL, focus, accessibility roles, and localStorage persistence) rather than pixel-diff matching.
- **Locators in the search test must be scoped to the searchbar under test.** Mobile opens search in a dialog while the nav's own searchbar stays mounted, so two `SearchQueryResults` render and any page-level locator fails with a Playwright strict-mode violation.
- **Assert reader and navigation chrome by `data-testid`, never by localized `aria-label` text.** A localized text match (e.g. `button[aria-label*="خطط"]`) silently breaks when copy or translations change (e.g. #597 renaming to "أشّر ورد اليوم"); interactive chrome targeted by specs must carry a stable `data-testid` (e.g. `data-testid="plans-widget-trigger"`).
- **E2E assertions must be unconditional — never wrap assertions in conditional visibility guards.** A conditional check (`if (await x.isVisible()) { ...assert... }`) turns the test into a silent no-op when the database fixture does not contain the required prerequisite data (caught in #600 when the plans hero reminder row passed vacuously on an empty fixture). If a test requires specific state, seed it deterministically in the test setup (e.g. `createTestPlan` / `clearUserPlans` in `e2e/helpers/auth.ts`) and assert presence unconditionally.


---

## Dev-Mode Diagnosis: Hook-Count Errors Are Not Evidence

**Status:** active

**Decision (2026-09-11, #598):** A `Rendered more hooks than during the previous render` error seen in `next dev` is **not** evidence of a Rules-of-Hooks bug — verify it on a production build before investigating. Fast Refresh can hot-swap a module into an already-mounted fiber whose recorded hook list is shorter than the new source's, and React reports the mismatch against the component with a full stack, indistinguishable from a genuine violation. It survives `rm -rf .next` and a dev-server restart, because the drift lives in the mounted client fiber, not in the build.

**Constraints:**
- Before investigating any hook-count error seen in `next dev`, reproduce it on a production build (`next build` + `next start`). If it does not reproduce there, it is a dev artifact — stop.
- When reading accumulated console output, establish an empty baseline first. The buffer survives soft navigation and can outlive the page, so an error from an earlier run reads identically to a fresh one — a "reproduction" that reuses the same tab proves nothing.
- A healthy post-action end state (the element gone, the write landed) is observationally identical to an error-boundary teardown. Never infer a crash from a missing element alone.

---

## CI: E2E Skip on Config-Only PRs

**Status:** active

**Decision:** `.github/workflows/e2e.yml` uses `on.pull_request.paths-ignore` (not an allowlist) to skip the suite when every changed file in a PR matches: `docs/**`, `.claude/**`, `.agents/**`, `.opencode/**`, `**/*.md`, `.mcp.json`, `.mcp.json.example`, `furqan-workflow.excalidraw`, `eslint.config.mjs`, `tsconfig.json`. See `docs/plans/skip-e2e-config-changes.md`.

**Rationale:** An ignore-list defaults safe — any new/unrecognized path still triggers the suite. An allowlist would default unsafe, silently skipping e2e for new UI-affecting paths until someone remembers to add them.

**Constraints:**
- When adding a new top-level directory or root config file, decide explicitly whether it can affect rendered output before adding it to this ignore list — do not add out of convenience.
- `.github/workflows/**` is deliberately not in the ignore list, so changes to the workflow itself (including this list) still get tested.

---

## CI: Quality Gate (Lint, Type-Check & Unit Tests)

**Status:** active

**Decision:** `.github/workflows/ci.yml` runs on every `pull_request` as a fast, database-free quality gate executing `npm run lint`, `npm run type-check` (`next typegen && tsc --noEmit`), and `npm test` (`vitest run`) sequentially on a single runner. It uses `concurrency` cancellation and `on.pull_request.paths-ignore` for `docs/**`, `.claude/**`, `.agents/**`, `.opencode/**`, `**/*.md`, `.mcp.json`, `.mcp.json.example`, `furqan-workflow.excalidraw`. See `docs/plans/ci-quality-gate.md`.

**Rationale:** Provides instant feedback on PRs without provisioning Docker containers or MySQL databases, while catching lint, TypeScript, and unit test regressions before merging.

**Constraints:**
- Do not ignore `eslint.config.mjs` or `tsconfig.json` in `ci.yml` — configuration changes must trigger lint and type-checking.
- Must not depend on running database containers; client generation is handled offline via `npm ci`'s `postinstall`.
- `next-env.d.ts` is tracked in git (unignored) and updated by `next typegen` (including `.next/dev/types` for Next 16) so `npm run type-check` runs deterministically on clean checkouts.
- Quality steps run with `if: steps.install.outcome == 'success'` so all diagnostics run after successful install, but skip cleanly if dependency installation fails.

---

## Developer Ergonomics: Local E2E Against a Production Build & Worker Concurrency Limits

**Status:** active

**Decision (2026-08-27, superseded in part 2026-09-03):** Playwright's web server is a production build (`npm run e2e:build && npm run e2e:start`) both locally and in CI. Locally, `reuseExistingServer: !process.env.CI` means `npm run e2e:serve` in a separate terminal builds once and every later `npm run e2e:test` / `npx playwright test` run attaches to that server; CI always builds fresh. Next.js build concurrency (`experimental.cpus`) in `next.config.mjs` is capped at 2 CPU workers locally (overrideable via `NEXT_BUILD_CPUS`); in CI it is unconstrained. Local Playwright worker concurrency (`workers`) defaults to 2 (overrideable via `PLAYWRIGHT_WORKERS`); CI is unconstrained. See `docs/plans/local-e2e-build-path.md` (Issue #524) and the archived `docs/plans/archive/local-build-and-test-ergonomics.md` (Issues #450, #516).

**Superseded (2026-09-03, Issue #524):** The original decision used `next dev` as the local web server to skip the 1,208-page build. Measured on a 31 GB / 16-core machine (~19 GB free at idle), running one spec file (`tafsir-sheet.spec.ts`) that way consumed ~16 GB of RAM and all 2 GB of swap over ~9 minutes and **failed every test** (each `page.goto` exceeds the 60 s timeout waiting for the reader route to compile). `experimental.cpus` does not cap `next dev`'s webpack compilation, and capping Playwright workers only changes how many on-demand compiles run at once, not the per-run heap cost. The same spec against `e2e:start` **passed 8/8 in 17 s with no measurable memory growth**; the one-time `e2e:build` is bounded (~4 min, ~3 GB, no swap, load ≤ 7 under the 2-CPU cap). `next dev` is therefore removed from the E2E path.

**Rationale:** A production build is a bounded, once-per-session cost that `reuseExistingServer` amortises across every run in that session; `next dev`'s on-demand compilation of a data-heavy route is unbounded in memory and does not complete within the test timeout. Serving pre-rendered pages keeps local E2E fast and flat on memory while staying identical to what CI validates.

**Constraints:**
- Local Playwright must support `reuseExistingServer: true` — this is what makes `e2e:serve` (build once) compose with repeated `e2e:test` runs, and it is off in CI so CI always builds fresh.
- **A zombie `next-server` still listening on the e2e port is silently adopted by `reuseExistingServer: true`.**
  If it was built from another branch or carries a different `.env` (e.g. a stale `NEXTAUTH_SECRET`), specs
  fail in misleading ways — every authenticated spec hits the sign-in wall because the stale server can't
  decode the test JWT, which reads like a broken auth *helper* rather than a stale process. When local E2E
  behaves inexplicably, `ss -tlnp | grep :3000` (or `fuser -k 3000/tcp`) and rebuild before debugging the test.
- **Running `e2e:build` in a worktree that has a live `next dev` server clobbers the shared `.next`.** The dev
  server then serves a broken half-production build (missing vendor chunks, then bare 404s). Stop that
  worktree's dev server before `e2e:build`, then restart it afterward.
- **After `signOut()` in a Playwright spec, assert session state via `context.cookies()`, not
  `page.evaluate(() => fetch("/api/auth/session"))`.** `signOut()` triggers a hard navigation; a `fetch`
  inside `page.evaluate` races it and throws "execution context destroyed", making the assertion flaky.
- CI must keep running `npm run e2e:build && npm run e2e:start` with unconstrained workers to validate full SSG static generation before merging.
- Local `next build` worker count defaults to 2 cores unless overridden by `NEXT_BUILD_CPUS`; do not remove this cap (every local E2E session now runs a build).
- Local Playwright worker count defaults to 2 unless overridden by `PLAYWRIGHT_WORKERS`.
- A worktree must be buildable before local E2E: `app/generated` is produced by `npm run postinstall` (`prisma generate` for `prisma/app/schema.prisma`), never symlinked from another worktree — a symlink breaks `next build` with `Module not found: @/app/generated/app-client`.
- **The e2e app database carries no migration history, so new `furqan_app` migrations never reach it.**
  They are created by `prisma db push`, so `prisma migrate deploy` against `.env.e2e` fails with
  **P3005** ("the database schema is not empty") rather than applying anything. A spec that depends on
  a newly-migrated column therefore fails on a schema error unrelated to the code under test — found
  when `#544`'s `Mark.client_updated_at` was absent from `furqan_app_e2e` while verifying `#560`.
  When a spec needs a new column, apply that migration's SQL to the e2e DB by hand (or recreate the
  DB from the current schema); do not try to baseline it mid-task.
- Agents do not run test suites locally by default (CI runs lint, type-check, unit tests, and Playwright automatically on PRs). When needed, agents run targeted unit tests (`npx vitest run <path>`) for pure logic changes, and run targeted Playwright specs against `npm run e2e:serve` only when authoring/updating E2E tests.
