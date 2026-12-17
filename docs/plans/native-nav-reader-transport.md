---
title: Native-Like Nav & Reader Transport with Material Tonal Chrome
type: feature
date: 2026-12-14
status: implemented
area: nav
issue: 741
adr: [0083]
---

# Native-Like Nav & Reader Transport with Material Tonal Chrome

## Summary

Upgrade Furqan's top navigation bar (`Nav`), bottom reader transport (`RecitationPlayerBar` and `MemorizationControlsBar`), reader navigation arrows (`QuranSpread`), desktop vertical rail + live audio wave (`RailAudioWave`), book-edge stack (`QuranSafha`), and system-bar color synchronization to a cohesive, native-like Material 3 tonal chrome language across Light, Gold (Classic Book Sepia), and Dark (Deep Harmonized Ink) themes while keeping Mushaf fonts, 15-slot line rhythm, and page JSON completely untouched. On mobile and tablet (`<1367px`), the top bar and bottom transport become seamless curved trays continuous with the OS status bar and bottom safe area, with integrated borderless icons and an icons-only unified transport bar; desktop (`≥1367px`) adopts a solid `56px` centered-stack vertical rail with a calm live voice wave along its inner edge.

## Root Cause / Approach

- **Unified book-calibrated Material tonal palettes (all themes, all breakpoints):** Replace harsh brown/beige chrome rims (`--surface-rim` in dark, `.fq-chrome-bar::after` border gradient) and loud saturated chrome buttons with a calm Material 3 tonal hierarchy (`--chrome`, `--chrome-tonal`, `--chrome-primary-container`, `--chrome-on-primary-container`, `--chrome-hairline`, `--chrome-tray-shadow-top`, `--chrome-tray-shadow-bottom`) alongside harmonized semantic tokens (`--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--border`, `--input`, `--ring`), `--viewer-background`, `--mushaf-paper`, and `--mushaf-text` across all three theme blocks in `app/globals.css`, strictly preserving `desk < chrome < mushaf paper`:
  - **Light (Classic Book Neutral):** desk `#DCE1E8` → chrome `#E7EBF0` → matte uncoated paper `#F6F7F8` (`#161B22` ink, 15.8:1 contrast; `#1D6450` ornaments; `#CBE2DB` primary container).
  - **Gold (Classic Book Sepia):** desk `#DFD2BA` → chrome `#E8DCC6` → warm sepia paper `#F2E8D5` (`#231B13` ink, 13.2:1 contrast; `#225A40` forest-olive ornaments; `#CCE0D0` primary container; crisp warm top rim with zero white glare).
  - **Dark (Deep Harmonized Ink):** desk `#090B0E` → chrome `#101318` → deep ink paper `#15191F` (`#ECEFF3` ink, 15.8:1 contrast; `#5AC09F` sage-emerald ornaments; `#17362D` primary container; `box-shadow: none` per ADR 0032; receding 3-leaf neutral-graphite stack `#1C2129`/`#161B22`/`#11151B` and seamless curved center spine crease).
- **Slim 3-leaf book stack (`QuranSafha.tsx` + `globals.css`):** Refine desktop/tablet-landscape page stack from 6 wireframe layers to 3 solid theme-calibrated leaves (`9px × 6px`, `--mushaf-sheet-1/2/3`) separated by hairline grooves (`--mushaf-sheet-edge-1/2/3`), omitting spine-facing inset rims in double-page view so the center fold reads smoothly.
- **System-bar & notch continuity:** Add a single `SYSTEM_BAR_COLORS` table (`chrome` vs `paper` per theme) in `app/utils/platform.ts` that updates `<meta name="theme-color">` on web/PWA (with pre-paint initialization in `app/layout.tsx`, light default `#E7EBF0`) and passes `surface: "chrome" | "paper"` to Android's `StatusBarTogglePlugin.java`. `useTheme` calls `syncShellTheme(theme)` on mount and theme switches so non-reader routes also stay synced on cold start; `ReaderPager` calls `setStatusBarVisible(!isOverlayMode || overlayVisible)` so desktop always stays on `chrome` while mobile/tablet focus mode switches cleanly to `paper`.
- **Seamless curved top nav with integrated borderless icons:** On `<1367px`, `Nav` renders as a curved-bottom tray (`rounded-b-[20px]`, `h-12 md:h-14`) absorbing top + horizontal safe-area insets (`env(safe-area-inset-*)`). All icon controls drop bordered wells/boxes (`size-10` on mobile, `size-9` on `md+`) with `@media (hover: hover) and (pointer: fine)` hover gating and `active:scale-[0.94]` press compression. On `<1367px` reader routes, the single Surah + Juz/Hizb Sidebar trigger sits centered via CSS `order` between `FurqanLogo` + `SearchBar` (start) and `Settings` + `UserMenu` (end); non-reader routes keep `FurqanLogo` + `ContinueReadingLink` (start) and `SearchBar` + `Settings` + `UserMenu` (end).
- **Icons-only cohesive bottom reader transport:** On `<1367px`, `RecitationPlayerBar` and `MemorizationControlsBar` render inside a curved-top tray (`rounded-t-[24px]`) matching the top navbar's compact height (~`56px`), with a subtle top grip hairline and bottom/horizontal safe-area padding. Every icon shares one visual grammar (zero text labels beneath icons; accessible names preserved via `aria-label`/`title`):
  - *Idle:* 4 evenly distributed bare outline controls on one row (`36px` footprints matching compact `Nav` height) — framed `24px` Reciter avatar, `Headphones` Listen button, `Mic` Memorize button, and `Settings` button (`18px` stroke `1.75` icons).
  - *Active playback:* Quiet Tier 1 (Reciter avatar + verse & reciter metadata on start; bare Settings + bare Stop on end) and harmonized Tier 2 (`Repeat`, `Prev Ayah`, `Prev Word`, calm `--chrome-primary-container` `Play/Pause` with progress ring, `Next Word`, `Next Ayah`, `Speed`).
  - *Memorization:* Dot-only live indicator (text only for downloading/warming-up/check-word/error) + single row of `40px` (`size-10`) bare icons (`Show/Hide`, `Hint` when hidden, `Strictness`, and a calm neutral `Stop` icon — never a prominent red fill).
- **Desktop vertical rail (`≥1367px`) + `RailAudioWave`:** Keep the `56px` fixed-right footprint (ADR 0079) as a solid opaque `--chrome` column grouping Reciter, Transport, and Utilities into one vertically centered flex stack (`justify-content: safe center`) separated by subtle hairlines, with a live dual-layer silk vertical audio wave (`RailAudioWave`) along the inner left hairline during active recitation.
- **Reader nav arrows (`≥1367px`):** Preserve `commitTo` instant navigation and CSS visibility gating (`hidden` on `<1367px`), adopting `--chrome` face, tactile press compression (`active:scale-[0.95]`), and fine-pointer hover gating.

## Decision Tree / Algorithm

See [ADR 0083](../architecture/adr/0083-material-tonal-chrome-and-system-bar-continuity.md) for the full design rationale and token contract.

| Surface / Condition | Compact & Tablet (`<1367px`) | Desktop (`≥1367px`) |
|---|---|---|
| **System bar / `theme-color`** | Chrome visible or non-reader → theme `chrome` hex; reader overlay hidden → theme `paper` hex | Theme `chrome` hex (`!isOverlayMode \|\| overlayVisible`) |
| **`Nav` on self reader (`/pages/[id]`)** | Curved-bottom overlay tray (`h-12 md:h-14`); Start: `FurqanLogo` + `SearchBar`; Center: single Surah + Juz/Hizb Sidebar trigger; End: `Settings` + `UserMenu` | `56px` flat flow bar; Start: `FurqanLogo` + Surah trigger; End: `SearchBar` + Fullscreen + `Settings` + `UserMenu` (borderless integrated icons, Material tonal chrome) |
| **`Nav` on shared mushaf (`/mushaf/[grant]/pages/[id]`)** | Same as self reader (`ContinueReadingLink` visible at `md+`, hidden `<md` as before) | Same as self reader + `ContinueReadingLink` |
| **`Nav` on non-reader routes (`/`, `/marks`, `/plans`, `/heart`, `/mushaf`)** | Curved-bottom flow tray; Start: `FurqanLogo` + `ContinueReadingLink`; End: `SearchBar` + `Settings` + `UserMenu` | `56px` flat flow bar; Start: `FurqanLogo` + `ContinueReadingLink`; End: `SearchBar` + Fullscreen + `Settings` + `UserMenu` |
| **`RecitationPlayerBar` — Idle** | Curved-top bottom tray (`~56px`); 1 row, 4 icons-only bare outline controls (`Reciter`, `Headphones`, `Mic`, `Settings` in 1:2:1 flex zones) | `56px` fixed-right solid `--chrome` vertical rail (centered flex stack with hairlines) |
| **`RecitationPlayerBar` — Playing / Paused / Loading** | Curved-top bottom tray; Tier 1 (`Reciter` + verse/reciter metadata · `Settings` + `Stop`) + Tier 2 harmonized transport (`Repeat`, `Prev Ayah`, `Prev Word`, tonal `Play/Pause` with ring, `Next Word`, `Next Ayah`, `Speed`) | `56px` fixed-right vertical rail + live `RailAudioWave` along inner left edge |
| **`MemorizationControlsBar` — Listening** | Curved-top bottom tray; dot-only live indicator (text `sr-only`) + 1 row of `40px` icons-only controls (`Show/Hide`, `Hint` if hidden, `Strictness`, calm neutral `Stop`) | `56px` fixed-right vertical rail |
| **`MemorizationControlsBar` — Downloading / Warming-up / Error** | Pinned visible (ignores overlay hide); compact status text + icon action (`Cancel` / `Retry` + `Dismiss`) | `56px` fixed-right vertical rail |
| **Reader nav arrows (`.fq-nav-arrow`)** | `display: none !important` (swipe handles navigation) | Visible in desk gutter; `--chrome` face, instant `commitTo`, tactile `active:scale-[0.95]`, fine-pointer hover |

## Verified Test Cases

1. **Self reader mobile/tablet (`ar` RTL & `en` LTR):** Top nav centers Surah + Juz/Hizb trigger flanked by `FurqanLogo` + `SearchBar` and `Settings` + `UserMenu`; `ContinueReadingLink` hidden; clicking Surah trigger opens `Sidebar`; tapping Mushaf slides top/bottom trays out and switches `theme-color` / native system bars from `chrome` to `paper`.
2. **Non-reader route (`/ar`, `/en/marks`):** Top nav stays in flow (`relative z-10`), renders `ContinueReadingLink`, hides Surah trigger, and keeps `theme-color` / native system bars on `chrome` from cold start.
3. **Recitation bar Idle → Playing → Idle:** Idle renders 4 icons-only controls (`Reciter`, `Headphones`, `Mic`, `Settings`) with non-zero flex boxes for `.fq-recitation-info`, `.fq-rail-transport`, and `.fq-rail-utils` (passing `1280×700` E2E row-alignment assertions) and no visible "Memorize" label; `memorization-start-button` preserves `onPointerDown` prewarm; Playing renders Tier 1 metadata + Tier 2 transport with tonal `fq-recitation-play` circle + ring; `translate-y-full` still hides when `overlayVisible === false` except while memorization is `downloading`/`warming-up`/`error`.
4. **Memorization listening mode:** No visible `<p>` text during normal listening (dot-only, `Listening` stays `sr-only`); `Hint` shown only when `hideWords === true`; `Stop` renders as a calm neutral icon button (`data-testid="memorization-stop-button"`), never a large destructive red fill; `Strictness` cycles cleanly.
5. **Desktop `RailAudioWave` (`≥1367px`):** Renders decorative `aria-hidden` canvas while active, only binds `MediaElementAudioSourceNode` once `AudioContext` is running (never silencing `<audio>` under a suspended context), responds to viewport/reduced-motion media-query changes and theme switches, decays smoothly to 0% CPU when paused, and renders a static accent hairline under `prefers-reduced-motion`.
6. **Theme switching (Light / Gold / Dark):** Switching themes immediately updates `<meta name="theme-color">` and calls `StatusBarTogglePlugin.applyTheme` with the matching theme + active surface (`chrome` or `paper`); zero brown rim or hairline border in Gold or Dark.

## Files to Change

- `app/globals.css` — update unified book-calibrated semantic + Material tonal chrome + paper/stack tokens across `.theme-light`, `.theme-gold`, `.theme-dark`; remove brown `--surface-rim`, heavy `.fq-chrome-bar::after` closing hairline, and inert rail `backdrop-filter`; add seamless mobile/tablet curved tray styles, centered desktop rail stack, fine-pointer hover gating, tactile press compression, and harmonized `.fq-recitation-play` / `.fq-chrome-btn` / `.fq-nav-arrow` rules.
- `app/layout.tsx` — update static `viewport.themeColor` to light default `#E7EBF0` and initialize `<meta name="theme-color">` pre-paint in the head script to match `--chrome` in all three themes.
- `app/utils/platform.ts` — export `SYSTEM_BAR_COLORS` (`chrome` and `paper` per theme), `syncMetaThemeColor`, and pass `surface: "chrome" | "paper"` in `setStatusBarVisible` and `syncShellTheme`.
- `app/hooks/use-theme.ts` — call `syncShellTheme(theme)` on mount and on theme switches so both `<meta name="theme-color">` and Capacitor native system bars stay synced on every route.
- `app/components/reader/ReaderPager.tsx` — pass `setStatusBarVisible(!isOverlayMode || overlayVisible)` so desktop always stays on `"chrome"` and unmount restores `"chrome"`.
- `android/app/src/main/java/app/furqan/MainActivity.java` — update initial dark decor color to `0xFF101318` matching dark `--chrome`.
- `android/app/src/main/java/app/furqan/StatusBarTogglePlugin.java` — accept optional `surface` (`"chrome"` | `"paper"`, defaulting to `visible ? "chrome" : "paper"`) and color status/navigation bars with exact Material `--chrome` or `--mushaf-paper` hex values per theme.
- `app/components/QuranSafha.tsx` — refine desktop/tablet-landscape book stack to 3 slim tonal leaves (`9px × 6px`, `fq-stack-leaf-1/2/3`) while leaving text, fonts, and 15-slot line budgets untouched.
- `app/components/nav/Nav.tsx` — adopt curved-bottom mobile/tablet tray (`<1367px`), horizontal safe-area insets, integrated borderless icon chrome (`size-10 md:size-9`), and centered Surah/Juz/Hizb Sidebar trigger on mobile/tablet reader routes while preserving `relative z-10`, desktop `h-14` layout, and `RecitationReturnStrip`.
- `app/components/nav/FurqanLogo.tsx` — refine to clean borderless integrated emblem treatment matching the calm navbar without competing box chrome.
- `app/components/nav/ContinueReadingLink.tsx` — align with borderless integrated icon sizing (`size-10` on mobile, calm `fq-chrome-btn-live` hover/press states).
- `app/components/nav/UserMenu.tsx` — align navbar trigger with borderless integrated `fq-chrome-btn` (`size-10 md:size-9`) without a separate ringed well box.
- `app/components/search/SearchBar.tsx` — align navbar trigger button touch target (`size-10 md:size-9`) and tactile press feedback.
- `app/components/RecitationPlayerBar.tsx` — implement icons-only unified native bottom tray for Idle (`Reciter`, `Headphones`, `Mic`, `Settings` in 1:2:1 flex zones) & Playing modes on `<1367px` while preserving desktop rail (`≥1367px`) markup zones, centered stack grouping, and `overlayVisible` / `isMemorizationBarPinned` logic; mount `RailAudioWave` along the desktop rail's inner left edge while recitation is active.
- `app/components/recitation/RailAudioWave.tsx` + `app/contexts/RecitationContext.tsx` — add a calm, voice-reactive vertical wave along the inner left edge of the desktop recitation rail (`≥1367px` only, CSS-gated, `pointer-events-none`) backed by Web Audio `AnalyserNode` (`crossOrigin="anonymous"` on `<audio>`, safely binding only a running `AudioContext`) with graceful organic fallback, smooth pause decay to zero CPU, responsive media-query/theme sync, and static accent hairline under `prefers-reduced-motion`.
- `app/components/recitation/MemorizationControlsBar.tsx` — implement calm icons-only memorization row with quiet neutral Stop icon while preserving all `data-testid`s, `aria-label`s, progress bars, error states, and desktop rail zone classes.
- `app/components/recitation/RecitationReturnStrip.tsx` — align parked-session strip actions with `fq-chrome-btn` and `fq-chrome-hairline`.
- `app/components/reader/QuranSpread.tsx` — add tactile press compression (`active:scale-[0.95]`) and reduced-motion support to `NavigationArrow`.
- `components/ui/button.tsx` — add subtle `active:scale-[0.97] transition-[color,background-color,border-color,transform] duration-150 motion-reduce:transition-none motion-reduce:active:scale-100` tactile press feedback per `docs/standards/styling.md` Motion section.
- `app/utils/platform.test.ts`, `app/components/nav/Nav.test.tsx`, `app/components/RecitationPlayerBar.test.tsx`, `app/components/recitation/MemorizationControlsBar.test.tsx`, `app/components/recitation/RailAudioWave.test.tsx`, `e2e/tests/desktop-recitation-rail-heights.spec.ts` — cover system-bar surface continuity, unified icons-only bar controls, calm memorization Stop button, centered mobile/tablet Surah trigger, and `RailAudioWave` safety/fallback/media-query/reduced-motion behavior.

## Constraints

- **Mushaf print-accuracy invariant:** Never touch `QuranLine`, `QuranWord`, Mushaf fonts, font-size formulas, or 15-slot line budgets. Only paper/ink/stack color tokens and the 3-leaf outer book stack geometry in `QuranSafha` were calibrated per user visual review (ADR 0083).
- **ADR 0028:** `commitTo` remains the sole in-reader navigation primitive; never add `router.push` or read `usePathname()` for current page.
- **ADR 0043:** Breakpoint-dependent positioning and curved tray geometry stay CSS `@media`-gated (`max-width: 1366px` / `min-width: 1367px`), never JS-hook-gated.
- **ADR 0044:** Never introduce viewport units (`100dvh`/`100vh`) for full-viewport heights.
- **ADR 0032:** Never add drop shadows expecting lift on dark surfaces (`--chrome-tray-shadow-*` is `none` in `.theme-dark`).
- **Nav Z-Index Invariant:** `<nav>` keeps `relative z-10` in its base className; overlay mode stays `z-50` (Radix ceiling).
- **Single Sidebar Trigger:** Exactly one Sidebar trigger in `Nav`, gated on `useIsReaderRoute()`, accessible at every breakpoint.
- **No new animation dependencies:** CSS transitions and native Canvas2D / Web Audio only, honoring `prefers-reduced-motion` and `@media (hover: hover) and (pointer: fine)` for hover states.
- **Test compatibility:** Preserve all existing `data-testid`s, `aria-label`s, and `MemorizationControlsBar`'s dot-only listening invariant (zero `<p>` elements during normal listening).

## What NOT to Do

- Do NOT modify Mushaf fonts, 15-slot line rhythm, page JSON, or `ReaderPager` swipe/carousel logic.
- Do NOT convert sheets/dialogs into bottom sheets (that is #742), restyle inner lists (that is #743), or add Capacitor Haptics (that is #744).
- Do NOT use translucent glass (`backdrop-blur`) on `.fq-chrome-bar` or `.fq-recitation-bar-rail` — chrome stays opaque Material tonal surfaces across all three themes.
- Do NOT render visible text labels under the bottom transport icons on mobile/tablet (explicitly ruled out in design review; keep `aria-label` + `title` only).
- Do NOT render a large red/destructive Stop button during active Memorization listening (explicitly ruled out; use a calm neutral icon).
- Do NOT hardcode colors outside theme blocks in `app/globals.css` (except the mirrored native system-bar hex constants in `platform.ts` / `StatusBarTogglePlugin.java` / `MainActivity.java` / pre-paint script in `layout.tsx`, which mirror the CSS tokens by necessity).

## Decisions Made

- Adopted book-calibrated Material 3 tonal palettes across all breakpoints (mobile, tablet, and desktop) and all three themes (Light Classic Book Neutral, Gold Classic Book Sepia, Dark Deep Harmonized Ink), retiring the brown `--surface-rim` and heavy closing hairlines.
- Combined the seamless curved tray shape (Direction 3) with borderless integrated navbar icons (Direction 1), the icons-only unified bottom toolbar (Option C) with a `Headphones` idle Listen icon matching the bar's bare outline grammar, a calm neutral Stop icon in memorization mode, and the centered desktop vertical rail with `RailAudioWave`.
- Sweep check (Step 3b): Verified `Nav.test.tsx`, `RecitationPlayerBar.test.tsx`, `MemorizationControlsBar.test.tsx`, `RailAudioWave.test.tsx`, `platform.test.ts`, and `e2e/tests/desktop-recitation-rail-heights.spec.ts` — keeping real flex boxes (`1:2:1`) on `.fq-recitation-info`, `.fq-rail-transport`, and `.fq-rail-utils` in idle mode so horizontal spacing is evenly distributed and `1280×700` E2E row-alignment assertions pass cleanly.
- Sweep check on `Nav.tsx` breakpoint access: Verified `FurqanLogo` (Home), `SearchBar`, `Settings`, `UserMenu`, `ContinueReadingLink`, and the single Surah Sidebar trigger all remain reachable on mobile (`<768px`), tablet (`768–1366px`), and desktop (`≥1367px`).
- Sweep check on `app/globals.css` desktop rail (`≥1367px`): Verified `.fq-recitation-bar-rail` overrides (`padding: 0 !important`, `border-radius: 0`, `box-shadow: none`, no `backdrop-filter`) sit inside `@media (min-width: 1367px)` and cleanly isolate the desktop vertical rail from mobile/tablet curved-tray rules.
