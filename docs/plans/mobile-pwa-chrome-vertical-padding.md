---
title: Mobile PWA Chrome Vertical Padding & Safe-Area Inset
type: bug
date: 2026-12-04
status: implemented
area: pwa
---

# Mobile PWA Chrome Vertical Padding & Safe-Area Inset

## Problem
On the mobile PWA (`display: "fullscreen"` in `app/manifest.ts`), the top navigation bar (`Nav.tsx`) had excessive vertical height (`h-14` / 56px around `h-8` controls, plus `env(safe-area-inset-top)`), while the bottom recitation bar (`RecitationPlayerBar.tsx`) sat flush against the bottom screen edge because Android Chrome reports `env(safe-area-inset-bottom) = 0px` in `display: "fullscreen"` and `RecitationPlayerBar` only had `py-1.5` (idle) / `py-1` (active), making its buttons hard to tap.

## Solution
1. **Top Navbar (`app/components/nav/Nav.tsx`)**:
   - Keep `paddingTop: "env(safe-area-inset-top, 0px)"` on `<nav>` so mobile status-bar / camera-cutout insets are respected.
   - Reduce the inner flex container height on mobile from `h-14` to `h-11 md:h-14` (44px on mobile, 56px on `md+`) so vertical padding around the `h-8` controls is compact without affecting desktop/tablet.
2. **Bottom Recitation Bar (`app/components/RecitationPlayerBar.tsx` & `app/globals.css`)**:
   - Keep `paddingBottom: "env(safe-area-inset-bottom, 0px)"` (and left/right insets) on `.fq-recitation-bar`.
   - Increase vertical padding on the inner container on mobile: `py-2.5 md:py-1.5` when `isIdle` and `py-2 md:py-1` when active.
   - Add a `@media (display-mode: fullscreen) and (max-width: 1023px)` rule in `app/globals.css` setting `.fq-recitation-bar { padding-bottom: max(1.25rem, env(safe-area-inset-bottom, 0px)) !important; }` so the bottom bar clears gesture-navigation edges on Android fullscreen PWAs without affecting the desktop vertical rail (`>=1024px` / `>=1367px`).
