import type { MushafEdition } from "@/app/utils/mushaf-editions";

// Immutable FontFace registry for Quran page fonts (ADR 0029). A live
// stylesheet's text can never be rewritten once it contains @font-face rules the
// user can see — any mutation re-parses the whole sheet and resets every face in
// it to `unloaded`, blanking currently-visible text under `font-display: block`.
// `ensurePageFonts` is therefore the only way page fonts enter/leave
// `document.fonts`: a face, once created via `new FontFace` -> `add` -> `load`,
// is never touched again; eviction removes the whole face via `delete`, never a
// text rewrite. Shared by the mobile path (ReaderPager) and the desktop/tablet
// path (FontFaceInjector) so both draw from one LRU-capped set.
//
// Keyed by edition AND page: a page number alone is not unique across mushaf
// editions, since each edition ships its own font file per page (ADR 0033).
// Colour-glyph editions do not come through here at all — they need CSS
// `@font-palette-values`, which has no FontFace-API equivalent, so
// FontFaceInjector renders them as keyed `<style>` elements instead.
const MAX_KEPT = 24;

const registry = new Map<string, FontFace>();

// Keys of the current visible window. Never evicted: Stage B lookahead and the
// memorization far-page prefetch add faces on top of the window, and evicting
// the oldest entry must never drop a page the reader is looking at (#833).
let pinnedKeys = new Set<string>();

const keyOf = (mushafId: number, page: number) => `${mushafId}:${page}`;

// `pin: true` marks `ids` as the current visible window, replacing the previous
// pinned set — only the window owner (FontFaceInjector) passes it; warm-ahead
// callers leave the pins alone. Ids are touched in the given order, so the last
// id is the most recently used regardless of page number.
export function ensurePageFonts(
  ids: number[],
  edition: MushafEdition,
  { pin = false }: { pin?: boolean } = {},
): void {
  for (const id of ids) {
    const key = keyOf(edition.id, id);
    const existing = registry.get(key);
    if (existing && existing.status !== "error") {
      // Re-insert to mark most-recently-used — Map iteration order is insertion
      // order, so eviction walks from the least recently used end.
      registry.delete(key);
      registry.set(key, existing);
      continue;
    }
    // A face that failed to load (e.g. offline before its font was cached) is
    // replaced with a fresh immutable face rather than retried in place.
    if (existing) {
      registry.delete(key);
      document.fonts.delete(existing);
    }
    const face = new FontFace(
      edition.fontFamily(id),
      `url(${edition.fontUrl(id)})`,
      { display: "block" },
    );
    registry.set(key, face);
    document.fonts.add(face);
    face.load().catch(() => {});
  }

  if (pin) pinnedKeys = new Set(ids.map((id) => keyOf(edition.id, id)));

  for (const key of Array.from(registry.keys())) {
    if (registry.size <= MAX_KEPT) break;
    if (pinnedKeys.has(key)) continue;
    const face = registry.get(key);
    registry.delete(key);
    if (face) document.fonts.delete(face);
  }
}

// True only when this page's face is registered AND finished loading.
// `document.fonts.check()` alone is not a readiness signal: it returns true when
// NO face matches the family (and for errored faces), which let an evicted or
// not-yet-registered page paint in the fallback font with no skeleton (#833).
// Colour-glyph editions never enter the registry (CSS-declared faces), so they
// keep the check() signal.
export function isPageFontLoaded(id: number, edition: MushafEdition): boolean {
  if (edition.usesColorGlyphs) {
    return document.fonts.check(`1px "${edition.fontFamily(id)}"`);
  }
  return registry.get(keyOf(edition.id, id))?.status === "loaded";
}

// Settles once every ALREADY-REGISTERED face for `ids` has finished downloading.
// Read-only on purpose: it registers nothing, so it never becomes a second place
// fonts enter the registry. The pager's Stage B lookahead waits on it before
// warming the page after the visible window — on a saturated link, firing both
// at once makes the nearer page arrive later, not sooner (ADR 0034). Ids with no
// registered face settle immediately, and a face that fails to load resolves
// rather than rejects, so one dead font can never stall lookahead for the rest
// of the session.
//
// Colour-glyph editions never have a registry entry (they load via
// FontFaceInjector's keyed <style> elements, not this registry — see the module
// comment above), so the registry lookup above would resolve instantly for them,
// defeating the point of gating Stage B on Stage A actually finishing (ADR 0034
// Addendum). For those editions, check readiness against the real CSS-declared
// face instead: once a page's <style> is mounted, its @font-face rule is already
// a live entry in document.fonts, so document.fonts.load() against the family
// name reuses that face (idempotent — returns the in-flight/settled load, never
// creates a duplicate) rather than registering anything new.
export function pageFontsReady(ids: number[], edition: MushafEdition): Promise<void> {
  if (edition.usesColorGlyphs) {
    return Promise.all(
      ids.map((id) =>
        document.fonts.load(`1em "${edition.fontFamily(id)}"`).catch(() => {}),
      ),
    ).then(() => undefined);
  }
  return Promise.all(
    ids.map((id) => registry.get(keyOf(edition.id, id))?.loaded.catch(() => {})),
  ).then(() => undefined);
}

// Cache-warms a colour-glyph page's font bytes ahead of it entering the live
// window — the Stage B lookahead's tajweed counterpart to ensurePageFonts.
// Deliberately a plain fetch(), never FontFace/document.fonts: unlike the base
// edition, there is no registry entry to reuse for a colour-glyph page's real
// render — CSS parses its own face when FontFaceInjector's <style> mounts for
// real — so decoding a throwaway FontFace object here would just be wasted CPU
// ahead of that real parse. fetch() only needs to land the bytes in the browser
// cache; the service worker's CacheFirst route for /fonts/v4/colrv1/woff2/
// (app/sw.ts) then serves the later CSS-triggered request from cache instead of
// the network, regardless of what triggered the first request (ADR 0034
// Addendum). warmedIds dedupes across repeated Stage B computations for a target
// that hasn't been reached yet — unbounded, since 604 page ids is a trivial
// upper bound and eviction would only reintroduce the redundant fetch it exists
// to prevent.
const warmedIds = new Set<string>();

export function warmColorGlyphFont(ids: number[], edition: MushafEdition): void {
  for (const id of ids) {
    const key = keyOf(edition.id, id);
    if (warmedIds.has(key)) continue;
    warmedIds.add(key);
    fetch(edition.fontUrl(id)).catch(() => {});
  }
}
