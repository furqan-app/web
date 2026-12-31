# ADR 0081: Canonical UI Type Scale and Shared Surface Primitives

**Date:** 2026-12-02
**Status:** Accepted

## Context

Non-reader routes and panels (Plans, Shared Mushaf, Marks, Heart Map, Search, Home, Settings, and dialogs/sheets) drifted into visual inconsistency alongside the calm Mushaf reading surface. Page `<h1>` titles spanned `text-2xl` through `text-4xl`, card headings used six different scales, and 18+ elements used `font-extrabold` (weight 800), which `IBM_Plex_Sans_Arabic` does not load (only weights `300..700` are configured in `app/layout.tsx`), causing synthetic browser faux-bolding on Arabic and Latin text. Meanwhile, undefined `.fq-card` left the Plans Reminders tab transparent, Heart Map introduced raw `emerald-*`/`yellow-*`/`amber-*` colors and Tailwind v4 no-op classes inside a Tailwind v3.4.1 codebase, and multiple components duplicated signed-out prompts, segmented tabs, and sheet headers.

## Options Considered

**Option A — Per-file Tailwind class cleanup only**
Edit individual TSX files to align font sizes, weights, and backgrounds ad hoc without introducing shared primitives or a documented scale contract.

**Option B — Canonical calm UI Type Scale and shared layout/surface primitives**
Define one compact, calm UI typography scale (max UI weight `600` for headings and KPIs, `500` for controls and labels, `11px` floor) and enforce it through shared primitives (`PageShell`, `PageHeader`, `.fq-card` / `SurfaceCard`, `SignedOutCard`, `EmptyStateCard`, `SegmentedTabs`), whisper-light `--card-cast` elevation, optical icon sizing, and strict Tailwind v3 / semantic-token rules.

## Decision

Adopt **Option B**: establish a single canonical UI Type Scale and shared surface primitives across all non-reader UI, keeping the Mushaf reader's bespoke viewport-derived sizing untouched.

### Canonical UI Type Scale

| Role | Classes / Rule | Size | Notes |
|---|---|---|---|
| **Page Title (`<h1>`)** | `text-lg md:text-xl font-semibold tracking-tight text-foreground` | `18px → 20px` | Single calm page heading flanked by `.fq-rule-mark` |
| **Page Subtitle / Tagline** | `text-xs sm:text-sm text-muted-foreground leading-relaxed` | `12px → 14px` | Optional, centered or aligned with `PageHeader` |
| **Hero / Card / Dialog Title (`<h2>`/`<h3>`)** | `text-sm font-semibold text-foreground` | `14px` | Hero cards (`PlansTodayHero`), `DialogTitle`, `SectionCard`, Progress/Heart/Reminder cards |
| **Side Sheet Title** | `text-[15px] font-semibold leading-none text-foreground` | `15px` | `SettingsSidebar`, `RecitationSettingsSheet`, `Offline*Sheet`, `TafsirSheet` |
| **Body / List Row / Form Label** | `text-[13px] font-medium text-foreground` · compact form `<label>` `text-xs font-medium text-foreground` | `13px` / `12px` | Strictly subordinate to `14px / 600` card titles; never mix sizes inside one list |
| **Tabs / Buttons / Chips** | `text-xs font-medium` (chips/pills `text-[11px] font-medium`) | `12px` / `11px` | Active state comes from contrast/border, never `font-bold` or `font-semibold` |
| **Secondary / Description / Meta** | `text-xs text-muted-foreground` (pages) · `text-[11px] text-muted-foreground` (compact settings rows) | `12px` / `11px` | Matches row density of its container |
| **Section Overline / Pill Badge** | `text-[11px] font-medium` (`.fq-overline` adds `tracking-[0.14em]`) | `11px` | Hard `11px` floor — `text-[8px]`, `text-[9px]`, and `text-[10px]` are forbidden |
| **Key Metric / Stat Numbers** | `text-base sm:text-lg font-semibold tabular-nums` | `16px → 18px` | Streak counts, stepper readouts, completion metrics |

### Typography, Surface, and Control Contract

| Concern | Contract |
|---|---|
| **Font Weight Ceiling** | Non-reader UI ceiling is `600` (`font-semibold`), reserved exclusively for `<h1>`/`<h2>`/`<h3>`/dialog/sheet titles and tabular numeric KPIs. Tabs, buttons, list rows, form `<label>`s, badges, and eyebrows cap at `font-medium` (`500`). `font-extrabold` (weight 800) is forbidden everywhere because `IBM_Plex_Sans_Arabic` loads weights `300..700` only and 800 triggers synthetic faux-bolding. |
| **Font Family** | Rely on inherited `font-sans` (`IBM_Plex_Sans_Arabic` via `--tajawal` in `app/layout.tsx`). Remove redundant `font-tajawal` and `locale === "ar" && "font-tajawal"` overrides. Keep `font-uthmanic`, `font-surahnames`, and `font-mono` strictly for scripture, surah-name glyphs, and share codes. |
| **Card Surfaces (`.fq-card` & `SurfaceCard`)** | Define `.fq-card` in `app/globals.css`: `rounded-2xl border border-border bg-card` with subtle `--card-cast` (`0 1px 2px ...`; hero/primary variant adds `rounded-[20px]`). Reserve `--panel-cast` (`.fq-panel-cast`) for floating overlays (dialogs, sheets, popovers, dropdowns). Never use `shadow-2xl`, `shadow-xl`, or undefined utility names. |
| **Grouped Sections** | Related settings and stacked list rows use `.fq-section-group` + `.fq-section-row` (or `.fq-section-group-open` when containing sticky headings), without double padding around rows. |
| **Shared Page Framing** | Non-reader routes use `PageShell` (consistent container padding and `max-w-*`) and `PageHeader` (single `<h1>` with `.fq-rule-mark` ornaments, optional tagline, optional end action slot). |
| **Shared Patterns** | Consolidate signed-out prompts into `SignedOutCard`, empty states into `EmptyStateCard`, and segmented tab strips into `SegmentedTabs`. |
| **Icons** | Optically balanced per icon and context (never forced mechanically to one uniform pixel size). Forbidden while on Tailwind v3.4.1: v4-only classes that compile to nothing (`size-4.5`, `size-6.5`, `size-8.5`, `size-9.5`, `size-22`, `min-w-7.5`, `h-7.5`, `shadow-xs`, `shadow-2xs`, `backdrop-blur-xs`). |
| **Ornaments & Scrollbars** | Drawn `.fq-rule-mark` only — no hardcoded `◆` / `✦` glyphs in UI chrome outside Mushaf reader internals. Every custom scrollable container (`overflow-y-auto` / `overflow-x-auto`) carries `fq-scroll-nice`. |

## Consequences

- **+** Eliminates faux-bold rendering artifacts in Arabic and English across all UI chrome while aligning page, card, tab, dialog, and sheet hierarchies with the calm Mushaf reader.
- **+** Fixes broken/missing surface styles (such as `.fq-card` on the Plans Reminders tab) and dead Tailwind v4 classes so dark, gold, and light themes render with consistent elevation and borders.
- **+** Makes consistency structural via `PageShell`, `PageHeader`, `SurfaceCard`, `SignedOutCard`, `EmptyStateCard`, and `SegmentedTabs` rather than relying on manual class copying.
- **-** Requires updating a broad set of non-reader components and regenerating/verifying visual baselines across locales and themes.
- **-** Introduces shared wrapper components that future features must adopt instead of authoring inline `<main>`, `<header>`, or card containers.

## Addendum 1 — Data-row tiers (2026-12-30, #743)

**Decision:** the scale gains an information-tier mapping for list/data surfaces, user-approved on the home and My Marks redesign (`docs/design/design-principles.md` → *Information hierarchy*):

| Role | Classes | Size |
|---|---|---|
| Filter chips that are a list page's primary navigation | `text-[13px] font-medium`, `h-9` | 13px — supersedes the 12/11px chip step for this one role; small pills/badges keep 11px |
| In-row type label (e.g. mark category) | `text-[13px] font-medium` | 13px |
| User-written body text (comments) | `text-[13px]` regular, never bold | 13px |
| Row details (verse · page) | `text-xs text-muted-foreground`, adjacent to the label it qualifies | 12px |
| Secondary (relative time, counts) | `text-[11px] text-muted-foreground` | 11px |

**Why:** the generic scale left these roles unassigned, and each new surface guessed differently — comment authors came out bold and as large as the filters. The tiers make the size follow importance. **Consequence:** a list surface that renders a tier-4 field bold or at body size, or puts its details on the far edge, is non-conforming.

