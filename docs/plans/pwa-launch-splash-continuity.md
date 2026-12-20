---
title: PWA Cold Launch Splash-Continuity Cover
type: feature
date: 2026-12-19
status: implemented
area: pwa
issue: 858
adr: [65]
---

# PWA Cold Launch Splash-Continuity Cover

## Summary

On installed mobile/tablet PWAs and the Capacitor Android/iOS shell, cold launch must read as one steady splash → ready reader transition without flicker, blank frames, skeleton flashes, or logo swaps. Every launch surface is unified onto the app's dark chrome color `#101318` (ADR 0083) with the full-color Furqan emblem (emerald, gold, white, no text). On the web layer, reader documents paint a static splash-continuity cover (`#fq-launch-cover` + `/icons/logo-splash.png`) and lift it when the visible pair's data + fonts are ready (with a 5s bounded safety reveal). On the native Capacitor shell, `@capacitor/splash-screen` (`launchAutoHide: false`) holds the OS splash until `LaunchSplashCover`, `OfflineSetupGate`, `NativeShellSync` (non-reader routes), or the 5s safety timer dismisses it. Android system-bar colors are pushed dynamically from web (`color` + `lightBars`) to `StatusBarTogglePlugin.java` and synced from a root-level `NativeShellSync` leaf so system bars always match the surface beneath them across every theme and route. PWA `manifest.display` stays `"fullscreen"` (owner-confirmed). Original web cover decision in [ADR 0065](../architecture/adr/0065-launch-splash-continuity-cover.md).

## Root Cause / Approach

1. **First-paint skeleton on reader documents (#586, ADR 0065):** ADR 0042 fixed *where* launch lands before first paint, but the first paint of a reader document is the `QuranSafha` loading state (`!fontReady || !hasContent`). Approach: render static cover markup in reader SSR HTML (identical bytes for every user), reveal it pre-paint only on standalone mobile/tablet/native via a parse-time inline script (`fq-pending-jump` pattern), and remove it client-side once the visible pair is ready or the 5s safety timer fires.
2. **Android 12+ OS splash mismatch (#858):** `android/app/src/main/res/values/styles.xml` inherited `Theme.SplashScreen` without `windowSplashScreenBackground`, `windowSplashScreenAnimatedIcon`, or `postSplashScreenTheme`, causing Android 12+ to paint a default launcher-icon splash before switching to `AppTheme.NoActionBar`. Fix: set `windowSplashScreenBackground` `#101318`, an inset full-color emblem as `windowSplashScreenAnimatedIcon` (padded inside Android 12+'s central 55.5% safe circle so nothing clips), and `postSplashScreenTheme`; regenerate all 11 `drawable*/splash.png` buckets and all 3 `ios/.../Splash.imageset` PNGs on `#101318` with the colored emblem.
3. **Native splash drops before WebView paints (#858):** `@capacitor/splash-screen` was absent, `MainActivity.java` painted only `decorView` while `contentView` inherited `#16232F` and WebView defaulted white. Fix: install `@capacitor/splash-screen@^8` (`launchAutoHide: false`, `launchFadeOutDuration: 250`, `backgroundColor: "#101318"`, `showSpinner: false`), paint decor, status/nav bars, contentView, and WebView `#101318` on Android (and `LaunchScreen.storyboard` + `SceneDelegate.swift` window `#101318` on iOS), and dismiss via shared `hideNativeSplash(instant)` from `LaunchSplashCover`, `OfflineSetupGate`, `NativeShellSync`, or a 5s safety timer. On native lift, `#fq-launch-cover` is removed synchronously right before `SplashScreen.hide` so there is one steady splash and one smooth fade.
4. **Logo mismatch on web cover (#858):** `.fq-launch-cover-logo` rendered a flat cream (`#f5f1e6`) mask of `/icons/logo-navbar-white.png` at 112px, clashing with the colored native splash. Fix: add transparent `public/icons/logo-splash.png` (from `/home/tahamohamed/Pictures/furqan-logo/furqan-logo-512.png`, precached by existing `icons/**/*` and excluded by `middleware.ts`, zero runtime network) rendered via CSS `background-image` at 140px on `#101318`. Update `app/manifest.ts` colors and `public/launch.html` body background to `#101318`.
5. **System-bar color mismatch (#858):** Gold-theme device screenshots showed `#FDFBEE` bars against `#EDDBC3`-family chrome because APKs predating `ba9314e9` held stale hardcoded Java colors, `useTheme` only mounted with `SettingsSidebar`, `contentView` stayed `#16232F`, and Java-only color maps drifted on every web palette update. Fix: send `{ theme, surface, color, lightBars }` from `app/utils/platform.ts`, validate `#RRGGBB` natively in `StatusBarTogglePlugin.java` (falling back to the built-in map), mount root-level `NativeShellSync` in `app/[locale]/layout.tsx`, and sync `"chrome"` when `SettingsSidebar` opens.
6. **Blocking spinner modal during SW init (#858):** `OfflineSetupGate` rendered `<Dialog open><OfflineDownloadPanel state="unknown" /></Dialog>` while waiting for the service worker, stranding no-SW dev launches behind an unclosable spinner card and flashing a spinner box in production. Fix: withhold `OfflineSetupGate` while `state === "unknown"` so the splash cover holds cleanly until SW answers.

## Decision Tree / Algorithm

**Cold-launch splash matrix**

| Context | Native splash | Web cover | Dismiss trigger |
|---|---|---|---|
| Native shell, reader route | held (`launchAutoHide: false`) | revealed pre-paint | `LaunchSplashCover` lift (remove cover synchronously, then `hideNativeSplash`) |
| Native shell, non-reader route / tablet ≥1367px / error route | held | not revealed | `NativeShellSync` on mount |
| Native shell, first-run `OfflineSetupGate` (`state` non-`done`, non-`unknown`) | held | revealed | gate opens → `hideNativeSplash(true)` |
| Native shell, `OfflineSetupGate` while `state === "unknown"` | held | revealed | stays withheld (no spinner dialog) |
| Native shell, readiness never signals | held | revealed | 5s safety timer (`LaunchSplashCover` + `NativeShellSync`) |
| Installed PWA, mobile/tablet reader | OS manifest splash (`#101318`) | revealed pre-paint | `LaunchSplashCover` lift (200ms opacity fade) |
| `fq-pending-jump` correction pending | held | revealed | jump lifts in layout effect first; cover lifts after in passive effect |
| Browser tab / desktop | none | never revealed | n/a |
| `prefers-reduced-motion` | `fadeOutDuration: 0` | instant class removal | same triggers |

Ready = React Query data present for the visible page(s) under the active `mushafId` (`networkMode: "always"`) AND `QuranMushafContext.hydrated` AND `pageFontsReady()` resolved for the visible font ids (single view: anchor only; double view: both members).

**System-bar color matrix** (chrome / paper: light `#E7EBF0` / `#F6F7F8`, gold `#E8DCC6` / `#F2E8D5`, dark `#101318` / `#15191F`)

| State | Surface |
|---|---|
| Non-reader routes | chrome |
| Reader, overlay visible | chrome |
| Reader, overlay hidden (focus mode) | paper |
| Sheet open (e.g. Settings) | chrome |
| Mid-session theme switch | active surface, new theme |
| Pre-JS cold start | `#101318` (splash/decor) |

## Verified Test Cases

| Case | Result |
|---|---|
| Cold launch, default edition, fully cached | Cover paints pre-paint; lifts when seeded data + cached font confirm ready |
| Cold launch, Tajweed edition, fully cached | Readiness keyed to active edition's query key + `pageFontsReady(ids, tajweedEdition)` — never default edition |
| Cold launch, page never visited, offline, complete cache | Cover stays through `fq-pending-jump` correction; lifts when corrected pair's JSON + font are ready |
| Cold launch, incomplete/no cache, slow network | Cover stays through SW shell + client fetch; 5s safety timer guarantees reveal |
| Cold launch on Home/Marks/Plans/Search/tablet/error | Native splash dismissed by `NativeShellSync`, never hangs |
| First install (`OfflineSetupGate`) | `unknown` renders `null` (no spinner modal); `idle` renders dialog and calls `hideNativeSplash(true)`; focus-trap spec unaffected |
| Gold-theme device screenshots (Redmi Note 9 Pro, Android 12) | Verified live: spinner gone, Al-Baqarah renders cleanly with top/bottom bars matching `#F2E8D5` paper pixel-for-pixel |
| Browser tab / desktop standalone | Cover markup present but never revealed — first paint identical to before |
| `prefers-reduced-motion` | Instant hide (`fadeOutDuration: 0` on native, no CSS opacity transition on web) |
| Vitest unit suites (24/24 passed) | `app/utils/platform.test.ts` (19 tests incl. `color`/`lightBars` + `hideNativeSplash`), `app/components/shell/NativeShellSync.test.tsx` (3 tests), `app/components/offline/OfflineSetupGate.test.tsx` (2 tests) |
| Android unit tests + debug APK | `./gradlew testDebugUnitTest assembleDebug` passed (JDK 21, `BUILD SUCCESSFUL`) |
| Playwright E2E | `e2e/tests/offline-pwa.spec.ts` test 1 (gate focus-trap) and test 1b (cover reveal + `#fq-launch-cover .fq-launch-cover-logo` visibility + lift <4500ms) |

## Files to Change

- `package.json`, `package-lock.json` — add `@capacitor/splash-screen@^8.0.2`.
- `capacitor.config.ts` — configure `plugins.SplashScreen` (`launchAutoHide: false`, `launchFadeOutDuration: 250`, `backgroundColor: "#101318"`, `androidScaleType: "CENTER_CROP"`, `showSpinner: false`, `splashFullScreen: false`, `splashImmersive: false`).
- `android/app/capacitor.build.gradle`, `android/capacitor.settings.gradle`, `ios/App/CapApp-SPM/Package.swift` — updated via `npx cap sync`.
- `android/app/src/main/res/values/colors.xml`, `values/styles.xml` — `#101318` backgrounds (`splash_background`); `AppTheme.NoActionBarLaunch` with `windowSplashScreenBackground`, `windowSplashScreenAnimatedIcon`, `postSplashScreenTheme`.
- `android/app/src/main/res/drawable-nodpi/splash_icon_foreground.png` (new) and all 11 `android/app/src/main/res/drawable*/splash.png` — `#101318` + colored emblem.
- `android/app/src/main/java/app/furqan/MainActivity.java` — paint decor, status/nav bars, contentView, and WebView `#101318`.
- `android/app/src/main/java/app/furqan/StatusBarTogglePlugin.java` — accept validated `#RRGGBB` `color` and boolean `lightBars` with built-in map fallback.
- `ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732*.png`, `ios/App/App/Base.lproj/LaunchScreen.storyboard`, `ios/App/App/SceneDelegate.swift` — `#101318` + colored emblem.
- `public/icons/logo-splash.png` (new) — transparent colored emblem, precached via existing `icons/**/*`.
- `app/manifest.ts` — `background_color` / `theme_color` `#101318`.
- `public/launch.html` — fallback body `#101318`.
- `app/globals.css` — cover `#101318`; `.fq-launch-cover-logo` 140px colored `background-image: url("/icons/logo-splash.png")`; opacity-only fade + `prefers-reduced-motion`.
- `app/components/reader/ReaderPage.tsx` — static `#fq-launch-cover` markup + parse-time reveal script (comment updated for colored emblem).
- `app/utils/platform.ts`, `app/utils/platform.test.ts` — add `hideNativeSplash()`, include `color`/`lightBars` in `StatusBarToggle` payloads, update/add tests.
- `app/components/reader/LaunchSplashCover.tsx` — null-leaf controller; native lift drops cover synchronously before `hideNativeSplash()`; `!inScope` also hides native splash.
- `app/components/offline/OfflineSetupGate.tsx`, `app/components/offline/OfflineSetupGate.test.tsx` (new) — withhold while `state === "unknown"`, call `hideNativeSplash(true)` when visible.
- `app/components/shell/NativeShellSync.tsx` (new), `app/components/shell/NativeShellSync.test.tsx` (new), `app/[locale]/layout.tsx` — root-level `"chrome"` theme sync, non-reader native splash hide, and 5s safety timer.
- `app/components/SettingsSidebar.tsx` — sync `"chrome"` when opened.
- `e2e/tests/offline-pwa.spec.ts` — tests 1 and 1b (preserved untouched).
- `docs/architecture/COMPONENTS.md`, `docs/architecture/decisions/pwa.md`, `docs/architecture/adr/0065-launch-splash-continuity-cover.md` — documentation updates.

## Constraints

- Quran page routes stay statically generated with no per-user SSR (Non-negotiable invariant) — cover markup is identical bytes for every user.
- `public/launch.html` stays capped at "decide a URL and navigate" (ADR 0042) — no waiting logic there; manifest `id: "/"`, `start_url: "/launch.html"`, and `display: "fullscreen"` untouched.
- `next.config.mjs` `globPublicPatterns`, `middleware.ts`, and `app/sw.ts` (cache names/versions/sentinel) untouched.
- The `fq-pending-jump` script + CSS rule + pager removal stay intact as one mechanism; the cover composes with it, never replaces any leg.
- Bulk precache stays explicit-tap-only (Addendum 2) — the cover must not start, probe, or depend on any download.
- Offline UI stays at `z-50` or below; the cover sits at `z-40` so the gate, sheets, and banners render above it.
- Cover stays static SSR markup, `aria-hidden`, no focus trap, no `<img>` or data URI.
- Ready signal derives only from offline-safe sources (React Query `networkMode: "always"` data + `pageFontsReady`) — never `useSession()` or `navigator.onLine`.
- `SystemBarInsetsHelper` constant-padding invariant (0px Mushaf height shift on Android status-bar toggle) and edge-to-edge `Insets.NONE` consumption untouched.
- Native `color` validated against `^#[0-9A-Fa-f]{6}$`, falling back to the built-in map on absent/invalid input.
- Motion standard: opacity-only, ≤250ms, `ease-out` enter, instant under `prefers-reduced-motion` (`fadeOutDuration: 0` on native + instant class removal on web); no JS animation dependency.
- Native Android/iOS changes require a fresh APK/IPA build (`npx cap sync` + native build) to reach devices.

## What NOT to Do

- Do not add waiting/timing logic to `public/launch.html` or move any launch decision into a React effect (both reintroduce what ADR 0042 removed).
- Do not change `app/manifest.ts` `display` from `"fullscreen"` to `"standalone"` (rejected by owner).
- Do not attempt dynamic per-user-theme OS splash on frame 0 (e.g. `activity-alias` hacks or mid-splash color flashes).
- Do not build the cover on Radix Dialog or any focus-trapping primitive.
- Do not use `<img>` or inline base64 PNG data URI inside `#fq-launch-cover`.
- Do not gate cover removal on neighbour prefetch (Stage A/B lookahead) — only the visible pair.
- Do not satisfy one edition's readiness from another edition's cached data (ADR 0033 isolation).
- Do not add an unconditional SSR font preload for the default edition.
- Do not ship `launchAutoHide: false` without non-reader dismissal (`NativeShellSync`), gate dismissal (`OfflineSetupGate`), and the 5s safety timer.
- Do not drop the `#fq-launch-cover` / `.fq-launch-cover-logo` DOM structure asserted by e2e test 1b.
- Do not revert `SystemBarInsetsHelper` or edge-to-edge inset consumption (`Insets.NONE`).
- Do not memoize or cache the standalone/mobile scope read across rotation/resize.

## Decisions Made

- Cover + speedup-companion (#586): SSR font-preload companion was **skipped entirely** (server cannot know active edition; existing client-side `<link rel=preload>` in `ReaderPager` covers the safe case).
- Scope is standalone mobile/tablet/native only (mirrors `launch.html`), default-hidden + parse-time reveal so plain browser tabs never flash.
- Safety timeout 5000ms (~2× the 3000ms SW navigation race + hydration headroom); `LaunchSplashCover` re-arms after StrictMode dev remount via nullable timer ref.
- Colored Furqan emblem (emerald, gold, white), no text, on `#101318` (app dark chrome, ADR 0083) — owner-confirmed single steady dark splash instead of OS light/dark split.
- System bars always match the surface directly beneath them (`"chrome"` on non-reader routes, navbar visible, and open sheets; `"paper"` in reader focus mode), driven dynamically from web to prevent future APK/web palette drift.
- PWA stays `display: "fullscreen"`: browsers cannot toggle the OS status bar with the navbar or lock height like the Android shell.
- `OfflineSetupGate` withholds rendering while `state === "unknown"` so launches stay behind the steady splash until SW answers, eliminating the unclosable spinner card under no-SW dev builds.
- Sweep (§3b): `platform.test.ts` updated for `color`/`lightBars` + `hideNativeSplash`; e2e tests 1 and 1b preserved; `icons/**/*` (`next.config.mjs:125`) and `icons/*` matcher exclusion (`middleware.ts:22`) already cover `logo-splash.png`.

## Revision History

- 2026-09-07 (#586): implemented initial PWA splash-continuity cover, ADR 0065 promoted to accepted, review fixes folded (wait for `QuranMushafContext.hydrated`, StrictMode safety re-arm, keep-in-sync constraint, e2e 1b latency bound).
- 2026-12-19 (#858): folded smooth native cold-launch splash, colored emblem unification, dynamic system-bar color continuity, and `OfflineSetupGate` unknown-state hold into the body. **#16232F splash canvas and monochrome cream web cover mask superseded by #101318 + colored emblem (`public/icons/logo-splash.png`); `OfflineSetupGate` rendering a blocking spinner while `state === "unknown"` superseded by withholding until SW responds.**
