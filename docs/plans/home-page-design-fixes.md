---
title: Home Page Design Fixes & Native-Like Inner Lists
type: feature
date: 2026-12-31
status: implemented
area: theming
issue: 743
adr: [0081, 0087]
---

# Home Page Design Fixes & Native-Like Inner Lists

## Summary

Delivers [issue #743](https://github.com/furqan-app/web/issues/743) (building on #741 and #742):

1. **Dark-theme contrast & depth baseline**: decoupled `.theme-dark`'s `--accent-foreground` from `--primary` (5.0:1 vs `--accent`), raised `--muted-foreground` (5.0:1 vs `--card`), and adopted depth-only hover lift (`.fq-hover-lift` / `.fq-hover-card`) without color shifts or sideways movement.
2. **Personal home & local-first visit streak (ADR 0087)**: recomposed `app/[locale]/page.tsx` into a compact emerald **Continue Reading** card (shared geometric ornament mask, surah glyph, "page N of 604" progress bar) paired with `HomeActivity` (local-first cross-device visit streak with flame icon + due-only account-scoped daily awrad progress; stacked cleanly with a hairline divider on mobile, equal two-column cards on desktop) above the full-width 4-per-row separate `.fq-card` surah index and live navigation search.
3. **Native-like inner lists (Marks, Plans, Progress, Plan Creation, Shared Mushaf)**: unified **Group cards** with hairline rows and **Data rows** (neutral icon+label pill, details beside it, content on line 2), monochrome filter chip row and threaded comment bubbles with preserved `edited_at` timestamps on `/marks`, 7-day horizontal streak dashes + 2-day consecutive floor + Heart Map bridge on `/plans` Progress tab, clean two-group `PlansBrowseDialog` + flattened `CustomWirdForm` with collapsible `StartPointPicker` and localized `QuantityStepper`, and reader `PlansWidget` + student workspace bar polish.
4. **App-wide unified Navigation Tabs & Choice Chips**: replaced boxed segmented tracks across the app with unboxed emerald underline tabs (`SegmentedTabs`, `components/ui/tabs.tsx`, `Sidebar`, `StudentWorkspaceBar`) and unboxed compact `rounded-full` tonal choice chips (`app/components/ui/choice-chip.ts`), eliminating dark-mode luminance inversion.

## Explicitly Deferred Out of This Pass

- **Settings sidebar (`app/components/SettingsSidebar.tsx`, `app/components/settings/SettingsSection.tsx`)**: Not yet reviewed or redesigned in this pass (#743 closing scope). Only the 4 memorization choice pickers inside `OfflineMemorizationSection.tsx` were migrated to the unified `choiceChipClassName` style as part of the app-wide tabs/chips pass; a full Settings sidebar visual/UX review remains deferred to a follow-up task.

## Approach & Approved Patterns

### 1. Dark-theme contrast & hover language

| Token (`.theme-dark` only) | Was | Now | Ratio |
|---|---|---|---|
| `--accent-foreground` | mirrors `--primary` | decoupled emerald lightness | ≥5.0:1 vs `--accent` & `--card` |
| `--muted-foreground` | 4.1:1 vs `--card` | raised lightness | ≥5.0:1 vs `--card` |
| `--primary` | — | untouched | white-on-primary stays ≥5.09:1 |

Clickable cards and tiles signal hover through subtle vertical depth lift + cast (`.fq-hover-lift` / `.fq-hover-card`) gated on `@media (hover: hover) and (pointer: fine)` and disabled under `prefers-reduced-motion: reduce`, never color shifts or sideways movement.

### 2. Personal Home & Local-First Visit Streak (ADR 0087)

- **Layout**: Reading section (heading + `HomeContinueReadingCard` + `HomeActivity`) stacks above the full-width Surah Index (`HomeSearch` + 1/2/3/4-column `SurahList` of separate `.fq-card` tiles with mirrored geometric ornament `public/images/surah-ornament.png`). On phones, `HomeContinueReadingCard` and `HomeActivity` form one combined card with stacked hairline rows (`streak` above `today's awrad` so `٠ من ٥` never wraps); on desktop (`lg+`), they sit side by side as two equal cards. Active search hides personal reading/activity while preserving focus and jump/filter/clear contracts.
- **Visit streak**: `VisitSync` mounts in `app/[locale]/layout.tsx` and records unique local-calendar visit dates (`localVisitDate`) on visible launch, foreground return, and midnight rollover. Guests store locally and merge into an account only on observed sign-in (single-snapshot `recoverGuestClaim` avoids cross-tab deletion races). Online confirmed `"unauthenticated"` resets owner to `"guest"` so expired sessions never leak or write into a previous account; offline preserves the provisional local partition per ADR 0087. Reader routes (`/pages/`) defer sync via idle callback. `/api/visit-days` and `/api/plans/today` are `NetworkOnly` in `app/sw.ts` ahead of `...defaultCache`, and `/api/plans/today` rejects `expectedUserId` mismatches with `409`.

### 3. My Marks (`MyMarksList.tsx`)

- Monochrome horizontal filter chip row (`role="group"`, `aria-pressed`, `fq-scroll-nice`, wraps at `md+`, solid primary active).
- One **Group card** per surah (`SurahNumberStar` compact + surah glyph + `11px` count pill) with hairline rows: neutral category pill (coloured icon only) + locale-comma verse/page beside it, Uthmanic snippet (`16px` / `17px`), and threaded comment bubble (`MarkComment`, no nested `tabIndex` inside `<Link>`).
- `/api/marks` returns `edited_at` (`client_updated_at ?? updated_at`) and `sync.ts` persists it on pull so relative timestamps stay accurate. Infinite scroll windowing (`#551`) is preserved.

### 4. Plans Hub, Progress Tab, Creation Dialog & Reader Widget

- **Today & My Plans (`MyPlansList.tsx`, `PlansTodayHero.tsx`, `PlanAssignmentRow.tsx`)**: Group cards for Today's wird, Active plans, and Completed plans; Data rows with neutral icon+label pills, default active/general-reminder states unlabelled, actions consolidated in the ⋮ menu, completion return bridge CTA (`plans-hero-view-progress`) in all-done hero state, and `hidePlanName` in `PlansWidget` so custom wird names are not repeated beneath their group heading.
- **Progress Tab (`PlansProgressTab.tsx`, `streak.ts`, `dashboard.ts`, `khatma-progress.ts`)**:
  - Top Khatma Hero & 30-day momentum card removed as misleading; Progress leads directly with the 4-activity **Activity Streaks** card (`progress-streaks-grid`).
  - Pure read-time derivation (ADR 0030): `ActivityStreakResult` adds `week: DayStatus[]` (7 entries, oldest first, ending at `today`) and `longestStreak`. `deriveActivityStreaks` follows Rule D3 (`"done"` when ≥1 same-activity assignment completed); `computeLongestStreak` bridges `"none"` days only between `"done"` days (never inflating weekly `longestStreak` with trailing rest days). Client-callable `pagesToJuzEquivalent` lives in Node-free `app/lib/plans/khatma-progress.ts` so `PlansProgressTab` imports `dashboard.ts` type-only.
  - 7-day horizontal rounded dashes (`grid-cols-7 gap-1.5`, `h-2 rounded-full`: emerald done, calm red `bg-destructive/55 dark:bg-destructive/60` missed past, hollow emerald outline today pending, neutral mini-bar rest day) with short weekday labels (`اليوم`/`Today` emerald), 3-state header legend, per-cell 7-day tally, header pill counting due-today activities only, rest-day `"No wird due"` copy, and `>= 2` day minimum for consecutive streak / personal best.
  - Cumulative Totals (`progress-totals-card`) shows thin `h-1` emerald cycle bar + `11px` juz equivalent + cycle percentage, with verses first and pages in parentheses `(…)`.
  - Clickable **Qur'an Heart Bridge** (`progress-heart-bridge`) links to `/heart` (or `/mushaf/[grant]/heart` gated on `workspace?.permissions.heartView` in student views).
- **Plan Creation (`PlansBrowseDialog.tsx`, `CustomWirdForm.tsx`, `StartPointPicker.tsx`, `QuantityStepper.tsx`, `PlanEnrollForm.tsx`, `HeartPulsePlanDialog.tsx`, `AddPlanButton.tsx`)**:
  - Unified inline `ViewHeader` (`44px` Back + centered title + close `×`), two hairline Group cards with neutral circular icon chips, accurate `isPresetCurrentlyActive` detection (`weekday: 5`, `unit: "page"`, `repeat: true`), calm `44px` Enroll pill / emerald `✓ Active` indicator, neutral circular icon chip on `AddPlanButton` empty state.
  - Flattened `CustomWirdForm` section cards, collapsible hairline `StartPointPicker` (collapsed at page 1), shadcn `<Switch>` replacing raw browser checkbox for repeat khatma, calm neutral live summary with activity icon (leaving submit CTA as sole solid emerald button), and `locale` prop on `QuantityStepper` across `CustomWirdForm`, `PlanEnrollForm`, and `HeartPulsePlanDialog`.
- **Student Workspace (`StudentWorkspaceBar.tsx`, `mushaf/[grant]/*`, `PermissionChips.tsx`)**: horizontal-only `nav.scrollLeft` centering for active mobile tabs, unified `2.5px` emerald underline bar, and middle dots replaced with parentheses `(…)`.

### 5. Unified Navigation Tabs & Choice Chips

| Role | Treatment | Applies to |
|---|---|---|
| **Navigation tabs** (`role="tablist"`) | Unboxed `border-b border-border`, `min-h-[44px]` (`h-9` Sidebar exception), `2.5px` rounded emerald bottom bar (`bg-primary dark:bg-accent-foreground`), roving `tabIndex` + RTL-aware Arrow/Home/End keys | `SegmentedTabs` (`MyPlansList`, `GenerateCodeCard`), `components/ui/tabs.tsx` (`OfflineRecitationSheet`, `Sidebar`), `StudentWorkspaceBar` |
| **Form & settings choice chips** | Unboxed `flex flex-wrap` row of compact `rounded-full` tonal pills via `choiceChipClassName` (`app/components/ui/choice-chip.ts`) with inline `size-3.5` icons and `motion-reduce:active:scale-100` | `CustomWirdForm`, `StartPointPicker`, `PlanEnrollForm`, `OfflineMemorizationSection`, `MemorizationSessionSummarySheet`, `DailyWirdReminderSection` |

## Constraints & What NOT to Do

- Do not touch mushaf reading surface fonts, 15-slot line rhythm, swipe/pager mechanics, nav transport, or search ranking.
- Preserve `SurahListItem` as a shared component across home and sidebar (compact variant in sidebar, card variant on home).
- Never use `bg-white`/`text-black`/raw hex outside theme blocks; use `bg-foreground/[0.06] dark:bg-foreground/10` for neutral chips/pills (not `bg-muted`, which vanishes against `--card` in dark).
- Never reintroduce `--gold` tokens, middle dots (`·`) or bullets (`•`) in UI copy, green icon squares, raw `<input type="checkbox">` / `<input type="number">`, boxed segmented tab tracks, or colour-shifting hover on cards/opening rows.
- Keep `app/lib/plans/dashboard.ts` type-only in client components (Node `fs` boundary via `verse-index.ts`); wrap any `Map`/`Set` iteration in `Array.from(...)` (`tsc` lacks `downlevelIteration`).
- Preserve ADR 0030 (zero plan-streak DB tables), ADR 0008 (scalar Quran refs only in `furqan_app`), and ADR 0087 (account isolation, offline session vs sign-out distinction, NetworkOnly reconciliation, no eager network on reader routes).
- Preserve all 4 E2E `data-testid`s on Progress tab (`progress-empty-state`, `progress-streaks-grid`, `progress-totals-card`, `progress-heatmap-card`) and `tab-plans` compatibility anchor on `/plans`.
- Do not add defensive surah-grid empty/loading states (static build-time JSON) or re-add recommended-surah strips / `HomeHero`.
- Never run `npm run build` for local screenshots (it deploys Prisma migrations). Review Play Console `Data safety` and store screenshots before release for new `VisitDay` account data and redesigned screens.

## Verified Test Cases & Checks

- `npx eslint` clean across all modified and new files; `npx tsc --noEmit` passes with zero errors.
- Targeted Vitest suites pass across visit calendar/store/sync (`dates.test.ts`, `store.test.ts`, `VisitSync.test.tsx`), home activity (`HomeActivity.test.tsx`), today API guard (`app/api/plans/today/route.test.ts`), visit-days API (`app/api/visit-days/route.test.ts`), marks enrich/sync (`enrich.test.ts`, `sync.test.ts`), plan streaks/dashboard/weekly engine (`streak.test.ts`, `dashboard.test.ts`, `engine-weekly.test.ts`), custom wird/stepper/widget (`custom-wird-form.test.ts`, `QuantityStepper.test.tsx`, `PlansWidget.smart-completion.test.tsx`), shared UI primitives (`ui-primitives.test.tsx`), sidebar (`Sidebar.test.tsx`), and offline memorization (`OfflineMemorizationSection.test.tsx`).
- Playwright visual captures verified on phone (`360px`/`390px`/`412px`) and desktop (`1280px`) across Arabic RTL + English LTR and Light + Gold + Dark themes for Home, My Marks, Plans (Today / Progress / Browse / Custom Wird), Reader `PlansWidget` sheet, Shared Mushaf hub, and Student Workspace.
- Dual independent read-only reviews completed via OpenCode (`deepseek-v4.1-flash-free`) and Codex (`gpt-6.2-sol`) across all 5 review dimensions; all critical, bug, test-gap, accessibility, and design-conformance findings resolved and re-verified.

## Revision History

- **2026-08-13** — Folded Addendum "Universal nav menu; sidebar toggle moves into Nav" (#279) and mobile nav collapse iterations.
- **2026-08-19** — Folded Addendum "Restructure Navigation & Direct Settings Access". **Superseded the `NavOverflowMenu` line above** (`NavOverflowMenu.tsx` deleted; controls live directly in `Nav.tsx`, owned by `restructure-navigation.md`).
- **2026-12-29 → 2026-12-31** — Folded Addendum "Issue #743: Native-like lists and a personal home" and subsequent Plans / Progress / Dialog / Unified Tabs & Choice Chips / Dual-Reviewer remediation passes. **Superseded the historical prohibitions on altering the home hero (`HomeHero.tsx` deleted; `LastReadPageContext` restored in `HomeContinueReadingCard`), adding a geometric ornament to `SurahListItem` (shared `surah-ornament.png` mask approved), placing reading beside the index on desktop (restored full-width 4-per-row surah index below the reading section), using `·`-joined metadata (retired per Taste ledger), showing a Khatma Hero on Progress tab (replaced by 7-day horizontal streak dashes), and boxed segmented tabs (replaced app-wide by underline tabs + tonal choice chips).** Settings sidebar full review explicitly deferred to a follow-up task.
