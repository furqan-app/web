---
title: "Recitation Bar: Vertical Rail (Desktop)"
type: feature
date: 2026-11-26
status: implemented
area: recitation
issue: 807
adr: [0079]
---

# Recitation Bar: Vertical Rail (Desktop)

## Summary

At `≥1367px` wide across **all** viewport heights (no height gate), the reader places the recitation player bar as a fixed `56px` (`--fq-desktop-rail-w`) vertical rail on the physical screen-right edge from `--fq-desktop-chrome-top` (`nav` bottom edge + any return strip/banner) down to `bottom: 0`. Below `1367px`, the reader keeps the fixed full-width bottom bar (overlay-synced with nav toggle): a compact single horizontal row on tablet (`768–1366px`, `~49px` tall) and a tight two-row bar on phones (`<768px`, `~82px` tall) without a stray idle `·` separator.

This enforces a strict two-mode law ([ADR 0079](../architecture/adr/0079-desktop-recitation-rail-all-heights-and-viewport-fit.md)): either full-bleed overlay mode (`<1367px`) or desktop desk mode (`≥1367px` with permanent top nav + right-edge rail — never a hybrid bottom bar on short desktop windows). On short desktop viewports, vertical desk padding shrinks fluidly first (`64px` down to `12px`), then `--fq-card-word` scales proportionally down to a `20px` readability floor for zero vertical scroll down to `~570px`. On portrait tablets (`768–1023px`), the single-page mushaf fills full screen width (`0..100vw`) with a clean outer-edge stack cue and zero neighbor-panel bleed.

## Approach

The bar remains `fixed` and mounted in `app/[locale]/layout.tsx`. At `≥1367px`, `app/globals.css` transforms `.fq-recitation-bar-rail` into a `56px` right-edge column laid out via CSS Grid (`grid-template-rows: 1fr auto 1fr`) with explicit `grid-row: 1 / 2 / 3` placement for `.fq-rail-lead`, `.fq-rail-transport`, and `.fq-rail-utils`, and `padding-right: var(--fq-desktop-rail-w)` reserved on `.fq-reader-outer > .fq-reader-spread-container` and `.fq-recitation-return-strip`.

`Nav.tsx` (`navRef`) refines `--fq-desktop-chrome-top` live on `:root` (`Math.round(nav.getBoundingClientRect().bottom + window.scrollY)`) when `isDesktopUp`, catching dynamic shifts (`SwUpdateBanner` or larger browser root font sizes) alongside the pure-CSS first-paint default `--fq-desktop-nav-h: 3.5rem` (ADR 0043). Below `1367px`, `RecitationPlayerBar.tsx` collapses Row 1 onto `md:contents` at `768px+` with symmetric `md:flex-1` flanks around the centered transport cluster.

At `768–1023px`, `QuranSafha.tsx` gates `.fq-stack-layer` divs to `lg:` (`hidden lg:block`), while `app/globals.css` clips `.fq-reader-panel`, resets `.fq-reader-spread-container` `padding-inline`/`gap` to `0 !important` (so `.fq-safha-card` sits flush `0..100vw`), and replaces the `28px` phone font cap with `min(calc((100vw - 44px) / 14.7), calc((100cqh - 76px) / 20.5))`.

## Decision Tree

| Breakpoint | Bar form | Position | Content & Sizing |
|---|---|---|---|
| `< 768px` (phone) | Compact 2-row full-width bottom bar (`~82px`) | `fixed inset-x-0 bottom-0`, outer wrapper carries additive `env(safe-area-inset-*)` | Play/pause + reciter **dropdown** + verse key (no idle `·` dot) + settings + stop |
| `768–1023px` (portrait tablet) | Compact single-row bottom bar (`~49px`, overlay-synced) | `fixed inset-x-0 bottom-0`, transforms with nav overlay | Single row via `md:contents`; mushaf card flush `0..100vw` + in-card `::after` stack edge (`hidden lg:block` on stack divs) |
| `1024–1366px` (landscape tablet) | Compact single-row bottom bar (`~49px`, overlay-synced) | `fixed inset-x-0 bottom-0`, transforms with nav overlay | Single horizontal row; landscape full-bleed double-page spread unchanged |
| `≥ 1367px` (all heights, desktop) | Fixed right-edge vertical rail, **`56px` wide** (`--fq-desktop-rail-w`), `z-index: 5 !important` | `fixed right: 0; top: var(--fq-desktop-chrome-top); bottom: 0`, `padding: 0 !important` | CSS Grid `1fr auto 1fr` (`34px` icon-only reciter trigger `side="left"` / `36px` play / `28px` secondary buttons), fluid `--fq-desk-pad-y` + `--fq-dh-word` (`≥ 20px` floor) |

**Reciter dropdown**: Both bar and rail share `ReciterCombobox` (`app/components/recitation/ReciterCombobox.tsx`), calling `updateSettings({ reciterId })` directly (reusing `RecitationContext`'s mid-session reload). Bar trigger opens `side="top"`; rail icon trigger opens physical `side="left"`, both with fixed `w-64 p-0` and `portalContainer={null}`.

## Verified Test Cases

Covered by `e2e/tests/desktop-recitation-rail-heights.spec.ts`:

| Viewport / Scenario | Desk pad-y / Band | Resolved `--fq-card-word` / Bar | Vertical scroll |
|---|---|---|---|
| `1920×1080` / `1440×900` (tall/standard desktop) | `64px` / `31.2px` | `26–30px` presets unchanged; `56px` right rail | None |
| `1440×760` (laptop + bookmarks bar) | `12px` | `26px` Small preset intact; `56px` right rail | None |
| `1536×700` (`/ar/pages/50`, `/ar/pages/1`, `/en/pages/50`) | `12px` | `24.25px` proportional fit; `56px` physical right rail | None |
| `1367×620` (`/ar/pages/50`) | `12px` | `20.71px` proportional fit; `56px` right rail | None |
| `1367×500` (`/ar/pages/50`) | `12px` | `20px` readability floor engaged; `56px` scrollable grid rail | Graceful scroll |
| `1536×700` + `20px` root font-size / dynamic banner above `<nav>` | Live `--fq-desktop-chrome-top` (`70px` / `104px` → `56px`) | `bar.y === nav.bottom`, `barZ < navZ` | None |
| `1280×700` (landscape tablet `1024–1366px`) | Compact bottom bar | `1280px` wide, `<= 60px` single horizontal row | None |
| `390×844` (mobile `<768px`) | Compact bottom bar | `<= 84px` 2-row bar, zero stray idle `·` separator | None |
| `768×1024` (`/ar/pages/49`, `/ar/pages/50`, `/en/pages/50`) & `820×1180` | Portrait tablet (`768–1023px`) | Card flush `x = 0..vw`, `0` visible `.fq-stack-layer` bleed, `12px` outer `::after` stack edge unclipped, `>40px` word size | None |

## Files Changed

- `app/globals.css` — width-only `@media (min-width: 1367px)` desktop rail & stretch gate (retired `@media (min-width: 1024px) and (min-height: 800px)`); added `--fq-desktop-nav-h` (`3.5rem`), `--fq-desktop-rail-w` (`56px`), `--fq-desktop-chrome-top`, `--fq-desk-pad-y`, `--fq-dh-word`, single+double `--fq-card-word`, rail `z-index: 5 !important` below `<nav>`, `36px`/`34px`/`28px` scaled rail controls (using `.fq-recitation-speed-btn`), CSS Grid `1fr auto 1fr` rail zones, and `@media (min-width: 768px) and (max-width: 1023px)` flush spread reset + height-bounded full-width sizing + `.fq-reader-panel { overflow: hidden }`.
- `app/components/nav/Nav.tsx` — measures `<nav>`'s bottom edge (`ResizeObserver` + parent `MutationObserver` + `resize`) into `--fq-desktop-chrome-top` when `isDesktopUp`.
- `app/components/RecitationPlayerBar.tsx` — compacted tablet horizontal bar (`md:contents` + `md:flex-1` flanks, `~49px`) and mobile 2-row bar (`~82px`), omitted stray idle `·` dot, added `fq-recitation-speed-btn` marker class, updated zone comments.
- `app/components/QuranSafha.tsx` — extracted `STACK_LAYERS` tuple list and moved `.fq-stack-layer` breakpoint visibility from `hidden md:block` to `hidden lg:block`.
- `app/components/recitation/ReciterCombobox.tsx` — shared reciter dropdown extracted from `RecitationSettingsSheet.tsx` (used by settings sheet, bar, and rail).
- `app/components/reader/QuranSpread.tsx` — retired `useSpreadMetrics` and `--fq-spread-width` / `--fq-spread-center`.
- `docs/architecture/adr/0079-desktop-recitation-rail-all-heights-and-viewport-fit.md` & `docs/architecture/decisions/reader.md` — recorded ADR 0079 and updated desktop/portrait-tablet decisions.
- `e2e/tests/desktop-recitation-rail-heights.spec.ts` — regression coverage for #807 and ADR 0079 across desktop heights, LTR/RTL, dynamic banner/root-font sizing, compact bars, and portrait tablet flush alignment.

## Constraints

- Strict two-mode law: `<1367px` is always full-bleed with a toggleable overlay nav + bottom bar; `≥1367px` at all heights is always desk mode with permanent top nav + fixed right rail — never a hybrid bottom bar on desktop.
- Safe-area insets must stay **additive** on the outer fixed wrapper (`RecitationPlayerBar`) so the background fills behind home indicators; `.fq-recitation-bar-rail` keeps `padding: 0 !important`.
- Preserve `12px` minimum `--fq-desk-pad-y` clearance so the `10px` (`translate-y-2.5`) bottom paper stack never clips on desktop.
- Shrink desktop word size proportionally via `--fq-dh-word` only after desk padding reaches `12px`, never below the `20px` readability floor.
- Maintain contrast, surface ladder, `--reader-chrome-bar-shadow: none` in dark theme, touch hit areas (`fq-chrome-btn` / `fq-recitation-play`), and `prefers-reduced-motion` across all three themes.
- The recitation bar renders on both `/[locale]/pages/[id]` and `/mushaf/[grant]/pages/[id]`; the same CSS `@media` rules cover both routes.
- Rail stays physically right-anchored (`right: 0`, `padding-right: var(--fq-desktop-rail-w)`) in both AR and EN.
- Portrait tablet (`768–1023px`) overrides stay strictly scoped to `@media (min-width: 768px) and (max-width: 1023px)` and `hidden lg:block` so tablet landscape (`1024–1366px`) spread alignment remains untouched.
- Settings sheet `ReciterCombobox` usage remains identical (`w-[--radix-popover-trigger-width]` + `portalContainer` nesting fix).
- Reciter-switch mid-playback logic (`RecitationContext`) and `isOverlayMode` / `translate-y-full` transition timing remain untouched.
- Layout mode gating remains pure CSS `@media` with zero JS resize-based layout switches (ADR 0043); `Nav.tsx` only refines `--fq-desktop-chrome-top` from measured `<nav>` height above the first-paint CSS default `--fq-desktop-nav-h: 3.5rem`.

## What NOT to Do

- Do not reintroduce any `min-height` gate on `.fq-recitation-bar-rail` or the desktop stretch chain.
- Do not re-add `--fq-spread-width` / `--fq-spread-center` publishing in `QuranSpread`.
- Do not apply the desktop vertical rail to tablet (`1024–1366px`).
- Do not shrink desktop word size below `20px`.
- Do not rely on implicit DOM order inside `.fq-recitation-bar-rail > div` CSS Grid — `.fq-rail-utils` precedes `.fq-rail-transport` in the DOM, so explicit `grid-row: 1 / 2 / 3` is mandatory.
- Do not add a text label next to the `56px` rail reciter icon or reuse `w-[--radix-popover-trigger-width]` for the bar/rail popovers (`w-64` is required).
- Do not use a hardcoded pixel bottom padding (e.g. `pb-8`) instead of `env(safe-area-inset-bottom)`.

## Decisions Made

- **Two-mode width-only gate (ADR 0079):** Desktop rail and stretch gate on `@media (min-width: 1367px)` at every height, with fluid `--fq-desk-pad-y`, `--fq-dh-word` (`20px` floor), `--fq-desktop-nav-h` (`3.5rem`) + `Nav.tsx` `--fq-desktop-chrome-top` sync, and CSS Grid `1fr auto 1fr` rail zones.
- **Slim `56px` desktop rail (`--fq-desktop-rail-w`):** Matches `56px` navbar height with icon-only lead button (`34px`), `36px` play button (`-4px` ring), and `28px` secondary controls, centered horizontally inside `minmax(0, 1fr)` grid tracks.
- **Compact horizontal bars (`<1367px`):** Single horizontal row on tablet (`768–1366px`), tighter 2 rows on mobile (`<768px`), idle separator dot `·` omitted when no verse is active.
- **Portrait tablet (`768–1023px`) full-width & clean edge stack:** Single-page mushaf fills `0..100vw` without the `28px` phone cap, `.fq-reader-spread-container` zeroes asymmetric `md:ps-14 md:pe-10` padding/gap, `.fq-reader-panel` clips `overflow: hidden`, and physical `.fq-stack-layer` divs gate on `hidden lg:block` so only the in-card `::after` outer stack edge renders cleanly.
- **`ReciterCombobox` shared:** Extracted to `app/components/recitation/ReciterCombobox.tsx` and shared by settings sheet, bottom bar (`side="top"`), and rail (`side="left"`).
- **`useSpreadMetrics` retired:** Removed from `QuranSpread.tsx`.

## Revision History

- 2026-08-04 — folded Addendum "Reciter Dropdown in Bar + Rail" (Trello #183). **Supersedes two first-cut decisions:** rail width `56px` → `96px`, and "reciter name omitted from the rail" → the rail shows a truncated reciter-name dropdown trigger. `ReciterCombobox` is extracted from `RecitationSettingsSheet` into `app/components/recitation/ReciterCombobox.tsx` and shared by the settings sheet, the full bar (`side="top"`), and the rail (`side="left"`).
- 2026-09-02 — folded Addendum "Mobile Recitation Bar Safe-Area Insets" (Issue #500): additive `env(safe-area-inset-*)` padding on the outer fixed bar wrapper; `padding: 0 !important` on `.fq-recitation-bar-rail`.
- 2026-11-26 — folded Addendum "Desktop Rail at All Heights & Vertical Fit" (Issue #807, ADR 0079). **Supersedes the `≥800px` viewport height gate, the `96px`/`72px` floating/wide rail geometry, the "reciter name text in rail" decision (now icon-only `34px` lead button in a slim `56px` full-height column synced to `<nav>`'s measured bottom edge and reserving `padding-right: 56px`), and the "portrait tablet / spread-container untouched" constraints (portrait tablet `768–1023px` fills `0..100vw` cleanly with `hidden lg:block` stack divs, `.fq-reader-panel` `overflow: hidden`, and `0` spread padding/gap; `<1367px` horizontal bars compacted cleanly).**
