---
title: Native-Like Sheets, Dialogs, and Tonal Overlay Surfaces
type: feature
date: 2026-12-16
status: implemented
area: nav
issue: 742
adr: [0083]
---

# Native-Like Sheets, Dialogs, and Tonal Overlay Surfaces

## Summary

Upgrade Furqan's sheets and dialogs across mobile, tablet, and desktop to carry forward the calm, book-calibrated Material 3 tonal surface language established in ADR 0083 (#741), with per-overlay UX presentation (bottom sheets where natural, side drawers where spatial context matters, full-screen top sheet for mobile search), centered iOS-style sheet/dialog headers with borderless circular close controls, and a zero-dependency interactive pointer-event drag-to-dismiss gesture for bottom sheets — while preserving every non-negotiable invariant (ADR 0032 dark `box-shadow: none`, ADR 0043 CSS-gated breakpoint positioning, ADR 0044 ICB-anchored heights without `dvh`, `overlay-back-guard.ts` LIFO back gestures, Radix Title/Description, Popover `container` forwarding, and `z-50` ceiling).

## Root Cause / Approach

Overlays previously drifted across competing visual languages: `SheetContent` and `DialogContent` used flat `bg-background` (the desk color rather than `--chrome`), square corners on desktop dialogs (`sm:rounded-lg`), small bordered/legacy close buttons, inconsistent `dvh` height clamps (`TafsirSheet` `60dvh`, `PlansWidget` `70dvh`, `QuranHeartMapTab` `48dvh`/`88dvh`, `PlansBrowseDialog` `85dvh`, `HeartPulsePlanDialog` `88dvh`, `.fq-mark-modal-dialog` `94dvh`), and non-interactive decorative grab handles.

Rather than forcing every overlay into one generic bottom sheet, we pair shared tonal primitives (`SheetContent`, `DialogContent`, `useSheetDragToDismiss`) with an explicit per-overlay UX presentation matrix across Mobile (`<640px` / `<768px`), Tablet (`768–1366px`), and Desktop (`≥1367px`).

## Decision Tree / Algorithm

| Overlay | Mobile (`<640px` / `<768px`) | Tablet (`768–1366px`) | Desktop (`≥1367px`) | Drag-to-Dismiss |
|---|---|---|---|---|
| `MarkModal` (`DialogContent`) | Bottom sheet (`rounded-t-[24px]`, safe-area bottom) | Centered modal (`rounded-[24px]`, `max-w-md`) | Centered modal (`rounded-[24px]`, `max-w-md`) | Mobile only |
| `TafsirSheet` (`SheetContent side="bottom"`) | Bottom sheet (`h-[65%] max-h-[85%]`, safe-area bottom) | Bottom sheet (`h-[65%] max-h-[85%]`) | Wide centered bottom sheet (`max-w-3xl`, `h-[62%]`) | All breakpoints |
| `RecitationSettingsSheet` (`SheetContent mobileBottom`) | Bottom sheet (`max-h-[86%]`, opens from bottom bar) | Curved side drawer (`rounded-s-[24px]`, `max-w-[408px]`) | Curved side drawer (`rounded-s-[24px]`, `max-w-[408px]`) | Mobile (`<768px`) |
| `SettingsSidebar` (`SheetContent`) | Side drawer (`side={isRTL ? "left" : "right"}`) | Curved side drawer (`rounded-s-[24px]`, `max-w-[408px]`) | Curved side drawer (`rounded-s-[24px]`, `max-w-[408px]`) | No (side drawer) |
| `OfflineRecitationSheet` & `OfflineTafsirSheet` (`SheetContent`) | Side drawer (matches parent `SettingsSidebar`) | Curved side drawer (`rounded-s-[24px]`, `max-w-[408px]`) | Curved side drawer (`rounded-s-[24px]`, `max-w-[408px]`) | No (side drawer) |
| `Sidebar` (`SheetContent`) | Side drawer (`side={isRTL ? "right" : "left"}`, `top: 0`, `bottom: 0`, `height: auto`) | Side drawer below nav (`.fq-sidebar-below-nav`, `height: auto`) | Side drawer below nav (`.fq-sidebar-below-nav`, `height: auto`) | No (side drawer) |
| `SearchBar` (`SheetContent side="top"`) | Compact top-floating sheet (`bottom-auto h-auto max-h-[80%]`) | Centered floating top sheet (`max-w-[540px]`, `max-h-[80%]`) | Centered floating top sheet (`max-w-[540px]`, `max-h-[80%]`) | No (top sheet) |
| `PlansWidget` & `QuranHeartMapTab` (`SheetContent side="bottom"`) | Bottom sheet (`max-h-[70%]` / `max-h-[88%]`, safe-area bottom) | Bottom sheet (`QuranHeartMapTab` stays `lg:hidden`) | `PlansWidget` centered (`lg:max-w-2xl`) | Yes |
| `PlansBrowseDialog`, `HeartPulsePlanDialog`, `MemorizationConsentDialog` (`DialogContent`) | Bottom sheet (`<640px`, `max-h-[90%]`, safe-area bottom) | Centered modal (`rounded-[24px]`) | Centered modal (`rounded-[24px]`) | Mobile (`<640px`) |
| `OfflineSetupGate` (`DialogContent mobileBottom={false}`) | Centered blocking modal (`rounded-[24px]`) | Centered blocking modal (`rounded-[24px]`) | Centered blocking modal (`rounded-[24px]`) | No (blocking gate) |

### Interactive Drag-to-Dismiss (`useSheetDragToDismiss`)

1. Active only when `enabled` is true (bottom-sheet presentation) and pointer starts on the drag handle, header drag region, or body while scroll container is at `scrollTop <= 0`.
2. Ignores pointer starts on interactive buttons/inputs/selects/links inside the header so taps never misfire.
3. Downward drag (`dy > 0`): tracks 1:1 via direct DOM `transform: translateY(${dy}px)` (zero React re-renders per pointer tick); upward drag (`dy < 0`): gentle rubber-band resistance (`-Math.pow(Math.abs(dy), 0.55)`).
4. Release: if `dy > sheetHeight * 0.25` OR downward flick velocity `dy / dt > 0.5 px/ms`, triggers `onDismiss()` (which invokes Radix's close button or `onOpenChange(false)`); otherwise snaps back smoothly with CSS `--ease-out` (`220ms`, instant under `prefers-reduced-motion`).
5. Never registers `popstate` or `navigate` listeners — mobile back-gesture dismissal remains solely owned by `useCloseOnBackGesture` + `overlay-back-guard.ts`.

## Verified Test Cases

- **Mobile MarkModal (390×844, Light/Gold/Dark):** Bottom sheet with centered drag handle, centered Surah/Ayah header, borderless close button, safe-area bottom padding, Share Popover rendered inside `dialogContentEl`, interactive drag-down dismisses cleanly.
- **Mobile RecitationSettingsSheet (390×844) vs Tablet/Desktop (820×1180 / 1440×900):** Renders as a bottom sheet with drag handle on `<768px` (CSS-gated `@media (max-width: 767px)`) and as a curved side drawer on `≥768px`, with `ReciterCombobox` portaled into `sheetContentEl` so typing and click selection work without focus-yanking.
- **Sidebar (all breakpoints):** Preserves `overlayClassName="fq-sidebar-below-nav"`, `style={{ bottom: 0, height: "auto" }}`, `.fq-sidebar-header` safe-area top padding, and `Sidebar.test.tsx` assertions while adopting `--chrome` surface, centered title, and borderless close control.
- **TafsirSheet (all breakpoints):** Uses ICB-anchored percentage height (`h-[65%] max-h-[85%]`, zero `dvh`), centered title + snippet, borderless stepper arrows, interactive drag-to-dismiss, and wide centered presentation (`lg:max-w-3xl`) on desktop.
- **Dark theme (all overlays):** Zero cast `box-shadow` (`--sheet-shadow: none`, `--dialog-shadow: none`), separation achieved through stepped `--chrome` surface luminance and `--chrome-hairline` borders (ADR 0032).

## Files to Change

- `app/globals.css` — add overlay tonal tokens (`--sheet-shadow`, `--dialog-shadow`, `--sheet-handle`, `--overlay-scrim`), `.fq-sheet-surface`, `.fq-sheet-handle`, `.fq-sheet-close`, CSS-gated responsive bottom-sheet classes (`.fq-sheet-mobile-bottom`, `.fq-dialog-mobile-bottom`), replace `.fq-mark-modal-dialog`'s `94dvh` with `94%`, preserve ADR 0032 dark `box-shadow: none` and ADR 0043 CSS-gated breakpoint rules.
- `app/hooks/use-sheet-drag-to-dismiss.ts` — new zero-dependency pointer-event drag-to-dismiss hook with velocity + threshold dismissal, scroll-top guard, upward rubber-band resistance, and reduced-motion support.
- `app/hooks/use-sheet-drag-to-dismiss.test.ts` — Vitest unit tests covering downward drag dismiss, fast flick dismiss, snap-back below threshold, upward resistance, disabled/scrollTop guards, and reduced-motion.
- `components/ui/sheet.tsx` — upgrade `SheetOverlay`, `SheetContent`, `SheetHeader`, `SheetTitle`, `SheetDescription` to ADR 0083 Material tonal surfaces, centered header alignment, borderless circular close control, optional `mobileBottom` (CSS-gated `<768px` bottom sheet + drag handle + interactive drag-to-dismiss), and built-in drag handle + drag-to-dismiss for `side="bottom"`.
- `components/ui/dialog.tsx` — upgrade `DialogOverlay`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription` to ADR 0083 Material tonal surfaces, responsive mobile bottom sheet (`<640px`, opt-out via `mobileBottom={false}`) with drag handle + interactive drag-to-dismiss + safe-area bottom padding, centered `rounded-[24px]` modal on `sm+`, centered header, and borderless circular close control.
- `components/ui/sheet-dialog.test.tsx` — Vitest component tests verifying drag handle rendering, `mobileBottom` classes, `hideDefaultClose`, Radix `Title`/`Description` preservation, and Escape popover interception.
- `app/components/MarkModal.tsx` — align with tonal `--chrome` shell + `--card` inner groups, drag handle + interactive drag-to-dismiss on mobile, safe-area bottom padding, borderless circular close control, remove `12dvh` textarea height.
- `app/components/tafsir/TafsirSheet.tsx` — adopt shared `SheetContent side="bottom"` drag handle + interactive drag-to-dismiss, replace `h-[60dvh]` with `h-[65%] max-h-[85%]`, wide centered desktop layout (`lg:max-w-3xl`), tonal surface, borderless stepper arrows, safe-area bottom padding.
- `app/components/RecitationSettingsSheet.tsx` — enable `mobileBottom` responsive bottom sheet on `<768px` + curved side drawer on `md+`, centered header, tonal surface, safe-area padding; preserve `portalContainer={sheetContentEl}` and `useCloseOnBackGesture`.
- `app/components/SettingsSidebar.tsx` — side drawer with tonal surface, centered header, curved `sm:rounded-s-[24px]` geometry, safe-area padding.
- `app/components/mushaf/MushafLayoutRow.tsx` — make the entire row (including `.fq-radio-circle` and row padding) selectable via a full-row stretched `<button role="radio">`, keeping the optional offline download `<Button>` as a separate interactive layer above it (`pointer-events-auto z-10`, `stopPropagation`).
- `app/components/offline/OfflineRecitationSheet.tsx` & `app/components/offline/OfflineTafsirSheet.tsx` — side drawers matching `SettingsSidebar` with tonal surface, centered header, curved `sm:rounded-s-[24px]`; preserve `portalContainer={sheetContentEl}`.
- `app/components/nav/Sidebar.tsx` — side drawer preserving `.fq-sidebar-below-nav` and `height: auto`, upgraded with tonal surface, centered header title, and borderless circular close button.
- `app/components/search/SearchBar.tsx`, `app/components/search/SearchQueryResults.tsx`, `app/components/search/SearchResultRows.tsx`, `app/components/search/SearchResultsPage.tsx` + `messages/ar.json` & `messages/en.json` — compact top-floating search sheet (`max-h-[80%]`, `h-auto`), rounded-xl `13px` input with start search icon + clear button, hairline-grouped calligraphic `font-surahnames` quick-search strip + real-word verse shortcuts, fixed `SearchSurahRow` surah-name glyph rendering, and unified grouped `--card` sections with calm overlines across both the overlay and `/search` page.
- `app/components/plans/PlansWidget.tsx` & `app/components/plans/QuranHeartMapTab.tsx` — adopt shared bottom-sheet drag handle/surface, replace `dvh` clamps with ICB percentage heights (`max-h-[70%]`, `min-h-[48%] max-h-[88%]`), remove `backdrop-blur-sm` header glass.
- `app/components/plans/PlansBrowseDialog.tsx`, `app/components/plans/HeartPulsePlanDialog.tsx`, `app/components/recitation/MemorizationConsentDialog.tsx`, `app/components/offline/OfflineSetupGate.tsx` — adopt tonal `DialogContent` (replace `dvh` clamps with `%`, pass `mobileBottom={false}` on `OfflineSetupGate`, center headers).
- `docs/architecture/decisions/nav.md`, `docs/architecture/decisions/theming.md`, `docs/architecture/COMPONENTS.md` — record the per-overlay presentation matrix, tonal overlay tokens, and `useSheetDragToDismiss` hook.

## Constraints

- **ADR 0032 (Dark Surface Depth):** Zero cast `box-shadow` on overlays in `.theme-dark`; separation comes from luminance step (`--chrome` vs `--background`/`--mushaf-paper`) and `--chrome-hairline`.
- **ADR 0043 (CSS-Gated Positioning):** Mobile-bottom vs tablet/desktop side/dialog geometry MUST be CSS `@media`-gated so SSR and first paint match with zero hydration flash.
- **ADR 0044 (No `dvh` / Over-constrained `top`+`height`+`bottom`):** Never use `dvh`/`vh` for overlay heights; keep `height: auto` whenever `top` and `bottom` are both set (`Sidebar`), and use ICB `%` heights for bottom/top sheets (`SearchBar` `max-h-[80%]`, bottom sheets `max-h-[70%..90%]`).
- **ADR 0055 / `overlay-back-guard.ts`:** Never add parallel `popstate` or `navigate` listeners; keep `useCloseOnBackGesture` + LIFO stack untouched.
- **Radix A11y & Popover Container:** Preserve `DialogTitle`/`SheetTitle`, `DialogDescription`/`SheetDescription`, and `container`/`portalContainer` forwarding on all nested Popovers (`MarkModal`, `TafsirSheet`, `RecitationSettingsSheet`, `OfflineRecitationSheet`).
- **Z-Index Ceiling:** Stay within `z-50` for standard overlays (only `SearchBar`'s pre-existing `!z-[52]` above overlay nav remains untouched).
- **Mushaf Untouched:** Never touch Mushaf fonts, 15-slot line rhythm, or `public/quran/` JSON.

## What NOT to Do

- Do NOT force every sheet into a bottom sheet on mobile (`Sidebar`, `SettingsSidebar`, `Offline*Sheet` stay side drawers; `SearchBar` stays a compact top-floating sheet; `OfflineSetupGate` stays a centered non-draggable blocking dialog).
- Do NOT install an external drag/animation library (`vaul`, `framer-motion`, etc.) — use our zero-dependency pointer-event hook + CSS transitions.
- Do NOT reintroduce `backdrop-blur` glass on opaque sheet surfaces over dark backgrounds.
- Do NOT alter `Sidebar.tsx`'s `overlayClassName="fq-sidebar-below-nav"`, `style={{ bottom: 0, height: "auto" }}`, or `.fq-sidebar-header` safe-area top class expected by `Sidebar.test.tsx`.

## Decisions Made

- **Surface direction:** Material 3 tonal `--chrome` surface for overlay shells with elevated `--card` inner groups and whisper `--chrome-hairline` dividers across Light, Gold, and Dark themes (continuing ADR 0083).
- **Header layout:** Centered title (iOS sheet style) with a balanced start spacer and borderless circular `36px` (`size-9`) close control on end (`.fq-sheet-close`), gated hover on `(hover: hover) and (pointer: fine)` and `.fq-chrome-tonal-active` press feedback.
- **Per-overlay UX over blind generalization:** Bottom sheets are used where thumb-reach and sheet continuity fit (`MarkModal`, `TafsirSheet`, `RecitationSettingsSheet` on mobile, `PlansWidget`, `QuranHeartMapTab`, and mobile `DialogContent`), while navigation/settings drawers (`Sidebar`, `SettingsSidebar`, `Offline*Sheet`) stay side drawers and `SearchBar` stays a soft-keyboard-safe full-screen top sheet.
- **Sweep findings:** Existing `TafsirSheet`, `PlansWidget`, `QuranHeartMapTab`, `PlansBrowseDialog`, `HeartPulsePlanDialog`, and `.fq-mark-modal-dialog` still carried `dvh` height values; this task replaces all of them with ICB-anchored percentage heights per ADR 0044. `Sidebar.test.tsx` asserts exact `overlayClassName`, `style`, and `.fq-sidebar-header` tokens, which are preserved verbatim.
