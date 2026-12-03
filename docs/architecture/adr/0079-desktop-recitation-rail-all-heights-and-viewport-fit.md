# ADR 0079: Desktop recitation rail is width-gated at all heights, with proportional vertical fit

**Date:** 2026-11-26
**Status:** Accepted

## Context

The reader enforces a strict two-mode layout contract: either full-bleed overlay mode (`<1367px`, where the mushaf claims the entire viewport and the nav and bottom recitation bar toggle on/off) or desktop desk mode (`≥1367px`, where top nav stays permanently visible, single-click opens the mark modal, and the recitation player sits in a fixed right-edge vertical rail). Previously, [ADR 0036](./0036-reader-fills-height-band.md) and the Desktop Reading Group decision gated both the desktop spread stretch and the vertical rail on `@media (min-width: 1367px) and (min-height: 800px)`. On desktop viewports shorter than `800px` (such as laptops with browser tab and bookmarks bars), that height gate created an unintended third hybrid state: the spread remained on the desk with no overlay toggle while the recitation bar fell back to a fixed bottom strip that overlapped the mushaf.

## Options Considered

**Option A — Remove `min-height: 800px` from the rail only, keeping fixed 26/28/30px desktop font sizes and vertical scrolling**
Eliminates the bottom-bar overlap, but leaves `128px` of fixed vertical desk padding (`64px` top and bottom) and an uncapped card height, forcing vertical document scrolling on desktop viewports under `~730–850px` tall and breaking the single-frame open-mushaf presentation.

**Option B — Remove `min-height: 800px` from both the desktop rail and stretch chain, make vertical desk padding fluid, cap `--fq-card-word` by available height down to a `20px` readability floor, and lay out the rail's 3 zones with CSS Grid (`1fr auto 1fr`)**
Enforces the strict two-mode law at all desktop heights, keeps the user's chosen `26/28/30px` preset intact whenever height allows, reclaims desk margin (`64px` down to `12px`) before touching text size, scales the page and ink proportionally on shorter windows for zero scroll, stops shrinking at a `20px` readability floor (falling back to graceful vertical scrolling below `~570px`), and prevents absolute-positioned rail zone collisions via CSS Grid (`grid-row: 1 / 2 / 3`).

**Option C — Move `1024–1366px` non-touch laptops onto desktop desk mode too**
Preserves the two-mode feel on narrow laptops, but breaks [ADR 0071](./0071-reader-interaction-capability-gating.md) and calibrated tablet full-bleed geometry (`860px` spread cap and `72px` rail clearance); width remains the sole CSS layout gate ([ADR 0043](./0043-breakpoint-positioning-must-be-css-gated.md)).

## Decision

Choose Option B. This supersedes the `min-height: 800px` height gate in [ADR 0036](./0036-reader-fills-height-band.md) and the "Desktop Reading Group" decision for `≥1367px` viewports:

| Width band | Viewport height | Spread layout | Recitation bar position | Chrome toggle behavior |
|---|---|---|---|---|
| `< 1024px` (mobile) | Any | Full-bleed single page | Fixed bottom bar | Overlay toggles on tap |
| `1024–1366px` (tablet) | Any | Full-bleed double page | Fixed bottom bar | Overlay toggles on tap (coarse) / background click (fine, ADR 0071) |
| `≥ 1367px` (desktop) | Any (`≥ 570px` fit, `< 570px` scroll floor) | Centered on desk; fluid `--fq-desk-pad-y` (`12px–64px`) + height-capped `--fq-dh-word` (`≥ 20px` floor) | Fixed `56px` right-edge vertical rail (CSS Grid `1fr auto 1fr`) | Permanently visible, no bottom bar |

1. **Width-only desktop rail & stretch gate:** At `≥1367px`, `.fq-recitation-bar-rail`, `.fq-reader-outer`, `.fq-reader-spread-container`, and `.fq-recitation-return-strip` always use the right-edge `56px` rail (`z-index: 5 !important`, strictly below `<nav>`'s `z-10` and above `.fq-reader-outer`'s `isolation: isolate` stacking context; `36px` play, `34px` reciter lead, `28px` secondary controls) and desktop stretch chain regardless of viewport height; `padding-bottom` on `.fq-reader-outer` stays `0 !important` (never reserves a bottom bar).
2. **Fluid vertical budget & proportional scaling (`≥1367px`):**
   - Use `--fq-desktop-nav-h: 3.5rem` (matching `Nav.tsx`'s `h-14` unit-for-unit across browser root font sizes) and `--fq-desktop-chrome-top: calc(var(--fq-desktop-nav-h) + var(--fq-nav-extra, 0px))` as the pure-CSS first-paint default shared by `.fq-reader-outer`'s `min-height` and `.fq-recitation-bar-rail`'s `top` offset. `Nav.tsx` refines `--fq-desktop-chrome-top` live on `:root` (`Math.round(nav.getBoundingClientRect().bottom + window.scrollY)`) via `ResizeObserver` + `MutationObserver` on its parent so dynamic height shifts (such as `SwUpdateBanner` above `<nav>`) never cause overlap or scroll.
   - Fluid vertical desk padding: `--fq-desk-pad-y: clamp(12px, calc((100dvh - 840px) * 0.32 + 12px), 64px)` (the `12px` floor preserves clearance for the 6-layer paper stack's `10px` bottom protrusion).
   - Height-derived word cap: `--fq-dh-word: max(20px, calc((100dvh - var(--fq-desktop-chrome-top) - 2 * var(--fq-desk-pad-y) - 72px) / 22.6))`.
   - Resolved `--fq-card-word` on `.fq-spread .fq-safha-card` (same element carrying inline `--fq-desktop-word`): `min(var(--fq-desktop-word), var(--fq-dh-word))` in single-page view and `min(var(--fq-desktop-word), var(--fq-dv-word), var(--fq-dh-word))` in double-page view.
3. **Collision-free rail layout:** `.fq-recitation-bar-rail > div` uses CSS Grid (`grid-template-rows: 1fr auto 1fr`, `justify-items: center`, `padding-block: clamp(12px, 3dvh, 28px)`, `overflow-y: auto`) with explicit `grid-row: 1` (`.fq-rail-lead`), `grid-row: 2` (`.fq-rail-transport`), and `grid-row: 3` (`.fq-rail-utils`), preventing zone overlap on short viewports despite `.fq-rail-utils` preceding `.fq-rail-transport` in the DOM.

## Consequences

- **+** Eliminates the broken third hybrid state on desktop viewports shorter than `800px`; the recitation bar never drops below or overlaps the mushaf on any desktop height.
- **+** Zero vertical scroll on desktop viewports down to `~570px` tall while keeping the default `26px` Small preset untouched down to `~760px` tall and preserving all `26/28/30px` presets on standard/tall displays (`1440×900`, `1920×1080`).
- **+** Pure CSS (`@media`, `clamp()`, `min()`, `max()`, CSS Grid) with zero JS layout hooks or first-paint flash ([ADR 0043](./0043-breakpoint-positioning-must-be-css-gated.md)), automatically preserving Regular, QCF V2 (`0.85×`), and Tajweed line-rhythm parity.
- **-** On short desktop windows (`~570–720px` tall, or Medium/Large presets under `~800px`), the rendered word size caps slightly below the chosen preset until more vertical space is available (e.g. fullscreen focus mode).
- **-** The `22.6` height divisor (covering worst-case 3-surah pages such as 603–604 with `1.5em` extra surah-start clearance) and `72px` desktop card-chrome budget are calibrated constants that must be re-verified if desktop card header/footer padding or line-gap floor ratios change.
