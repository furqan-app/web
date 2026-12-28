# ADR 0086: Granular Share Permissions & Dedicated Student Workspace

**Status:** accepted
**Date:** 2026-12-27
**Related:** [ADR 0012](0012-shared-mushaf-access.md), [ADR 0061](0061-offline-first-marks-sync.md), [ADR 0030](0030-plan-engine-derived-assignments.md), [ADR 0077](0077-quran-heart-memorization-map.md), [ADR 0078](0078-heart-pulse-smart-wird.md), [ADR 0081](0081-ui-type-scale-and-surface-primitives.md), [ADR 0083](0083-material-tonal-chrome-and-system-bar-continuity.md)
**Issue:** #875 (#876, #877, #878, #879)

## Context

ADR 0012 introduced one-time share codes and persistent `MushafAccessGrant` records allowing a teacher/viewer to view and edit marks on a student's mushaf via `/[locale]/mushaf/[grant]/pages/[id]`. Access was all-or-nothing and offered no visibility into the student's marks list, learning plans/daily awrad, progress dashboard, or Quran Heart Map.

Epic #875 evolves sharing into granular view/edit permissions controlled by the student and a dedicated student workspace under the existing `/[locale]/mushaf/[grant]` route prefix.

## Decision

1. **Nullable `permissions Json?` column on `MushafShareCode` and `MushafAccessGrant`.**
   - `null` / `undefined` in existing rows always resolves in code to legacy access only: `mushafMarksView: true, mushafMarksEdit: true`, all other 7 scopes `false`. Existing grants never silently gain new capabilities on migration.
   - New share codes created via `POST /api/mushaf/codes` always persist an explicit normalized permission object (never `null`) and require at least one view scope.
   - `PATCH /api/mushaf/grants/[grantId]` rejects `null`/malformed payloads and allows all-false (paused grant — student remains listed with a graceful "no sections enabled" workspace state).
   - Malformed non-null JSON in the database fails closed (all `false`).
   - Implication rule enforced both client- and server-side: `*Edit: true` implies `*View: true`.

2. **Flat 9-scope permission model.**
   - `mushafMarksView`, `mushafMarksEdit`
   - `marksListView`, `marksListEdit`
   - `plansView`, `plansEdit` (covers both daily check-off and plan CRUD)
   - `progressView` (view-only)
   - `heartView`, `heartEdit`

3. **Distinguished 403 contract (`grant_revoked` vs `permission_denied`).**
   - `requireGrantPermission(grantId, viewerId, permission?)` returns `{ ok: false, reason: "revoked" }` when the grant is missing or `viewer_user !== viewerId`, and `{ ok: false, reason: "forbidden", grant, permissions }` when the grant is valid but lacks the requested scope.
   - APIs return `code: 403` with `error: "grant_revoked"` or `error: "permission_denied"`.
   - Clients redirect to `/{locale}/mushaf?removed=1` **only** on `grant_revoked`. On `permission_denied`, clients degrade gracefully and refresh workspace permissions without ejecting the viewer.

4. **Dedicated student workspace shell under `/[locale]/mushaf/[grant]` — reader viewport untouched.**
   - Non-reader workspace routes (`/`, `/marks`, `/plans`, `/progress`, `/heart`) display `StudentWorkspaceBar` (student avatar/name, permission-filtered route links with 44px targets, and Exit link to `/{locale}/mushaf`).
   - Reader routes (`/pages/[id]`) do **not** render `StudentWorkspaceBar`, preserving reader height, overlay lifecycle, and `--fq-desktop-chrome-top` invariants (ADR 0028, ADR 0079, ADR 0083). Reader routes keep `ViewingChip` plus a compact Workspace link in `Nav`.
   - `Nav` hides the viewer's personal `ContinueReadingLink` on all `/mushaf/[grant]/*` workspace routes.
   - Because Next.js layouts do not rerun on sibling route transitions, every grant `page.tsx` performs its own server-side permission guard, and `StudentWorkspaceProvider` refreshes permissions on focus and on `permission_denied`.

5. **Heart Pulse cross-domain permission guard.**
   - Creating or editing a `heart-pulse` plan under a grant requires `plansEdit && heartView`.
   - Checking off `hifz` or `motafallit` on a `heart-pulse` plan (which updates `UserSurahPageMemorization` per ADR 0078) additionally requires `heartEdit` so `plansEdit` alone can never mutate the student's Quran Heart Map.

6. **Viewer-only personal state stays completely isolated in grant mode.**
   - Student marks list is strictly online-only via React Query and never reads/writes the viewer's `localStorage` marks store (ADR 0061).
   - Reminders UI, reminder queries/mutations, `bindDedicatedReminderSafe`, and auto-write indicators are disabled/hidden for all grant views (both view and edit).

7. **Service worker `NetworkOnly` exclusion.**
   - Both `/api/mushaf/*` and `/{locale}/mushaf(/*)?` document/RSC requests use `NetworkOnly` ahead of `defaultCache` in `app/sw.ts` so student data and revoked grants are never served from cache.

## Consequences

- Zero breaking changes to existing share links, middleware matchers, or legacy grants.
- Single source of truth for plan derivation (`app/lib/plans/service.ts`), mark enrichment (`app/lib/marks/enrich.ts`), and memorization reads/writes (`app/lib/plans/memorization-service.ts`).
- Offline use of another user's data remains intentionally unsupported (ADR 0012 / ADR 0061).
