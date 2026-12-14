---
title: "Reader Integration: Memorization Toolbar Trigger, Hint Button & End-to-End Flow"
type: feature
date: 2026-12-03
status: implemented
area: recitation
issue: 649
adr: [0021, 0028, 0079, 0080]
---

# Reader Integration: Memorization Toolbar Trigger, Hint Button & End-to-End Flow

## Summary

Wire `#647`'s on-device `useRecitationTracker` hook and `#648`'s `createMemorizationDomController` into an end-to-end Memorization Mode experience inside the Quran reader: `MemorizationContext` (`MemorizationProvider`) + `MemorizationFollow` (`commitTo` auto-advance), a redesigned compact `RecitationPlayerBar` with a smaller Play button and clean Listen vs Memorize mode separation (`MemorizationControlsBar` + one-time `MemorizationConsentDialog` with `CC BY 4.0` attribution and minimal `%` download progress), dual-mode Hint (error-unblock + silent next-word peek), hidden-word `MarkModal` click/long-press gating, Settings cache management (`OfflineMemorizationSection`), full ar/en i18n keys, and Android/iOS Capacitor microphone permissions.

## Approach

### State & Lifecycle (`app/contexts/MemorizationContext.tsx`, `app/[locale]/layout.tsx`, `app/components/reader/MemorizationFollow.tsx`, `app/components/reader/ReaderPager.tsx`, `app/lib/recitation-tracker/sound-cues.ts`)
- Mount `MemorizationProvider` once in `app/[locale]/layout.tsx` inside `RecitationProvider` and `QueryProvider`.
- Owns the single `useRecitationTracker({ hasWord, confirmWordBeforeReveal: true, strictness })` hook and single `createMemorizationDomController()` instance (sole owner of `data-fq-memorization` and `data-fq-memorization-hide`), alongside persisted memorization strictness (`"easy"` default, `"medium"`, `"strict"` via `localStorage`) switchable instantaneously mid-session without restarting the microphone.
- Activates DOM masking strictly while `status === "listening"` with live Show/Hide text toggle (`hideWords` defaulting to `true`, resetting to `true` on `"idle"`). Model download, warmup, and error states never trap the user on a masked page; deactivates cleanly on `stop()`, `error`, or unmount, and auto-calls `stop()` whenever `!isOnReaderRoute` or after `20s` of adaptive noise-floor silence (`DEFAULT_SILENCE_AUTO_STOP_MS`).
- Plays synthesized Web Audio two-tone start/stop chimes (`sound-cues.ts`, zero external assets) strictly on real `"listening"` enter/exit transitions, primed synchronously inside the user tap gesture (`primeMemorizationCueAudio()`).
- Enforces bidirectional mutual exclusion with QDC audio playback: starting Memorization stops QDC audio (`useRecitationTracker.start()`), and QDC audio starting from any surface (`MarkModal`, `PlansWidget`, `RecitationPlayerBar`, `OfflineRecitationSheet`) automatically stops any active Memorization session (`useRecitationTracker` effect).
- Uses trailing-word confirmation (`confirmWordBeforeReveal: true` + `650ms` post-speech flush timer) so an active recited word is held back during suspected errors and highlighted in emerald green (`.fq-word-current`) as the user recites, advancing/clearing cleanly on subsequent words and promoting unresolved suspected mistakes after quiet.
- `MemorizationFollow` (`app/components/reader/MemorizationFollow.tsx`, null-rendering leaf mounted inside `ReaderPager.tsx` alongside `RecitationFollow`) reuses `decideRecitationFollow` to jump on initial lock to whichever surah/page the reciter starts on, then follows strictly on sequential rollover (`trackedPage === maxVisiblePage + 1`, `commitTo`, ADR 0028) and retries automatically if a turn is dropped mid drag/commit.
- Enforces active-page word bounds locking once anchored (`getActivePanelWordBounds` in `MemorizationContext` -> `RevealGate({ getActiveWordBounds })` -> `MemorizationFollow`): initial start is unconstrained until the engine anchors inside the visible page's bounds, after which any off-page tracker/checker updates (including mutashabihat or verses from another surah/page) are ignored until the reciter finishes the current visible page(s) and continues sequentially across the page boundary, and stale behind-frontier errors never rewind revealed words.

### Redesigned Unified `RecitationPlayerBar` & Sub-Components (`app/components/RecitationPlayerBar.tsx`, `app/components/recitation/MemorizationControlsBar.tsx`, `app/components/recitation/MemorizationConsentDialog.tsx`, `app/globals.css`)
- **Smaller Play Button & Slimmer Chrome:** Shrink `.fq-recitation-play` to `28px` on mobile (`size-7`) and `32px` on tablet/desktop rail (`size-8` / `32px` in rail) with proportionally scaled inner icon and progress ring so it no longer dominates mobile screens.
- **Idle Mode (`recitation.status === "idle" && memorization.status === "idle"`):**
  - Mobile (`<768px`): collapses from 2 stacked rows into 1 compact row (~48–54px tall, preserving `desktop-recitation-rail-heights.spec.ts` `<= 84px` height and `verseKeyCount === 0` invariants) showing compact Reciter picker + distinct Listen button (`استمع` / `Listen` matching `recitation-lifecycle.spec.ts`) + distinct Memorize button (`Mic` icon) + Settings gear, omitting disabled Prev/Next transport controls while idle.
  - Tablet (`768–1366px`): preserves the single horizontal row (`h <= 60px`) with `.fq-recitation-info`, `.fq-rail-transport` (Listen + Memorize pair), and `.fq-rail-utils` (Settings) in the exact non-overlapping horizontal order asserted by `desktop-recitation-rail-heights.spec.ts`.
  - Desktop 56px vertical rail (`>=1367px`): preserves `.fq-rail-lead` (Reciter icon), `.fq-rail-transport` (compact `32px` Listen + centered `32px` Memorize trigger), and `.fq-rail-utils` (Settings) with zero vertical collision across short windows (ADR 0079).
- **Audio Listening Mode (`recitation.status !== "idle"`):** Renders compact Play/Pause, Prev/Next ayah & word, Repeat, Speed (`data-testid="recitation-speed-button"`), Stop, and Settings — deliberately hiding the Memorize/Mic trigger while audio recitation is active.
- **Memorization Active Mode (`memorization.status !== "idle"`):** Replaces playback controls completely inside the same `.fq-recitation-bar` footprint via `MemorizationControlsBar` (zero audio buttons visible; toggles with mobile/tablet overlay `overlayVisible` while `listening`, and stays pinned visible only during `downloading`, `warming-up`, and `error` so progress, preparing status, and retry/dismiss actions remain reachable — #829):
  - `downloading`: minimal inline status (`{percent}%`), `<span>` `.fq-mem-download-progress` track (top horizontal bar `<1367px`, inner-edge vertical bar + circular `.fq-mem-rail-progress-ring` on `>=1367px` desktop rail), and Cancel button.
  - `warming-up`: minimal inline status (`Preparing...` / `جاري التجهيز...`) and Cancel button.
  - `listening`: dot-only live mic indicator while clear (`sr-only` label for screen readers, explicit localized text only when `blockedError !== null`), dual-mode Hint button (rendered while `hideWords === true`), Show/Hide toggle button (`Eye`/`EyeOff`), Stop button, and one-tap live strictness cycle toggle (`easy` / `medium` / `strict`) in `.fq-rail-utils` (collapses cleanly to a 28px icon button on desktop rail).
  - `error`: clear localized error mapped across all 6 `TrackerErrorCode`s (`mic-denied`, `mic-unavailable`, `insecure-context`, `offline-model-missing`, `model-load-failed`, `inference-failed`) with Retry and Dismiss controls while keeping text unmasked.
  - Desktop 56px vertical rail (`>=1367px`): aligns status/mic icon in `.fq-rail-lead`, Hint (when hiding) + Show/Hide + Stop (or Cancel) centered in `.fq-rail-transport`, and balanced `.fq-rail-utils` without collisions.
- **First-Time Opt-In Consent Dialog (`MemorizationConsentDialog`):** Opens on Memorize tap only when `!isModelCached`. Explains the one-time ~25 MB on-device download for offline tracking, includes a concise AI accuracy & scope disclaimer (`memorization.aiDisclaimer`: word recall only, may occasionally err, does not detect tajweed or tashkeel/diacritics errors, and does not replace a qualified teacher) plus mandatory `CC BY 4.0` attribution for `@tilawa/core` (`Tilawa` / `https://tilawa.dev`), bordered Cancel + Download button (`<Download />` icon + `"تنزيل"` / `"Download"`), and invokes `start()` + `primeMemorizationCueAudio()` synchronously inside the confirm click handler so iOS Safari `prepareMicrophone()` runs inside the user gesture. Subsequent sessions start directly in one tap.

### Dual-Mode Hint, Zero-Gap Reveal & Deadlock-Free Rewind (`app/lib/recitation-tracker/gate.ts`, `app/lib/recitation-tracker/dom-controller.ts`, `app/hooks/use-recitation-tracker.ts`, `app/components/QuranWord.tsx`)
- `RevealGate` anchors `skipped_passage` on the exact first unrevealed word (checking `hasWord(revealedUpTo.word + 1)` before targeting the next ayah), bridges `spanStart` from `prevRevealed` on both `commitReveal()` and `revealHint()` (blocked and unblocked paths), and prunes stale `suspectedErrors` up to the resumed position so zero blank holes ever appear before any revealed, hinted, or red word.
- While blocked on `skipped_passage`, rewinding 1–2 ayahs moves the emerald cursor across already-visible words and clears cleanly traversed `markedErrors` (`CLEAN_RETRY_MAX_COST = 0.35`, matching `@tilawa/core`'s `MISFIT_MAX_COST`), and a clean-PER re-lock within 1–2 words past `blockedError.ref` after a rewind or lock break unblocks cleanly without deadlocking.
- Extend `RevealGate.revealHint(fallbackNextRef?: WordRef)` and `useRecitationTracker.revealHint(fallbackNextRef?)`: when `blockedError !== null`, resolves the active error as a hint; when `blockedError === null` and `fallbackNextRef` is provided, advances `revealedUpTo` and emits a bridged `reveal` event with `hinted: true` for that next word.
- `MemorizationContext.revealHint()` finds `fallbackNextRef` by scanning the visible active `.fq-reader-panel` (`.fq-qword[data-fq-word]`) for the first unrevealed word element after the latest revealed position (or the first word on the active page if nothing is revealed yet).
- In `app/components/QuranWord.tsx`, add a lightweight DOM check inside desktop `onClick` and overlay `onTouchStart` long-press callback (zero React context or state — ADR 0021): when `e.currentTarget.closest('[data-fq-memorization="active"][data-fq-memorization-hide="true"]')` matches and the element lacks `fq-word-revealed`, `fq-word-hinted`, and `fq-word-error`, suppress `MarkModal` opening while allowing marking when Show mode (`!hideWords`) is active or on already-revealed words.

### Settings Offline Model Management & Native Capacitor Permissions (`app/components/offline/OfflineMemorizationSection.tsx`, `app/components/SettingsSidebar.tsx`, `android/app/src/main/AndroidManifest.xml`, `ios/App/App/Info.plist`)
- Add `OfflineMemorizationSection` inside `SettingsSidebar` under "Device & Recitation" displaying the 3-level strictness compact recessed segmented control (`سهل` / `متوسط` / `متشدد`, defaulting to `easy`) with localized descriptions, a compact Clear model button opposite title/cached status (`clearCache()`, disabled during active sessions or when uncached), and full-width `CC BY 4.0` `@tilawa/core` attribution link underneath.
- Native Capacitor Android: verified `BridgeWebChromeClient.onPermissionRequest` (`node_modules/@capacitor/android/.../BridgeWebChromeClient.java`) handles `AUDIO_CAPTURE` automatically and launches runtime permission prompts for **both** `Manifest.permission.MODIFY_AUDIO_SETTINGS` and `Manifest.permission.RECORD_AUDIO`. Declare `android.permission.RECORD_AUDIO`, `android.permission.MODIFY_AUDIO_SETTINGS`, and `<uses-feature android:name="android.hardware.microphone" android:required="false" />` in `android/app/src/main/AndroidManifest.xml` so WebView mic capture works on Android builds without locking out devices lacking microphones.
- Native Capacitor iOS: declare `NSMicrophoneUsageDescription` in `ios/App/App/Info.plist`.

### i18n & UI/UX Verification (`messages/ar.json`, `messages/en.json`, `docs/design/design-principles.md`, `docs/standards/styling.md`)
- Add complete `"memorization"` namespace keys in `messages/ar.json` and `messages/en.json` (triggers, compact progress via `useNextIntlTranslations("memorization")`, consent dialog, `CC BY 4.0` attribution, all 6 `TrackerErrorCode` messages, Hint/Stop/Cancel/Retry, Settings row).
- UI/UX checks: semantic tokens only (`--primary`, `--destructive`, `--warning`, `--muted-foreground`, `--chrome`, `--border`), zero hardcoded hex colors, `>= 44px` hit areas or clean touch separation on compact mobile bar, logical RTL/LTR spacing, `motion-reduce:animate-none` on live mic indicator, and minimal hairline progress bar.

## Decision Tree / Algorithm

### Unified Bar Mode & Breakpoint Matrix

| Mode | Mobile (`<768px`) | Tablet (`768–1366px`) | Desktop Rail (`>=1367px`, 56px right column) |
| --- | --- | --- | --- |
| `idle` (`recitation === "idle" && mem === "idle"`) | 1 compact row (`<=54px`): Reciter + Listen (`28px`) + Memorize + Settings (no disabled transport arrows, `verseKeyCount === 0`) | 1 row (`<=60px`): `.fq-recitation-info` + `.fq-rail-transport` (Listen + Memorize) + `.fq-rail-utils` (Settings) | 3 vertical zones: `.fq-rail-lead` (Reciter) + `.fq-rail-transport` (Listen `32px` + Memorize trigger) + `.fq-rail-utils` (Settings) |
| `audio` (`recitation !== "idle"`) | Compact 2-row or slim bar with Play/Pause (`28px`), Prev/Next ayah & word, Repeat, Speed (`recitation-speed-button`), Stop, Settings (Memorize hidden) | 1 horizontal row with info, Play/Pause (`32px`) + transport + Speed, Stop + Settings (Memorize hidden) | 3 vertical rail zones with `32px` Play/Pause, transport, Speed, Stop, Settings (Memorize hidden) |
| `memorization` (`mem !== "idle"`) | Dedicated 1-row `MemorizationControlsBar` (audio controls hidden; toggles with overlay while `listening`, pinned visible during `downloading`/`warming-up`/`error`): `%` + top hairline / dot-only listening status, Hint (when hiding), Show/Hide toggle, Stop / Cancel / Retry | Dedicated 1-row `MemorizationControlsBar` (audio controls hidden): status/progress + Hint (when hiding) + Show/Hide + Stop / Cancel / Retry | 3 vertical rail zones in `MemorizationControlsBar`: lead (status/`%` ring icon), center (Hint when hiding + Show/Hide + Stop or Cancel), utils balanced + inner vertical progress track |

### Memorization Action & State Transitions

| Trigger / Input | Condition | Resulting State & Side Effect |
| --- | --- | --- |
| Click Memorize trigger | `isModelCached === true` | Invoke `primeMemorizationCueAudio()` + `start()` directly in click handler; transition to `warming-up` -> `listening` and apply `data-fq-memorization="active"` + `data-fq-memorization-hide="true"` |
| Click Memorize trigger | `isModelCached === false` | Open `MemorizationConsentDialog`; page remains unmasked until Download is confirmed |
| Confirm Consent Dialog | User taps Download | Call `primeMemorizationCueAudio()` + `start()` synchronously inside tap handler (preserves iOS Safari mic gesture); close dialog; show inline `%` + progress bar/ring + Cancel |
| Start QDC audio anywhere | `memorization.status !== "idle"` | `useRecitationTracker` bidirectional effect stops memorization immediately and clears masking |
| Click Show/Hide toggle | `memorization.status === "listening"` | Toggle `hideWords` (`data-fq-memorization-hide="true"` added/removed); in Show mode Hint hides while `.fq-word-current` green tracking and `.fq-word-error` stay visible |
| Click Hint | `blockedError !== null` | `RevealGate.revealHint()` clears error and reveals blocked word with `.fq-word-hinted` |
| Click Hint | `blockedError === null` | Scan active `.fq-reader-panel` for next unrevealed word ref -> `RevealGate.revealHint(nextRef)` reveals that word as hinted |
| Click / long-press word | `closest('[data-fq-memorization="active"][data-fq-memorization-hide="true"]')` & unrevealed | Block `MarkModal` from opening; already-revealed/hinted/error words (and all words in Show mode) still open `MarkModal` |
| `trackedPage` changes | `status === "listening"` & outside visible window | `MemorizationFollow` (`decideRecitationFollow`) invokes `followTo(trackedPage)` (`commitTo`, ADR 0028) and keeps `prevTrackedPageRef` stale on follow so dropped turns retry |
| Route leaves `/pages/` or `20s` silence | `memorization.status !== "idle"` | Auto-call `stop()`, playing stop chime if exiting `listening`, releasing mic/engine and stripping memorization attributes |
| Tracker `status === "error"` | Any `TrackerErrorCode` | Deactivate DOM masking (never trap user on blank page), display localized message + Retry / Dismiss in `MemorizationControlsBar` |

## Verified Test Cases

1. **Compact unified bar, one-time consent + `CC BY 4.0`, progress, Show/Hide, and Memorization-only transition:** On mobile and desktop reader routes in idle state, `.fq-recitation-bar` shows smaller Play (`28px`/`32px`), separates Listen and Memorize cleanly, hides Memorize during audio playback, and passes `desktop-recitation-rail-heights.spec.ts`. Clicking Memorize while uncached opens `MemorizationConsentDialog` displaying `CC BY 4.0` attribution; confirming invokes `start()`, shows inline `%` + progress + Cancel, and switches to Memorization-only `MemorizationControlsBar` masking the page on `listening` with live Show/Hide toggle.
2. **Dual-mode Hint, strictness profiles, zero-gap reveal, deadlock-free rewind, cursor highlight, and hidden-word `MarkModal` guard:** During `listening`, `tilawa-adapter` sets `minConfidence: 0.42` (`{ confirm: { after: "next-word" }, countSelfCorrections: false }`) so `RevealGate` filters live across 3 strictness levels (`easy` `0.60` default with zero synthetic cost/hold errors, `medium` `0.50` + rising-edge spikes, `strict` `0.42` + tighter spikes / hold marking / suspected promotion), bridges contiguous `spanStart` ranges on reveals and hints so zero blank holes remain, highlights the active word with `.fq-word-current`, marks word-level mistakes and 1–2 omitted words persistently red (`.fq-word-error`) without blocking continued recitation, clears red marks cleanly on retry or rewind (including multi-word chunks and while blocked), and blocks only on 3+ skipped words or skipped ayahs (`skipped_passage`) anchored on the exact first unrevealed word until retried (including near re-locks 1–2 words past the blocked word after rewind/unlock) or bypassed via Hint. Clicking or long-pressing an unrevealed word with `data-fq-memorization-hide="true"` blocks `MarkModal`, whereas revealed words or Show mode (`!hideWords`) open `MarkModal` normally (`RevealGate` / `useRecitationTracker` / `dom-controller` / `MemorizationConsentDialog` unit tests + Playwright E2E).
3. **Auto-advance via `commitTo` with retry, audio cues, silence auto-stop, route/playback stop, Settings cache error handling, and Capacitor permissions:** Page boundary `trackedPage` changes call `followTo` and retry if dropped (`MemorizationContext.test.tsx`); entering/exiting `listening` plays start/stop Web Audio chimes (`sound-cues.test.ts`); `20s` adaptive silence or leaving reader routes or starting QDC audio playback auto-stops the session; Settings clears cached model state and surfaces `role="alert"` on failure (`OfflineMemorizationSection`); `AndroidManifest.xml` declares `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` and `Info.plist` declares `NSMicrophoneUsageDescription`.

## Files to Change

- `app/lib/recitation-tracker/gate.ts`, `dom-controller.ts`, `tilawa-adapter.ts`, `sound-cues.ts`, `types.ts`, `index.ts` & tests — strictness profiles, zero-gap bridging, deadlock-free rewind recovery, sound cues, and unit tests.
- `app/constants/recitation.ts` — shared memorization DOM constants and `TILAWA_ATTRIBUTION_URL`.
- `app/hooks/use-recitation-tracker.ts` & `app/hooks/use-recitation-tracker.test.ts` — accept optional `fallbackNextRef` in `revealHint`, live strictness switching, and tests.
- `app/contexts/MemorizationContext.tsx` & `app/contexts/MemorizationContext.test.tsx` — shared provider owning `useRecitationTracker` + `createMemorizationDomController`, route-exit auto-stop, and next-word DOM lookup.
- `app/components/reader/MemorizationFollow.tsx` — null-rendering leaf calling `followTo(trackedPage)` via `commitTo`.
- `app/components/reader/ReaderPager.tsx` — mount `<MemorizationFollow anchor={pageNumber} isDouble={isDouble} onFollow={followTo} />`.
- `app/components/RecitationPlayerBar.tsx` — slim Play button, compact idle mobile row, Listen vs Memorize separation, delegate to `MemorizationControlsBar` and `MemorizationConsentDialog`.
- `app/components/recitation/MemorizationControlsBar.tsx` & `MemorizationControlsBar.test.tsx` — compact active memorization controls bar (minimal `%` + hairline progress + Cancel, Hint, Show/Hide, Stop, live strictness cycle, localized error + Retry/Dismiss).
- `app/components/recitation/MemorizationConsentDialog.tsx` & `MemorizationConsentDialog.test.tsx` — one-time model download confirmation dialog with AI accuracy disclaimer and `CC BY 4.0` attribution.
- `app/components/offline/OfflineMemorizationSection.tsx` & `OfflineMemorizationSection.test.tsx` — Settings compact segmented strictness selector, cached status, compact model clear button, and `CC BY 4.0` link.
- `app/components/SettingsSidebar.tsx` — render `OfflineMemorizationSection` under Device & Recitation.
- `app/components/QuranWord.tsx` — zero-state DOM guard blocking `MarkModal` open on masked unrevealed words.
- `app/[locale]/layout.tsx` — mount `MemorizationProvider`.
- `app/globals.css` — compact `.fq-recitation-play` dimensions and Memorization rail/bar styling rules.
- `next.config.mjs` — alias `onnxruntime-web/all` -> `./node_modules/onnxruntime-web/dist/ort.all.min.js` so Next 14 production Terser build succeeds cleanly without `ort.all.bundle.min.mjs` `import.meta` syntax errors while retaining external `wasmPaths` runtime loading cached by `app/sw.ts`.
- `messages/ar.json` & `messages/en.json` — `"memorization"` ar/en i18n keys including `aiDisclaimer`.
- `android/app/src/main/AndroidManifest.xml` — add `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and optional `hardware.microphone` feature.
- `ios/App/App/Info.plist` — add `NSMicrophoneUsageDescription`.
- `e2e/tests/memorization-integration.spec.ts` & `e2e/tests/memorization-mode-ui.spec.ts` — Playwright E2E tests covering bar layout, consent + attribution, Settings cache row, masked click guard, and desktop rail / mobile integrity.
- `docs/architecture/COMPONENTS.md` & `docs/architecture/decisions/recitation.md` — update component inventory and active memorization UI decisions on implementation.

## Constraints

- **ADR 0021**: zero React state or context subscriptions inside `QuranSafha`, `QuranLine`, or `QuranWord`; click gating reads live DOM attributes/classes only.
- **ADR 0028**: auto-advance across page boundaries goes through `MemorizationFollow` -> `followTo` (`commitTo`) only — never `router.push` or `usePathname()`.
- **ADR 0079**: desktop `>=1367px` preserves the 56px vertical right rail with non-colliding `.fq-rail-lead` / `.fq-rail-transport` / `.fq-rail-utils` zones across all viewport heights.
- **ADR 0080**: lazy `@tilawa/core/web` loading triggered synchronously inside the user tap gesture (for iOS Safari `prepareMicrophone()`) plus `CC BY 4.0` attribution in UI.
- **Capacitor Android WebView**: `BridgeWebChromeClient.onPermissionRequest` requests both `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` together — both must be present in `AndroidManifest.xml`.
- **Regression Contracts**: preserve `e2e/tests/desktop-recitation-rail-heights.spec.ts` (`<= 84px` mobile, `<= 60px` tablet, 56px rail, `verseKeyCount === 0` idle) and `e2e/tests/recitation-lifecycle.spec.ts` (`"استمع"` accessible button name, `data-testid="recitation-speed-button"`).

## What NOT to Do

- Do NOT auto-download the ~25 MB model silently on first tap without showing `MemorizationConsentDialog`.
- Do NOT keep the microphone open or page masked after navigating off `/pages/` or when an error occurs.
- Do NOT subscribe `ReaderPager` or `QuranWord` to `MemorizationContext`.
- Do NOT set `android:required="true"` on `android.hardware.microphone` or omit `MODIFY_AUDIO_SETTINGS` from `AndroidManifest.xml`.
- Do NOT override `MainActivity.java`'s `WebChromeClient` when Capacitor's built-in `BridgeWebChromeClient` already handles `AUDIO_CAPTURE` permission forwarding.
- Do NOT add a standalone test page or alter existing QDC audio playback behavior.

## Decisions Made

- Unified Listen and Memorize triggers inside `RecitationPlayerBar` with a smaller Play button (`28px` mobile / `32px` tablet+rail), single-row compact idle mobile layout, and full mode swap to `MemorizationControlsBar` when memorizing.
- Gated first-time download behind `MemorizationConsentDialog` (`CC BY 4.0` attribution) with minimal inline `%` + `2px` hairline progress and Settings model cache clearing (`OfflineMemorizationSection`).
- Dual-mode Hint (error-unblock + silent next-word peek via `RevealGate.revealHint(fallbackNextRef?)`) paired with blocking `MarkModal` opens on still-masked words in `QuranWord`.
- Verified Android (`BridgeWebChromeClient.java` + `AndroidManifest.xml`) and iOS (`Info.plist`) Capacitor native permission requirements upfront.
- Step 3b sweep findings: checked `RecitationPlayerBar.tsx`, `RecitationFollow.tsx`, `ReaderPager.tsx`, `SettingsSidebar.tsx`, `app/[locale]/layout.tsx`, `app/globals.css`, `app/hooks/use-recitation-tracker.ts`, `app/lib/recitation-tracker/gate.ts`, `e2e/tests/desktop-recitation-rail-heights.spec.ts`, and `e2e/tests/recitation-lifecycle.spec.ts`.
- Step 4 ADR check: no new ADR required — extends ADR 0021, ADR 0028, ADR 0079, and ADR 0080 (updated in `docs/architecture/decisions/recitation.md` and `docs/architecture/COMPONENTS.md` during `/start-fq-task`).

## Revision History

- **2026-12-03:** Folded zero-gap reveal & deadlock-free rewind recovery fixes (`detectGap` mid-ayah anchor, bridged `revealHint` spans, near re-lock unblocking, blocked-rewind red-word clearing with `0.35` cost ceiling) and compact UI refinements + AI accuracy disclaimer in `MemorizationConsentDialog`. **Superseded** original single-threshold `0.6` statement in Verified Test Case 2 with live 3-level strictness profiles (`easy`/`medium`/`strict`, adapter floor `0.42`).
- **2026-12-13 (#829):** **Superseded** the rule pinning `RecitationPlayerBar` visible during all active memorization states on mobile/tablet overlays. While `memorizationStatus === "listening"`, the bar now toggles with `NavOverlayContext.overlayVisible` (matching audio mode and `Nav`); `downloading`, `warming-up`, and `error` remain pinned visible. Desktop `>=1367px` vertical rail is unchanged. Covered by `app/components/RecitationPlayerBar.test.tsx`.
