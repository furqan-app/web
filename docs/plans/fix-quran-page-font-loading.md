---
title: "Fix: Garbled Quran Text on Page Navigation + PWA Precache Bandwidth Throttle"
type: bug
date: 2026-07-18
status: implemented
area: rendering
issue: 833
adr: [0029]
---

# Fix: Garbled Quran Text on Page Navigation + PWA Precache Bandwidth Throttle

## Summary

Three related font-loading issues fixed together. **Issue 1 (shipped):** when the user navigates to a new Quran page pair, the new page's per-page font isn't cached yet. `font-display: block` makes the text invisible for ~3 seconds, then the browser falls back to the system font. Because the Quran page fonts use custom codepoint encoding, the system font renders garbled isolated Arabic letter forms instead of Quran text (reported via screenshot of page 7). The fix is a skeleton loading state in `QuranSafha` — the Quran text area shows shimmer lines until `document.fonts.load()` confirms the font is ready, so garbled text is never visible on any device or connection speed. **Issue 2 (shipped):** the PWA service worker's `precacheAllPages()` downloads all 604 fonts with no delay between iterations, saturating bandwidth and making the first bug worse for PWA-installed users. The fix is a small inter-iteration delay that spaces the precache requests out without affecting the total amount cached. **Issue 3 (remaining):** the skeleton's flex layout was calibrated against pre-`#112` font sizes and layout rules. After `#112` landed — changing tajweed mobile `padding-block-start` to `1em` and adding `fq-safha-center` (center + gap layout for pages 1–2) — the skeleton no longer matches the actual page layout in tajweed mobile mode and on pages 1–2, producing a visible shift when the font loads. Fix: make the skeleton's `justify` and `padding-top` conditional to mirror the real `fq-quran-safha` layout in every mode. **Issue 4 (#833):** On mobile (PWA and Android Capacitor), after swiping forward through many pages and then back several times, pages paint in a fallback system font for a moment before the Quran font appears. There is no skeleton. Forward swipes are unaffected. The bug existed before #825. It was reproduced on the default edition, King Fahd 1405 (QCF V1, mushaf 2). Fix: the page-font registry pins the visible window and evicts by true recency, and `fontReady` requires a registered, loaded face (`isPageFontLoaded`) instead of `document.fonts.check()` alone.

## Root Cause

**Bug 1 (garbled text):**
- `FontFaceInjector` injects `@font-face` rules for the current page pair with `font-display: block`.
- `font-display: block` makes text invisible during font download (~3 s block period), then falls back to the system font.
- System font cannot render the custom `code_v1` codepoints — shows isolated letter forms (garbled characters).
- `ReaderPage` only preloads one font (`p${pageId}.ttf`) via `<link rel="preload">`, and the pair partner's font has no preload by design (ADR 0013: partner font not preloaded to avoid downloading a hidden card in single-page view).
- On client-side navigation (`router.push()`), the new page's font is never in the browser cache → always requires a fresh download → always hits the block window.

**Bug 2 (PWA precache bandwidth, #119 scope):**
- `app/sw.ts`:`precacheAllPages()` fetches all 604 pages + 604 fonts sequentially with no delay.
- Triggered via `START_PRECACHE` from `use-pwa-precache.ts` whenever the app opens in `display-mode: standalone`.
- Continuous back-to-back fetches saturate the network, causing active navigation font downloads to queue behind the precache requests.
- Only affects PWA-installed users, but worsens Bug 1 on those devices.

**Bug 3 (skeleton size mismatch after #112):**
- The skeleton was built to mirror the mobile layout: `justify-between py-[0.5em]`, matching `fq-quran-safha`'s `space-between` + `padding-block: 0.5em`.
- `#112` (commit `f712349`) added `padding-block-start: 1em` to `.fq-quran-safha.fq-tajweed` on mobile only. The skeleton is `absolute inset-0` and ignores the parent's padding — its first bar starts at `0.5em` from top, but the first actual tajweed line now starts at `1em`. The skeleton's visible area is 0.5em taller and 0.5em higher than the real text block.
- `#112` also introduced `fq-safha-center` (added in the surah banner work, referenced by the skeleton for pages 1–2 with `SKELETON_LINE_COUNT_SHORT = 7`). Pages 1–2 use `justify-content: center; gap: 0.55em` — but the skeleton still uses `justify-between`, spreading 7 bars across the full card height, far wider than the centered block of actual lines.
- Desktop spread is unaffected: `fq-quran-safha` on desktop spread uses `flex-start + gap` where the total content height is calibrated to fill the card exactly, so `justify-between` in the skeleton and `flex-start + gap` in the actual content produce mathematically identical line positions. The `padding-block-start: 1em` rule is mobile-only and does not apply on desktop.

**Bug 4 (fallback font after repeated back-swipes, #833):**
1. **Registry evicts in-window faces.** `ensurePageFonts` re-inserts ids to mark them most-recently-used, but `FontFaceInjector.useLruIds` passes its kept list **sorted ascending**, so the registry's eviction order becomes page-number order. Stage B lookahead (`warmPageFonts`) and the memorization far-page prefetch add faces past `MAX_KEPT = 24`. Eviction then deletes the lowest page's face, which on a back-swipe is inside the current window. The injector's key (the sorted kept set) does not change, so the face is never re-added.
2. **`fontReady` treats "no face" as ready.** `QuranSafha` uses `document.fonts.check(fontSpec)`. That returns `true` when no face matches the family, and also for errored faces. The skeleton is skipped and the words paint in the fallback font.

## Decision Tree

**Font readiness gate (per-render in `QuranSafha`):**

| Condition | Initial state | After `useEffect` fires |
|---|---|---|
| Font is already cached (return visit / same pair re-render) | `fontReady = false` → skeleton shown | `isPageFontLoaded(page, edition)` returns `true` → `setFontReady(true)` immediately, skeleton disappears |
| Font is not yet cached (fresh navigation) | `fontReady = false` → skeleton shown | `isPageFontLoaded(page, edition)` returns `false` → `document.fonts.load()` called → resolves when download completes → `setFontReady(true)`, skeleton disappears |
| `page` or `tajweedMode` prop changes | `fontReady` reset to `false` on dependency change → skeleton shown | Same as above for the new font |

**Why `false` as initial state (not `true`):**
Both server and client start at `false`, so server-rendered HTML and the hydrated client agree — no hydration mismatch. For cached fonts, the skeleton is visible only for the tiny gap between React DOM paint and the `useEffect` running (sub-frame on fast devices). This is acceptable.

**Why `document.fonts.load()` (not polling or a timer):**
The Web Fonts API resolves the returned Promise exactly when the font finishes downloading, with no waste and no artificial delay. The synchronous readiness check (`isPageFontLoaded`) handles the cached-font fast path without creating a Promise. It reads the registered face's `status`, because `document.fonts.check()` returns `true` when no face matches the family (#833); colour-glyph editions, whose faces are CSS-declared outside the registry, keep `check()`.

**`font-display: block` pairs correctly with this approach:**
During the block period text is invisible (not garbled) AND the skeleton overlays the hidden text elements, so there is nothing garbled to peek through. The font becomes usable exactly when `document.fonts.load()` resolves — the two signals are synchronized.

**Registry eviction and readiness (#833):**

| Case | Today | Fix |
|---|---|---|
| Registry over 24 faces | Evicts the lowest page number, possibly visible | True recency LRU; never evict ids in the current visible window (pinned) |
| Panel mounts with no registered face | Counted as ready → fallback font | Not ready → skeleton |
| Face (re-)added or finishes loading after mount | Re-check on `loadingdone` only | Also re-check when that face settles (`loadingdone` / `loadingerror`, or the face's `loaded` promise) |
| Face errored | Counted as ready | Not ready; `ensurePageFonts` re-creates an errored face on its next call |
| Colour-glyph (tajweed) editions | CSS faces, not the registry | Unchanged: keep `document.fonts.check()` readiness (adopted-sheet faces may not be enumerable, which would leave the skeleton stuck); no registry change |

**SW throttle decision tree (per `precacheAllPages()` iteration):**

```
for each page id 1..604:
  fetch page HTML if not cached
  fetch font if not cached
  report progress
  await 200ms   ← NEW
```

200ms was chosen as it paces 604 iterations over ~2 minutes total (acceptable for a background offline-install task) while leaving the network free between requests for any active navigation fetch to complete.

**Skeleton calibration decision table (Issue 3):**

Two boolean variables determine the skeleton's flex layout — `page <= 2` and `tajweedMode`:

| Screen | Pages | Mode | Actual `fq-quran-safha` | Skeleton fix |
|--------|-------|------|------------------------|--------------|
| Mobile | 3+ | Regular | `space-between`, `pt-0.5em` | ✓ unchanged |
| Mobile | 3+ | Tajweed | `space-between`, `pt-1em` | `pt-[1em] md:pt-[0.5em]` |
| Mobile | 1-2 | Regular | `justify-center gap-0.55em`, `pt-0.5em` | `justify-center gap-[0.55em]` |
| Mobile | 1-2 | Tajweed | `justify-center gap-0.55em`, `pt-1em` | `justify-center gap-[0.55em] pt-[1em] md:pt-[0.5em]` |
| Desktop spread | 3+ | Regular/Tajweed | `flex-start gap-*`, `pt-0.5em` | ✓ unchanged (calibrated) |
| Desktop spread | 1-2 | Regular/Tajweed | `justify-center gap-0.55em`, `pt-0.5em` | `justify-center gap-[0.55em]` |
| Desktop standalone | any | any | natural content height | out of scope |

Implementation collapses to two conditional variables:
- `skeletonDist = page <= 2 ? 'justify-center gap-[0.55em]' : 'justify-between'`
- `skeletonPt = tajweedMode ? 'pt-[1em] md:pt-[0.5em]' : 'pt-[0.5em]'`

`py-[0.5em]` is replaced by `pb-[0.5em]` (constant bottom) + conditional `pt-*` (top changes for mobile tajweed).
The `md:pt-[0.5em]` override uses standard Tailwind `md:` (min-width: 768px) mobile-first to reset the tajweed mobile override back to `0.5em` at desktop — the same responsive technique as the existing `FONT_V1` class safelist.

## Verified Test Cases

| Scenario | Before fix | After fix |
|---|---|---|
| First visit to page 7 (font not cached) | Text invisible 3 s → garbled Arabic characters | Skeleton shimmer lines shown → correct Quran text appears when font ready |
| Return visit to page 7 (font cached) | Text visible immediately | Skeleton disappears instantly (`isPageFontLoaded` hits the fast path) |
| Navigate to page 7, then page 9 (different font) | Page 9 shows garbled text | Page 9 shows skeleton, then correct text |
| Tajweed mode on, navigate to new page | Garbled text (COLRv1 fallback) | Skeleton shown while COLRv1 font downloads |
| PWA standalone, first open | 604 font requests fire rapidly, congesting bandwidth | 604 font requests spaced 200ms apart; no competition with active page navigation |
| PWA standalone, return open (fonts cached) | SW iterates but `cache.match()` returns hit, no re-fetch | Same — existing idempotent behavior unchanged |

**#833 cases:**
- Repro (e2e production build, Pixel 5 emulation, CDP touch swipes): 30 swipes forward 300→330, then 30 back. Pages 307→300 each painted visible words with no registered face (`check() === true`, face status none) for about 25 frames (~0.4 s). Page 299 was missing from the registry while in the window. Expected after the fix: zero frames with visible words and an unloaded face; the skeleton shows instead.
- Short back-swipes (≤ 24 pages of travel), with or without the SW, throttled or not: no repro today. Must stay clean.
- Forward swipes: unchanged.

## Files to Change

- `app/components/QuranSafha.tsx`
  - Add `fontReady: boolean` state, initialized to `false`.
  - Add `useEffect([page, tajweedMode])` that calls `isPageFontLoaded(page, edition)` for the fast path (`document.fonts.check()` only for colour-glyph editions) and `document.fonts.load()` for the download path, setting `fontReady` when the font is available.
  - In the `.fq-quran-safha` div: render real content always (with `visibility: hidden` when `!fontReady`) and show skeleton as `absolute inset-0` overlay when `!fontReady`.
  - Skeleton: `SKELETON_LINE_COUNT` (15) bars for pages 3+, `SKELETON_LINE_COUNT_SHORT` (7) bars for pages 1–2. Bars use `h-[1em] w-full rounded-sm bg-muted/60 animate-pulse`.
  - **Issue 3 change:** replace static `"absolute inset-0 flex flex-col justify-between py-[0.5em]"` on the skeleton div with dynamic classes using `skeletonDist` and `skeletonPt` (see Skeleton Calibration Decision Table above). Specifically: `skeletonDist = page <= 2 ? 'justify-center gap-[0.55em]' : 'justify-between'` and `skeletonPt = tajweedMode ? 'pt-[1em] md:pt-[0.5em]' : 'pt-[0.5em]'`.

- `app/sw.ts`
  - In `precacheAllPages()`: add `await new Promise((r) => setTimeout(r, 200));` at the end of each loop iteration, after `reportProgress`.

**#833 files:**
- `app/utils/page-font-registry.ts` — `ensurePageFonts` gains the current window as pinned ids (never evicted). It marks requested ids most-recent in caller order without depending on numeric order, re-creates errored faces, and exports a readiness helper (face registered and `status === "loaded"`) for `QuranSafha`.
- `app/components/reader/FontFaceInjector.tsx` — pass the visible window (`baseFontIds`) as pinned ids directly; the base-font `useLruIds` is removed (it stays for tajweed sheets only).
- `app/components/reader/ReaderPager.tsx` — no change: `warmPageFonts` / prefetch never pass `pin`, so they cannot unpin or evict the window.
- `app/components/QuranSafha.tsx` — `fontReady` (lazy initializer and the sync effect) uses `isPageFontLoaded(page, edition)`, which requires a registered face with `status === "loaded"` for registry editions. It re-syncs on `loadingdone` and `loadingerror`.
- Tests (Vitest): `page-font-registry` tests (new file) covering pinning, recency independent of numeric order, and re-creating an errored face; `app/components/QuranSafha.test.tsx` covering a missing face, which must show the skeleton even though its `check` mock returns `true`.
- E2E (Playwright, mobile project): `e2e/tests/reader-font-swipe.spec.ts` — forward 30 / back 30 swipe scenario asserting no visible `.fq-quran-safha` with an unloaded face.
- Known gap: the unlinked `/pages/vertical` route (`VerticalQuranPages`) never registers faces, so under the new rule it shows the skeleton instead of the fallback font. Out of scope.

## Skeleton Width Collapse Fix

During skeleton loading on desktop, the card is `md:w-auto` so its width is driven by intrinsic content width. The skeleton bars use `w-full` (a percentage), which creates a circular dependency with a `w-auto` parent — browsers resolve it to zero, collapsing the card to minimum width. When the font loads and real Arabic text renders, it expands the card to the correct width — causing a layout jump.

`minWidth: calc(var(--fq-word-base) * 14.42)` is NOT the right fix: `14.42` is the worst-case (widest) page, so most pages would show skeleton wider than content, then shrink — the opposite jump.

Correct fix: keep the real content always in the DOM (it provides the correct intrinsic width even when invisible) and use `visibility: hidden` on `.fq-quran-safha` to hide it, while the skeleton is an `absolute inset-0` overlay with `visibility: visible` (CSS visibility can be overridden on a child even when the parent is hidden). Add `relative` to `.fq-quran-safha` so the overlay is positioned within the text area, not the entire `.fq-content` box. This replaces the previous "conditionally render skeleton OR content" pattern with "always render content + conditionally show overlay".

## Constraints

- Do not change `font-display: block` to `swap` — `swap` would immediately show garbled system-font text, which is exactly what the skeleton is designed to prevent. `block` keeps text invisible during download, which is correct to pair with a skeleton overlay strategy.
- Do not add a `<link rel="preload">` for the pair-partner's font. DECISIONS.md (Mushaf Double-Page Spread section, ADR 0013) documents this as intentional: the partner font is not preloaded so that single-page view does not download a font for a `display:none` card. This constraint still holds — the skeleton handles the brief delay instead.
- `document.fonts.load()` must be called from inside a `useEffect`, not at render time or in an SSR context. `document` is undefined on the server.
- The `fontReady` `useEffect` depends on `[page, tajweedMode]` — both are required. Tajweed mode uses a completely different font family (`quran-p${page}-tajweed`) and switching modes while on the same page must re-check the new font.
- The skeleton line count uses two constants: `SKELETON_LINE_COUNT = 15` for pages 3+ and `SKELETON_LINE_COUNT_SHORT = 7` for pages 1–2. Neither is derived from `lineKeys.length`.
- The skeleton must mirror `fq-quran-safha`'s actual flex layout in every mode. The `padding-block-start: 1em` rule for tajweed is mobile-only (inside `@media (max-width: 767px)`) — the skeleton's `md:pt-[0.5em]` override must be present so desktop tajweed stays at `0.5em`.
- Desktop standalone (`VerticalQuranPages`, no `.fq-spread` ancestor) is out of scope — its layout context is natural content-height and fixing the skeleton there is a separate concern.
- The 200ms SW delay applies to every iteration, including those where `cache.match()` returns a hit and no fetch is made. This is acceptable: hit iterations are ~1ms each even with the sleep, and the consistent pacing is simpler than conditional throttling.
- Do not increase the SW delay beyond 300ms — the precache needs to complete in reasonable time (~3 minutes) so it doesn't leave installed users with only a partially-cached set if they close the app.
- Pre-caching tajweed fonts is out of scope per the PWA & Offline constraint in DECISIONS.md (would nearly triple cache size against iOS quota). The SW delay fix applies only to base fonts, which is the current SW behavior.
- ADR 0029: faces are only added or deleted as immutable units; never mutate `@font-face` text.
- Keep the `hasHydrated` lazy-initializer design for `fontReady`. Do not reintroduce a per-font Set, `useSyncExternalStore`, or a layout-effect approach (see the Font System decisions).
- ADR 0034: Stage B lookahead and the visibility scoping of `baseFontIds` stay intact.
- Colour-glyph editions still never enter the registry.

## What NOT to Do

- Do not use `font-display: optional` — it suppresses font loading entirely after the first paint, leaving text permanently invisible on cold loads.
- Do not replace the entire `QuranSafha` card (header + text + footer) with a skeleton — the header and footer use `sura_names.ttf` and `Tajawal`, both of which are globally loaded and always available. Only the `.fq-quran-safha` text area needs the gate.
- Do not replace the real content with the skeleton (`!fontReady ? skeleton : content`) — removing the text from the DOM causes the `md:w-auto` card to collapse to zero width, then jump to the correct width when the font loads. Instead use `visibility: hidden` on `.fq-quran-safha` + an overlay with `visibility: visible`, so the text stays in DOM and provides the correct intrinsic width throughout.
- Do not use a `FontFaceObserver` npm package — the Web Fonts API (`document.fonts.check`/`document.fonts.load`) is available in all modern browsers (Chrome 35+, Firefox 41+, Safari 10+) and adds zero bundle weight.
- Do not add any `prefetch` hints for next-pair fonts — the skeleton approach makes the wait invisible, and preloading additional fonts adds unnecessary bandwidth consumption at page load time.
- Do not `await Promise.all([fontBase, fontTajweed])` — only the active mode's font affects rendering. Check and load only the font family that `getPageFontFamily(page, tajweedMode)` returns.
- Do not use a single `py-[0.5em]` on the skeleton — top padding must be conditional (`pt-[1em]` on mobile tajweed) while bottom stays `pb-[0.5em]` always.
- Do not use `justify-between` for pages 1–2 — those pages use `fq-safha-center` (`justify-center gap-0.55em`) and the skeleton must match or the shift is pronounced.
- Do not use `max-md:pt-[1em]` (`max-width` variant) for the tajweed top padding — use the mobile-first pattern `pt-[1em] md:pt-[0.5em]` instead, which is compatible with all Tailwind v3 versions without requiring the v3.3+ `max-*` variants.
- Do not raise `MAX_KEPT` as the fix; it only moves the threshold.
- Do not rely on `document.fonts.check()` alone for readiness.
- Do not switch to `font-display: swap`/`optional`, and do not hide the bug by making the fallback font transparent.

## Decisions Made

- **Skeleton line count: fixed 15.** Using `lineKeys.length` would require computing `activeLines` before the font check (already done), but adds complexity to the condition path. 15 is a good visual match for full pages (the common case) and the difference on short opening pages is acceptable.
- **SW delay: 200ms.** Balances precache completion time (~2 min total) with meaningful idle windows between requests.
- **No prefetch for next pair.** The skeleton eliminates the user-visible problem; adding prefetch would be a separate performance optimization with its own bandwidth trade-offs. Deferred.
- **Trello #119 expanded** to cover both the skeleton bug and the original "all pages fonts loading" performance issue — they share the same root cause (no loading state + unthrottled precache) and the same plan.
- **Skeleton calibration uses two conditional variables (not CSS classes on the parent).** The skeleton is a JSX-controlled overlay, so conditional Tailwind class strings on it are the natural fit. Using a CSS class on the parent element or a `data-*` attribute was considered but adds indirection for a pure JSX-side layout detail.
- **Desktop spread pages 3+ skeleton is unchanged.** `justify-between` with 15 bars on a calibrated-height card produces the same line positions as `flex-start + gap` (math verified: 15 × 1em + 14 × 0.4em = 20.6em = calibrated page height with `0.5em` padding top/bottom). Changing it would be unnecessary work with no observable benefit.
- **Desktop standalone out of scope.** Its natural-content-height layout makes a position-exact skeleton substantially harder (fallback font metrics differ from Quran font metrics). Deferred as a separate concern.
- Pinning plus true recency (rather than a bigger cap) keeps memory bounded and guarantees the visible window. This was agreed with the user.
- A missing or errored face shows the skeleton. A brief skeleton is acceptable; a garbled glyph is not.

## Revision History
- 2026-12-14 (#833): folded the "garbled fallback font after repeated back-swipes" addendum. **Supersedes `document.fonts.check()` as the `fontReady` signal** for registry editions with `isPageFontLoaded` (registered + `loaded`), and **supersedes the injector's sorted-LRU registry recency** with pinned-window, true-recency eviction.
