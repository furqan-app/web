# ADR 0029: Immutable page font registration via the FontFace API

**Date:** 2026-07-25
**Status:** Accepted

## Context

The reader loads one font per Mushaf page (604 total), so fonts must be registered
incrementally as the persistent pager's window moves (ADR 0028). Browsers discard and
re-parse a `<style>` element's entire stylesheet whenever its text content changes —
including `appendChild(textNode)` — and every `@font-face` in the re-parsed sheet becomes a
**new `FontFace` object starting in `unloaded` status**, even if the same rule was loaded a
moment ago. With `font-display: block` (load-bearing per the Font System decision), text
rendered in a face that just reset paints invisible until the face re-resolves. Any
CSS-injection scheme that ever rewrites a live sheet therefore un-loads the fonts currently
on screen.

## Options Considered

**Option A — FontFace API registry**
Register base page fonts imperatively (`new FontFace` → `document.fonts.add` → `load`);
never touch a face after creation; evict via `document.fonts.delete(face)` per face.

**Option B — One immutable `<style>` element per page id**
Keep CSS `@font-face`, but mount a separate keyed `<style>` per page and never modify an
element after mount (React only mounts/unmounts siblings; sibling mounts don't re-parse
existing sheets).

**Option C — Readiness gating around commits**
Keep the mutating injectors and gate pager commits on font readiness signals. Ruled out
empirically: 24 logged attempts (see `docs/plans/reader-persistent-pager.md`) failed because
readiness is not monotonic — the commit itself triggers the rewrite that resets it.

## Decision

Option A for base page fonts (shared registry `app/utils/page-font-registry.ts`, used by
both the mobile path and `FontFaceInjector`), with Option B retained only for tajweed —
`@font-palette-values` has no FontFace-API equivalent, so tajweed rules live in per-page-id
keyed `<style>` elements whose content never changes after mount. `/fonts/**` is served
with `Cache-Control: immutable` (the paths are versioned) so even an accidental face
recreation costs no revalidation round-trip.

## Consequences

- **+** A loaded font can never become unloaded by loading another — the class of
  swipe-commit blank/flicker bugs is structurally impossible, not just mitigated.
- **+** `document.fonts.check()` becomes genuinely monotonic per page, so `QuranSafha`'s
  `fontReady`/skeleton contract works unmodified and the skeleton finally shows in the
  truly-not-loaded case instead of a stale-true blank.
- **+** LRU eviction is surgical (`delete` one face) instead of a whole-sheet rewrite.
- **-** Base page fonts no longer exist as CSS rules anywhere — debugging font state means
  inspecting `document.fonts`, not the Elements panel.
- **-** Font registration is client-effect-only (no SSR `@font-face`); first fetch of the
  entry page's font still relies on the `<link rel="preload">` in pager markup. (This was
  already true on the pager branch — nothing regressed, but it is now the contract.)
- **-** Two registration mechanisms coexist (registry for base, keyed styles for tajweed)
  because of the `@font-palette-values` limitation.

## The invariant

**Never mutate the text of a live stylesheet that contains `@font-face` rules the user can
currently see.** Add capability by adding new immutable units (a `FontFace` object, a new
`<style>` element); remove capability by removing whole units.

## Addendum: the registry must only be given genuinely-visible ids

**Date:** 2026-07-25 (fourth session)

**Problem found.** ADR 0013's double-page-spread design relies on `@font-face` being a
*lazy* CSS declaration: both pair members' font rules are always inlined, but browsers only
fetch a font when a rendered (non-`display:none`) glyph needs it — so the hidden partner
page's font costs nothing on mobile/forced-single/single-view sessions. `ensurePageFonts`
breaks that assumption: it calls `face.load()` explicitly, which is *eager* and fetches
regardless of whether the page is ever rendered. `ReaderPager`'s `allPageIds` (fed to
`FontFaceInjector`) is always pair-expanded per ADR 0013, so once `FontFaceInjector` started
rendering unconditionally (fixing tajweed-on-mobile, same session as the main fix above),
its base-font effect also started eagerly downloading the invisible spread partner's font on
every single-page-view session — up to 3 extra ~28 KB fonts per swipe, worse on slow 4G.

**Fix.** The registry (eager path) and the tajweed keyed `<style>` elements (still CSS-lazy,
unaffected) now take separate id lists: `ReaderPager` computes `baseFontIds` — `allPageIds`
when `isDouble` (`view === "double" && isLgUp`, both facing pages genuinely visible), else
just `[pageNumber, nextAnchor, prevAnchor]` (no partner) — and passes it to
`FontFaceInjector` alongside the unchanged pair-expanded `pageIds` (which still drives the
tajweed keyed-style LRU, safe to over-list since it's CSS-declarative). `isDouble`, not
`isLgUp` alone, is the correct condition: the partner page is CSS-hidden whenever
`view !== "double"`, which includes desktop/tablet at `≥1024px` with the toggle manually set
to `"single"` — `isLgUp` alone would still eagerly over-fetch for that case.

**Consequence.** Any future eager-registration mechanism (i.e. anything that calls
`.load()` rather than relying on CSS declaration) must be scoped to ids that are actually
rendered, not just "in the window" — the window and the visible set are not the same thing
once double-view pairing is involved.

## Addendum: Option B's "sibling mounts don't re-parse existing sheets" claim was false

**Date:** 2026-08-23
**Issue:** [#374](https://github.com/furqan-app/web/issues/374) (part of #371)

**Problem found.** This ADR's Decision section claimed Option B (one immutable `<style>`
element per tajweed page id) was safe because "React only mounts/unmounts siblings; sibling
mounts don't re-parse existing sheets." That claim was never actually verified against a real
browser — it was reasoned from the general principle that *removing* an unrelated sheet is
safe (which Option A's design correctly relies on), extended by assumption to *mounting* a new
sibling `<style>` element too. Live `document.fonts` status polling against the real running
app, across real page turns (not a synthetic test), showed the assumption was wrong: mounting
**any** new `<style>` element with an `@font-face` rule resets **every** already-loaded
CSS-connected `FontFace` in the document to `unloaded`, regardless of which sheet or element it
came from. This was the exact "structurally impossible" class of bug this ADR exists to
prevent — present in production, on every tajweed page turn, undetected because the reload
completes fast enough (fonts are `Cache-Control: immutable`) not to have been reported as a
visible symptom, and because Addendum 8's swipe-flicker investigation attributed the reported
flicker entirely to hover-filter cost, not to this.

**Fix.** `FontFaceInjector`'s tajweed path no longer uses Option B's `<style>`-per-id DOM
mounting. It now creates one `CSSStyleSheet` **per** page id (never shared across ids), gives
each sheet its content exactly once via `replaceSync()` at creation — safe, since a brand-new
sheet has no prior loaded face to reset — and adopts it via `document.adoptedStyleSheets.push()`
as the id enters the LRU window. Confirmed live: this causes **zero** resets on insertion,
strictly better than both the original `<style>`-per-id design and a shared-sheet
`insertRule`/`deleteRule` variant tested and rejected in the same session (confirmed to reset
every face in the shared sheet on both insert and remove). Eviction past the LRU cap still
resets every other adopted sheet — same category of behavior this ADR already accepted for
Option A's registry eviction, not a new regression. See ADR 0023 Addendum 9 and
`docs/plans/tajweed-stylesheet-hover-suppression.md` for the full investigation and
verification data.

**What NOT to do:** do not restore Option B's `<style>`-per-id DOM mounting for tajweed. Do not
assume any claim in this ADR about browser stylesheet-mutation behavior holds without live
`document.fonts` verification — this session's finding is exactly why that assumption failed
silently for over a month.

## Addendum: eviction must follow true recency and never drop the visible window (#833)

The registry's "re-insert to mark most-recently-used" only works if callers pass ids in recency
order. `FontFaceInjector` passed its kept window **sorted ascending**, so the Map's insertion
order became page-number order. Once the Stage B lookahead and memorization far-page prefetch
pushed the registry past `MAX_KEPT`, eviction deleted the **lowest-numbered** face — on a
back-swipe after reading more than 24 pages forward, that is a page inside the current window.
The injector's own kept set did not change, so the face was never re-added. Reproduced on an e2e
production build (Pixel 5 emulation, King Fahd 1405): 30 swipes forward then 30 back left pages
307→300 painting with no registered face for ~0.4 s each.

`QuranSafha` then showed the fallback font instead of the skeleton because
`document.fonts.check(spec)` returns `true` when **no** face matches the family (and for errored
faces) — "nothing to load" is not "loaded".

**Decision:** the registry evicts by true recency (the ids the caller is currently asking for are
most-recent regardless of numeric order) and never evicts an id in the caller's current visible
window (pinned). `fontReady` counts a page ready only when a face for its family is registered and
`loaded`; a missing or errored face shows the skeleton, and an errored face is re-created on the
next `ensurePageFonts` call (`isPageFontLoaded`). Colour-glyph editions never enter the registry,
so they keep the `check()` signal. Faces are still only added/deleted as immutable units — this addendum
does not relax the invariant above.

**What NOT to do:** do not rely on `document.fonts.check()` alone as a readiness signal; do not
sort ids before handing them to the registry; do not raise `MAX_KEPT` as the fix — it only moves
the threshold.
