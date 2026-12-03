---
title: App-wide UI consistency: calm typography scale, shared surfaces & visual polish
type: feature
date: 2026-12-02
status: implemented
area: theming
issue: 811
adr: [0081]
---

# App-wide UI consistency: calm typography scale, shared surfaces & visual polish

## Summary

Establish one calm, eye-comfortable visual language across all non-reader pages, tabs, cards, sheets, and dialogs so they harmonize with the Mushaf reader. Fixes the broken `.fq-card` surface on the Plans Reminders tab, introduces whisper-light `--card-cast` elevation, eliminates synthetic `font-extrabold` (weight 800) and unnecessary `font-bold`, introduces shared structural primitives (`PageShell`, `PageHeader`, `.fq-card` / `SurfaceCard`, `SignedOutCard`, `EmptyStateCard`, `SegmentedTabs`), standardizes the UI typography scale (`11px` floor, max UI weight `600`), cleans up Heart Map raw colors (adding theme-calibrated `--heart-review` for golden-yellow SVG parity) and Tailwind v4 no-op classes, adds `fq-scroll-nice` everywhere, and verifies the result with before/after screenshots across themes, locales, and breakpoints.

## Root Cause / Approach

An app-wide audit surfaced nine root causes driving the visual discomfort and inconsistency outside the Mushaf reader:

1. **Undefined `.fq-card` class:** `MyPlansList.tsx` wraps `<DailyWirdReminderSection />` in the Reminders tab (and the "No tasks due today" fallback) with `fq-card`, which is never defined in `app/globals.css`. As a result, the Reminders tab body renders transparent directly onto `--background` instead of a card surface.
2. **Synthetic faux-bolding (`font-extrabold` / weight 800):** `app/layout.tsx` only loads `IBM_Plex_Sans_Arabic` weights `300, 400, 500, 600, 700`. Eighteen headings, plan titles, and numeric readouts apply `font-extrabold`, forcing browsers to synthesize weight 800 and smearing Arabic and Latin strokes.
3. **Oversized & inconsistent page headings (`<h1>`):** `/mushaf`, `/marks`, `/search`, and `/privacy` use `text-3xl md:text-4xl` (30–36px), `/plans` and `/heart` use `text-2xl md:text-3xl` (24–30px), and `HomeHero` uses `text-2xl sm:text-3xl font-bold`, while `<main>` containers also diverge in padding (`py-3` on `/heart` vs `py-8 md:py-10` elsewhere).
4. **Six competing card/section heading scales & sub-11px text:** Card and section headings vary across `text-xs`, `text-sm`, `text-[17px]`, `text-base`, and `text-lg sm:text-xl`; form `<label>`s mix weights and muted/foreground tokens; arbitrary pixel sizes (`8px`, `9px`, `10px`, `10.5px`, `12.5px`, `13px`, `15px`, `17px`, `22px`) appear across 30+ files, violating the `11px` readability floor.
5. **Inconsistent settings rows, sheets & dialogs:** Inside `SettingsSidebar`, `OfflineRecitationSheet` and `OfflineTafsirSheet` triggers use `text-sm`/`text-xs` while sibling rows use `text-[13px]`/`text-[11px]`; `AutoWriteSettingSection` adds extra `pt-1`; `OfflineRecitationSheet` uses default `p-6`/`text-lg` sheet chrome instead of the bordered `sm:max-w-[408px] p-0` pattern; `HeartPulsePlanDialog` uses `rounded-3xl bg-card shadow-2xl` while `PlansBrowseDialog` uses `rounded-[20px]` default dialog chrome.
6. **Card elevation & border drift:** `PlansTodayHero` omits `border border-border`; `HomeContinueReadingCard`, `QuranHeartMapTab`, and `SurahInspector` use `shadow-sm` (invisible on dark theme) instead of `fq-panel-cast`.
7. **Duplicated prompts & tab strips:** Three identical signed-out prompts (`PlansSignedOutPrompt`, `MarksSignedOutPrompt`, `SignedOutPrompt`) and three incompatible tab/segmented-control implementations exist across the app.
8. **Raw colors & Tailwind v4 no-op classes:** Heart Map components (`QuranHeartMapTab`, `SurahInspector`, `MicroMushafGrid`, `HeartPulsePlanDialog`) use raw `emerald-*`, `yellow-*`, `amber-*`, `stone-950`, `text-white`, and hex strokes (`#059669`, `#eab308`). Furthermore, `TafsirSheet`, `MarkModal`, `QuranHeartMapTab`, `SurahInspector`, and `MicroMushafGrid` use Tailwind v4 classes (`size-4.5`, `size-6.5`, `size-8.5`, `size-9.5`, `size-22`, `min-w-7.5`, `h-7.5`, `shadow-xs`, `shadow-2xs`, `backdrop-blur-xs`) that compile to nothing under Tailwind v3.4.1 (e.g. `size-4.5` falls back to Lucide's default `24px`, distorting icon balance).
9. **Missing `fq-scroll-nice` & leftover `◆` glyphs:** 16 scrollable containers omit `fq-scroll-nice`, and `error.tsx` / `PlansTodayHero.tsx` still render hardcoded `◆` characters instead of `.fq-rule-mark`.

### Approach

- Define `.fq-card` (using subtle `--card-cast`, separating resting cards from `--panel-cast` overlays) in `app/globals.css` and extract shared structural primitives (`PageShell`, `PageHeader`, `SurfaceCard`, `SignedOutCard`, `EmptyStateCard`, `SegmentedTabs`) under `app/components/ui/`.
- Apply the canonical calm typography scale defined in [ADR 0081](../architecture/adr/0081-ui-type-scale-and-surface-primitives.md) across every non-reader route, card, tab, form, sheet, and dialog (max UI weight `600`, interactive controls/labels at `500` or `400`).
- Normalize redundant `font-tajawal` / `locale === "ar" && "font-tajawal"` overrides onto inherited `font-sans`.
- Replace Heart Map raw color utilities with semantic tokens (`primary` for mastered, `heart-review` for graphical `needs_review` matching the Heart Map SVG, `warning` for text contrast, `muted` for unmemorized) and replace all Tailwind v4 no-op classes with valid Tailwind v3.4.1 utilities.
- Add `fq-scroll-nice` to all custom scroll containers and align sheet/dialog headers.
- Run a **before/after screenshot comparison pass** across Desktop (`1440×900`) and Mobile (`390×844`), in `ar` (RTL) and `en` (LTR), across Light, Gold, and Dark themes (including `/mushaf`, `/plans` Today/Progress/Reminders tabs, `/marks`, `/heart`, `/search`, `/`, and Settings/Dialogs).

## Decision Tree / Algorithm

The canonical **UI Type Scale** and **Typography, Surface, and Control Contract** live in [ADR 0081](../architecture/adr/0081-ui-type-scale-and-surface-primitives.md#canonical-ui-type-scale) (single source of truth — not duplicated here).

### Surface & Component Classification

- **Distinct actionable object** (a plan card, hero card, hub card, or standalone tab panel such as Reminders): render with `.fq-card` / `SurfaceCard` (`bg-card border border-border rounded-2xl` with `--card-cast`, or `hero` variant `rounded-[20px]`).
- **Related settings or stacked homogeneous list rows** (Settings sidebar, marks grouped by surah, empty-state boxes): render inside `.fq-section-group` + `.fq-section-row` (or `.fq-section-group-open` when containing sticky headings), with zero extra wrapper padding.
- **Page framing**: wrap every non-reader route in `PageShell` and `PageHeader` (centered `<h1>` even when an `action` slot is present). Keep `AddPlanButton` inside `<header>` on `/plans` so header CTA structure stays intact.
- **Icon sizing**: size icons for **optical balance** per icon shape and surrounding typography (`size-4` / `size-[18px]` / `size-5` / `size-6` as appropriate); never force all icons to a single rigid pixel size, and verify visually via screenshots.
- **Heart Map semantic mapping**:
  - Mastered state → `primary` (`bg-primary`, `text-primary`, `border-primary/25`, `stroke="hsl(var(--primary))"`)
  - Needs-review graphical state → `heart-review` (`bg-heart-review`, `stroke="hsl(var(--heart-review))"`, `text-heart-review-foreground`, harmonized with the golden-yellow Heart Map SVG in Light, Gold, and Dark)
  - Needs-review small text on cards → `warning` (`text-warning`, WCAG AA compliant)
  - Unmemorized state → `muted` (`bg-muted`, `text-muted-foreground`, `border-border`)

### Screenshot Matrix (Before & After Comparison)

Capture and compare screenshots before and after the change across:
- **Routes & states:** `/mushaf`, `/plans` (`today`, `progress`, `reminders` tabs), `/marks`, `/heart`, `/search`, `/`, Settings sidebar, and Plans browse/enroll/Heart Pulse dialogs.
- **Viewports & modes:** Desktop (`1440×900`) and Mobile (`390×844`); `ar` (RTL) and `en` (LTR); Light, Gold, and Dark themes.

## Verified Test Cases

| Case | Expected Outcome |
|---|---|
| `/ar/plans` & `/en/plans` — Reminders tab (`#tabpanel-reminders`) | Renders inside a bordered card (`bg-card border border-border rounded-2xl` with `--card-cast`), matching the Today and Progress tab card surfaces in Light, Gold, and Dark themes. |
| `/ar/plans` & `/en/plans` — My Awrad tab with no due tasks | Empty/no-tasks card renders with `.fq-card` (`bg-card`, border, `--card-cast`), not transparent. |
| All non-reader `<h1>` headers (`/mushaf`, `/plans`, `/marks`, `/heart`, `/search`, `/privacy`, `/`) | Identical `PageHeader` scale (`text-lg md:text-xl font-semibold`), consistent `.fq-rule-mark` ornaments, and zero `font-extrabold` / `font-bold`. |
| Signed-out view on `/plans`, `/marks`, `/mushaf`, `/heart` | Uses shared `SignedOutCard` with identical card radius, padding, icon well, text size (`text-sm`), and button styling. |
| `SettingsSidebar` & nested sheets (`RecitationSettingsSheet`, `OfflineRecitationSheet`, `OfflineTafsirSheet`) | Every trigger row uses `text-[13px]` title + `text-[11px]` description with no extra vertical gaps; side sheets share `sm:max-w-[408px] p-0`, bordered header, `text-[15px]` title, and `fq-scroll-nice`. |
| Heart Map (`QuranHeartMapTab`, `SurahInspector`, `MicroMushafGrid`, `HeartPulsePlanDialog`) | Zero raw `emerald-*`/`yellow-*`/`amber-*`/`stone-950`/hex colors; zero Tailwind v4 no-op classes; readable contrast in Light, Gold, and Dark themes. |
| Existing E2E & unit contracts | `plans-layout.spec.ts`, `wird-reminder-settings.spec.ts`, `shared-mushaf.spec.ts`, `word-marking.spec.ts`, and `npm test` continue to pass (preserving `<header>` CTA, `#tabpanel-*`, `tab-plans` sr-only testid, and `bg-yellow-200` word-mark highlight). |
| New unit tests for shared primitives | Vitest tests verify `PageShell`, `PageHeader`, `SurfaceCard`, `SignedOutCard`, `EmptyStateCard`, and `SegmentedTabs` render expected roles, slots, and classes without `font-extrabold`. |

## Files to Change

### CSS & Shared Primitives
- `app/globals.css` — define `.fq-card` (and hero/padded modifiers) in `@layer components`; review `.fq-overline` / `.fq-section-heading` spacing if needed.
- `app/components/ui/PageShell.tsx` — new shared `<main>` wrapper (`container mx-auto px-4 py-6 md:py-8` + configurable `maxWidth`, default `max-w-2xl`).
- `app/components/ui/PageHeader.tsx` — new shared `<h1>` header with `.fq-rule-mark`, optional tagline, optional `endSlot` (for `/plans` header CTA), and centered/split alignment support.
- `app/components/ui/SurfaceCard.tsx` — new shared card wrapper applying `.fq-card` with `default` (`rounded-2xl p-4 sm:p-5`) and `hero` (`rounded-[20px] p-5 sm:p-6`) variants.
- `app/components/ui/SignedOutCard.tsx` — new shared signed-out prompt card replacing 3 duplicated components.
- `app/components/ui/EmptyStateCard.tsx` — new shared empty/error state container (`section-group` and `card` variants).
- `app/components/ui/SegmentedTabs.tsx` — new shared segmented tablist/tab primitive preserving ARIA `tablist`/`tab` semantics, optional badge/count slot, and `data-testid` forwarding.

### Pages & Heroes
- `app/[locale]/mushaf/page.tsx` — adopt `PageShell` + `PageHeader`.
- `app/[locale]/plans/page.tsx` — adopt `PageShell` + `PageHeader` with `AddPlanButton` in `endSlot`.
- `app/[locale]/marks/page.tsx` — adopt `PageShell` + `PageHeader`.
- `app/[locale]/heart/page.tsx` — adopt `PageShell` (`max-w-6xl`) + `PageHeader`.
- `app/[locale]/privacy/page.tsx` — adopt `PageShell` + `PageHeader`, normalize `<h2>` (`text-base font-semibold`) and body spacing.
- `app/components/search/SearchResultsPage.tsx` — adopt `PageShell` + `PageHeader` + `EmptyStateCard`, fix redundant `font-tajawal`.
- `app/components/home/HomeHero.tsx` — align `<h1>` and tagline to `PageHeader` scale, fix `font-bold` / tracking.
- `app/components/home/HomeContinueReadingCard.tsx` — use `.fq-card` (with `--card-cast`), align label sizes and button styling (`font-medium`).
- `app/[locale]/error.tsx` — replace `◆` glyphs with `.fq-rule-mark`, remove `font-extrabold`, normalize title/body scale.
- `app/not-found.tsx` — remove `font-extrabold`, align title/body scale.

### Plans & Reminders
- `app/components/plans/MyPlansList.tsx` — use `SegmentedTabs`, `SurfaceCard` (fixing Reminders tab and no-tasks state), `EmptyStateCard`, normalize `PlanCard` rows (`text-[13px] font-medium`), remove `font-extrabold`/`font-bold` and `<11px` badges.
- `app/components/plans/PlansTodayHero.tsx` — use `SurfaceCard` (`hero`), normalize title (`text-sm font-semibold`), streak number (`text-base sm:text-lg font-semibold tabular-nums`), remove `◆` glyph and `<11px` labels.
- `app/components/plans/PlansProgressTab.tsx` — use `SurfaceCard`, `EmptyStateCard`, normalize heading (`text-sm font-semibold`), card titles (`text-sm font-semibold`), streak numbers (`text-base sm:text-lg font-semibold tabular-nums`), remove `<11px` text and raw `bg-white`.
- `app/components/plans/PlanAssignmentRow.tsx` — normalize title (`text-[13px] font-medium`), badges (`text-[11px]`), and meta (`text-xs`).
- `app/components/plans/AddPlanButton.tsx` — align card & header button typography (`text-[13px] font-medium`, `text-xs font-medium`), remove `text-lg`.
- `app/components/plans/PlansBrowseDialog.tsx` — unify dialog chrome (`rounded-[20px]`), `DialogTitle` (`text-sm font-semibold`), preset labels (`text-xs`/`text-[13px] font-medium`).
- `app/components/plans/PlanEnrollForm.tsx` — unify mode pill switcher and labels (`text-xs font-medium text-foreground`).
- `app/components/plans/CustomWirdForm.tsx` — unify `<label>` styling (`text-xs font-medium`), segmented switches, and `11px` floor.
- `app/components/plans/QuantityStepper.tsx` — align numeric readout (`text-base font-semibold tabular-nums`).
- `app/components/plans/PlansWidget.tsx` — remove `<11px` text (`text-[9px]`), keep SVG dial legible.
- `app/components/plans/AutoWriteSettingSection.tsx` — remove extra `pt-1` wrapper spacing so row sits flush inside `SettingsSection`.
- `app/components/notifications/DailyWirdReminderSection.tsx` — align card title (`text-sm font-semibold`), slot labels (`text-[13px] font-medium`), uniform `bg-card`, weekday pills, and `11px`/`12px` text; add `fq-scroll-nice` where needed.

### Shared Mushaf & Marks
- `app/components/mushaf/SectionCard.tsx` — compose `SurfaceCard` and standardize `<h2>` (`text-sm font-semibold`) + description (`text-xs`).
- `app/components/mushaf/AccessibleMushafList.tsx` — align empty state and list item typography.
- `app/components/mushaf/GrantedViewersList.tsx` — align empty state and list item typography.
- `app/components/mushaf/GenerateCodeCard.tsx` — align code readout and button typography.
- `app/components/mushaf/RedeemCodeCard.tsx` — align input and button height/radius/typography.
- `app/components/marks/MyMarksList.tsx` — adopt `EmptyStateCard`, add `fq-scroll-nice` to mobile filter dropdown, align chip/meta sizes.
- `app/components/plans/PlansSignedOutPrompt.tsx` — delegate to `SignedOutCard`.
- `app/components/marks/MarksSignedOutPrompt.tsx` — delegate to `SignedOutCard`.
- `app/components/mushaf/SignedOutPrompt.tsx` — delegate to `SignedOutCard`.

### Heart Map, Semantic Tokens & Tailwind v4 No-Op Fixes
- `app/components/plans/QuranHeartMapTab.tsx` — use `SurfaceCard` (for cards) and `fq-panel-cast` (for mobile sheet), replace raw `emerald-*`/`yellow-*`/hex colors with `primary`/`heart-review` semantic tokens, fix Tailwind v4 `size-22` (`size-[88px]`), remove `font-extrabold`/`font-bold`, `font-tajawal`, and `text-[8px]`/`text-[9px]`/`text-[10px]`.
- `app/components/plans/SurahInspector.tsx` — use `SurfaceCard`, standardize `<h2>` (`text-sm font-semibold`), replace raw `emerald-*`/`yellow-*`/`amber-*` with `primary`/`heart-review`/`warning` tokens, fix Tailwind v4 classes (`min-w-7.5`, `h-7.5`, `size-6.5`, `size-9.5`, `shadow-xs`, `shadow-2xs`), remove `font-tajawal` and `<11px` text.
- `app/components/plans/MicroMushafGrid.tsx` — replace raw `emerald-*`/`yellow-*`/`stone-950`/`text-white` with `primary`/`heart-review` semantic tokens, fix Tailwind v4 `size-8.5`, `shadow-xs`, `shadow-2xs`, remove `font-tajawal`.
- `app/components/plans/HeartPulsePlanDialog.tsx` — align dialog container (`rounded-[20px] fq-panel-cast` on `bg-background`), `DialogTitle` (`text-sm font-semibold`), labels (`text-xs font-medium`), semantic tokens (`primary`/`warning`), and remove `font-extrabold`/`font-bold` / `<11px` text.
- `app/components/tafsir/TafsirSheet.tsx` — replace Tailwind v4 `backdrop-blur-xs` and `size-4.5` (`size-[18px]`), keep `fq-scroll-nice` and `text-[15px]` sheet title consistency.
- `app/components/MarkModal.tsx` — replace Tailwind v4 `shadow-xs` (`shadow-sm`), align primary button weight (`font-medium`).

### Settings, Sheets, Dialogs & Scrollbars
- `app/components/SettingsSidebar.tsx` — add `fq-scroll-nice` to scrollable body, ensure uniform `text-[13px]`/`text-[11px]` row typography.
- `app/components/RecitationSettingsSheet.tsx` — add `fq-scroll-nice` to scrollable body, normalize `text-[12.5px]` to `text-xs` (`12px`) or `text-[13px]`.
- `app/components/offline/OfflineRecitationSheet.tsx` — align trigger row (`text-[13px]`/`text-[11px]`), sheet header (`sm:max-w-[408px] p-0`, bordered header, `text-[15px]` title, `.fq-overline` section headers), and add `fq-scroll-nice` to scroll containers.
- `app/components/offline/OfflineTafsirSheet.tsx` — align trigger row (`text-[13px]`/`text-[11px]`) and add `fq-scroll-nice` to scrollable body.
- `app/components/offline/OfflineDownloadPanel.tsx` — align heading (`text-sm font-semibold`) and body (`text-xs`/`text-sm`).
- `app/components/nav/Sidebar.tsx` — add `fq-scroll-nice` to the three `TabsContent` scroll containers (replacing manual `[&::-webkit-scrollbar]` rules), remove redundant `font-tajawal`.
- `app/components/nav/AyahPicker.tsx` — add `fq-scroll-nice` to verse list scroll container.
- `app/components/recitation/ReciterCombobox.tsx` — add `fq-scroll-nice` to list container.
- `app/components/tafsir/TafsirEditionSelect.tsx` — add `fq-scroll-nice` and `fq-panel-cast` to popover list.
- `components/ui/dialog.tsx` — standardize `DialogTitle` default (`text-sm font-semibold`) and ensure dialog radius/surface tokens match.
- `components/ui/sheet.tsx` — add `fq-scroll-nice`, standardize `SheetTitle` default (`text-[15px] font-semibold`).
- `components/ui/command.tsx` — add `fq-scroll-nice` to `CommandList`.
- `components/ui/dropdown-menu.tsx` — add `fq-scroll-nice` to `DropdownMenuContent` / scrollable menus.

### Docs & Tests
- `DESIGN.md`, `docs/standards/styling.md`, `docs/design/design-principles.md` — document the UI Type Scale, weight-600 ceiling, `11px` floor, `--card-cast`, `.fq-card` and shared primitives, and Tailwind v3 compatibility rule.
- `app/components/ui/__tests__/ui-primitives.test.tsx` (new) — unit tests for `PageShell`, `PageHeader`, `SurfaceCard`, `SignedOutCard`, `EmptyStateCard`, and `SegmentedTabs`.
- `e2e/tests/plans-layout.spec.ts` — add assertion verifying `#tabpanel-reminders` renders a visible card background (`bg-card` computed background differs from page `--background`) and border.

## Constraints

- **Mushaf Reader untouched:** Do not alter Mushaf page reading font sizing, line-height/gap math, `QuranSafha` / `QuranLine` / `QuranWord` layout, or per-page font loading (`ADR 0054`).
- **Optical icon balance:** Never mechanically clamp all icons to one pixel size; fix broken Tailwind v4 classes (`size-4.5`, etc.) and judge icon harmony visually on screenshots.
- **No `font-extrabold` anywhere in UI chrome:** `IBM_Plex_Sans_Arabic` loads weights `300..700` only.
- **Minimum UI font size `11px`:** No `text-[8px]`, `text-[9px]`, or `text-[10px]`.
- **Semantic color tokens only:** Zero raw Tailwind palette colors (`emerald-*`, `yellow-*`, `amber-*`, `bg-white`, `text-black`) or hex colors in components; test contrast across Light, Gold, and Dark themes.
- **Worktree isolation:** Implement inside an isolated worktree at `../furqan-app-wide-ui-consistency` from updated `origin/main`.
- **Mandatory screenshot comparison:** Capture before/after screenshots across Desktop + Mobile, AR + EN, Light/Gold/Dark and present/review them before wrapping up.

## What NOT to Do

- Do not touch `MARK_CATEGORIES` highlight colors (`bg-yellow-200`, etc.) in `app/constants/marks.ts` or word/verse highlighting inside `QuranWord` — `e2e/tests/word-marking.spec.ts` asserts `bg-yellow-200` and reader mark colors are governed separately.
- Do not remove `data-testid="tab-plans"` (`sr-only`), `#tabpanel-today`, `#tabpanel-progress`, `#tabpanel-reminders`, or move `AddPlanButton` out of `<header>` on `/plans` — `e2e/tests/plans-layout.spec.ts` and `wird-reminder-settings.spec.ts` assert them.
- Do not introduce Tailwind v4-only utilities (`shadow-xs`, `shadow-2xs`, `backdrop-blur-xs`, `size-4.5`, etc.).
- Do not change service worker caching rules or offline session gating logic.

## Decisions Made

- **Step 3b Sweep Findings:**
  - `e2e/tests/plans-layout.spec.ts` asserts `page.locator("header").getByRole("button", { name: ... })` for the promoted CTA, `role="tablist"` / `role="tab"`, and `#tabpanel-today` / `#tabpanel-progress` / `#tabpanel-reminders`; `e2e/tests/wird-reminder-settings.spec.ts` uses `[data-testid="tab-reminders"]`. `PageHeader` must render a `<header>` wrapping `endSlot`, and `SegmentedTabs` must preserve all `id` and `data-testid` attributes.
  - `e2e/tests/word-marking.spec.ts` asserts `/bg-yellow-200/` on marked words — excluded from this UI chrome cleanup.
  - No service worker (`app/sw.ts`) or `useSession()` offline-gating paths are altered by this UI/CSS pass.
  - Checked `app/layout.tsx` and `globals.css`: `font-sans` already maps to `var(--tajawal)` (`IBM_Plex_Sans_Arabic` weights `300..700`), confirming `font-extrabold` triggers faux-bolding and redundant `font-tajawal` classes can be removed safely.
- **Page title (`<h1>`) visual decision:** After visual review of the before/after screenshots and user feedback, stepped down `<h1>` from `text-xl md:text-2xl` (`20px → 24px`) to `text-lg md:text-xl font-semibold` (`18px → 20px`), capped non-reader UI weight at `600` (with interactive controls/labels at `500`), separated resting `--card-cast` from `--panel-cast`, and introduced `--heart-review` so Heart Map graphics stay consistent with the SVG without muddying `--warning` text contrast.
