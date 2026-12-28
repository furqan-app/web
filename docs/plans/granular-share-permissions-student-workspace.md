---
title: Granular Teacher/Viewer Permissions & Dedicated Student Workspace
type: feature
date: 2026-12-27
status: in-progress
area: marks
issue: 875
adr: [0086]
---

# Granular Teacher/Viewer Permissions & Dedicated Student Workspace

## Summary

Evolve Furqan's shared mushaf access (ADR 0012) into granular view/edit permissions controlled by the student (on share-code generation and editable anytime per granted teacher) and a dedicated student workspace shell under `/[locale]/mushaf/[grant]` covering Overview, Mushaf reader (view/edit), Student Marks list (view/edit), Plans & Daily Awrad (view/edit), Progress dashboard (view-only), and Quran Heart Map (view/edit). Ships all four child issues (#876, #877, #878, #879) in one branch and one PR.

## Root Cause / Approach

- **Schema & Permissions Core (#876):** Nullable `permissions Json?` on `MushafShareCode` and `MushafAccessGrant`. `null` resolves to legacy access (`mushafMarksView: true, mushafMarksEdit: true`, all others `false`). Strict input parser rejects `null`/malformed on API writes; malformed DB values fail closed. Centralized `requireGrantPermission` distinguishes `grant_revoked` vs `permission_denied` (both HTTP 200 envelope with `code: 403`).
- **Workspace Shell, Read-Only Reader & Marks List (#877):** `StudentWorkspaceProvider` + `StudentWorkspaceBar` on non-reader routes only (keeps reader full-bleed viewport & overlay untouched). `Nav` hides `ContinueReadingLink` on grant routes and adds compact Workspace link on reader routes. `MarkModal` supports `readOnly` static view. `StudentMarksList` is online-only React Query reusing extracted `enrichMarks` (`app/lib/marks/enrich.ts`).
- **Shared Plans & Progress (#878):** Extract user-scoped service functions into `app/lib/plans/service.ts` (`skipReminders: true` in grant mode). Parameterize `app/server/actions/plans.ts` and plan hooks with optional `grantId` and isolated query keys. Reuse `MyPlansList`, `PlansTodayHero`, `PlanAssignmentRow`, `PlansProgressTab`, `PlansBrowseDialog`, `CustomWirdForm`, `HeartPulsePlanDialog` with grant/readOnly gating and zero reminders/auto-write UI.
- **Shared Quran Heart Map (#879):** Extract DB logic into `app/lib/plans/memorization-service.ts`. Parameterize `useMemorizationMap` with optional `grantId`. Reuse `QuranHeartMapTab` + `SurahInspector` with `readOnly`, `canOpenMushaf`, and `canManageHeartPulse`.
- **Service Worker:** `NetworkOnly` for `/api/mushaf/*` and `/{locale}/mushaf(/*)?` ahead of `defaultCache`.

## Decision Tree / Algorithm

| Condition | Result |
|---|---|
| `grant` missing or `grant.viewer_user !== userId` | `403`, `error: "grant_revoked"` → client redirects to `/{locale}/mushaf?removed=1` |
| `grant` valid, requested permission `false` | `403`, `error: "permission_denied"` → client refreshes workspace permissions without kicking viewer out |
| DB `permissions === null \| undefined` | `LEGACY_GRANT_PERMISSIONS` (`mushafMarksView: true, mushafMarksEdit: true`, rest `false`) |
| DB `permissions` malformed non-null | All `false` (fail closed) |
| Any `*Edit === true` | Forces paired `*View = true` |
| `POST /api/mushaf/codes` | Requires ≥1 view permission; never writes `null` |
| `PATCH /api/mushaf/grants/[grantId]` | Owner-only; rejects `null`/malformed; allows all-false |
| `POST /api/mushaf/codes/redeem` | Copies resolved code permissions onto grant on BOTH `create` and `update` |
| Grant `heart-pulse` plan create/edit | Requires `plansEdit && heartView` |
| Grant `heart-pulse` `hifz`/`motafallit` check-off | Requires `plansEdit && heartEdit` |
| Grant reader `/pages/[id]` | Requires `mushafMarksView`; `readOnly = !mushafMarksEdit`; no `StudentWorkspaceBar` |
| Grant search `/search` | Requires `mushafMarksView` |
| Grant reminders / auto-write | Always hidden/disabled in grant mode regardless of edit permission |

## Verified Test Cases

- Legacy grant (`permissions = null`) opens `/mushaf/[grant]/pages/1` with edit access, sees only Mushaf tab, gets `permission_denied` on `/marks`, `/plans`, `/progress`, `/heart`.
- New code with `mushafMarksView: true, mushafMarksEdit: false` opens reader in read-only mode (`MarkModal` displays static mark/comment/author and hides Save/Remove).
- Re-redeeming a new code by the same viewer updates the existing grant's permissions.
- Downgrading a viewer's `mushafMarksEdit` mid-session returns `permission_denied` and does not redirect to `/mushaf?removed=1`; revoking the grant returns `grant_revoked` and redirects.
- Checking off `heart-pulse` `hifz` with `plansEdit: true, heartEdit: false` is rejected server-side with `permission_denied`.
- All-false grant `PATCH` leaves grant active with student workspace displaying the paused/empty state.

## Files to Change

- `prisma/app/schema.prisma` + migration — add `permissions Json?` to `MushafShareCode` and `MushafAccessGrant`
- `app/lib/mushaf/permissions.ts` + `.test.ts` — constants, resolver, strict validator, helpers
- `app/api/mushaf/access.ts` + `.test.ts` — `requireGrantPermission`, `grantAuthErrorResponse`
- `app/api/mushaf/codes/route.ts`, `app/api/mushaf/codes/redeem/route.ts`
- `app/api/mushaf/grants/route.ts`, `app/api/mushaf/grants/[grantId]/route.ts`
- `app/api/mushaf/[grantId]/pages/[pageId]/marks/route.ts`
- `app/api/mushaf/[grantId]/marks/route.ts` (new)
- `app/api/mushaf/[grantId]/plans/**`, `progress/route.ts`, `streak/route.ts` (new)
- `app/api/mushaf/[grantId]/heart/route.ts`, `heart/batch/route.ts` (new)
- `app/lib/marks/enrich.ts` (extracted from `app/api/marks/route.ts`)
- `app/lib/plans/service.ts` & `app/lib/plans/memorization-service.ts` (extracted)
- `app/server/actions/mushaf/accessGrants.ts`, `app/server/actions/plans.ts`, `app/server/actions/{getPageMarks,addPageMark,deletePageMark}.ts`
- `app/hooks/{use-reader-base-path,use-plans,use-today-assignments,use-plan-history,use-plan-streak,use-plan-dashboard,use-memorization-map}.ts`
- `app/contexts/StudentWorkspaceContext.tsx` (new)
- `app/components/mushaf/{PermissionsMatrix,StudentWorkspaceBar,StudentMarksList}.tsx` (new) + existing hub components
- `app/components/nav/Nav.tsx`, `app/components/search/SearchBar.tsx`
- `app/components/reader/{ReaderPage,ReaderPager,QuranSpread}.tsx`, `app/components/QuranSafha.tsx`, `app/components/MarkModal.tsx`
- `app/components/plans/{MyPlansList,PlansTodayHero,PlanAssignmentRow,PlansProgressTab,PlansBrowseDialog,CustomWirdForm,HeartPulsePlanDialog,AddPlanButton,QuranHeartMapTab,SurahInspector,MicroMushafGrid}.tsx`
- `app/[locale]/mushaf/[grant]/{layout,page,marks/page,plans/page,progress/page,heart/page,pages/[id]/page,search/page}.tsx`
- `app/sw.ts` — `NetworkOnly` for `/api/mushaf/` and `/{locale}/mushaf(/*)?`
- `messages/{ar,en}.json` — localized Arabic (RTL) & English (LTR) strings

## Constraints

- **ADR 0012:** `grantId` is never a capability; every route and page checks `viewer_user === authenticated user` and required scope.
- **ADR 0061:** Grant marks remain strictly online-only; never touch `app/lib/marks/store.ts`.
- **ADR 0030:** Plans/assignments/streaks/totals remain pure read-time derivations.
- **ADR 0077 / 0078:** Surah-page independence and scalar Quran refs only.
- **ADR 0081 / 0083:** Reuse `PageShell`, `PageHeader`, `SurfaceCard`, `EmptyStateCard`, `fq-focus-ring`, `fq-scroll-nice`, and 44px touch targets.
- **Next 16 / React 19:** Always `await params` and `await getLogger()`.

## What NOT to Do

- Do not mount `StudentWorkspaceBar` inside `/mushaf/[grant]/pages/[id]` reader routes.
- Do not redirect to `/mushaf?removed=1` on `permission_denied`.
- Do not expose viewer reminders, notifications, or auto-write controls in grant mode.
- Do not default new share codes to `permissions: null`.
- Do not allow `plansEdit` alone to mutate `UserSurahPageMemorization` during Heart Pulse check-off.
- Do not allow `/api/mushaf/*` or `/{locale}/mushaf/*` to hit `defaultCache` in `app/sw.ts`.
- Do not create a PR or push until final DeepSeek review, browser UX check, and user manual testing.

## Decisions Made

- Keep `marksList` and `mushafMarks` as separate scopes per issue #876 spec so students can share page reading without exposing the full searchable marks index (or vice versa).
- Keep `plansEdit` as one scope covering daily check-off and plan CRUD (with Heart Pulse requiring `heartView` / `heartEdit`).
- Keep `progressView` independent from `plansView`.
- Recorded in ADR 0086.
