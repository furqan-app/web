import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMushafEdition, TAJWEED_MUSHAF_ID } from "@/app/utils/mushaf-editions";

type Registry = typeof import("@/app/utils/page-font-registry");

class FakeFontFace {
  status: FontFaceLoadStatus = "unloaded";
  loaded = Promise.resolve(this);
  constructor(public family: string) {}
  load() {
    return Promise.resolve(this);
  }
}

const edition = getMushafEdition(2);
let live: Set<FakeFontFace>;
let registry: Registry;

const liveFamilies = () => new Set(Array.from(live, (f) => f.family));
const familyOf = (page: number) => edition.fontFamily(page);

beforeEach(async () => {
  live = new Set();
  vi.stubGlobal("FontFace", FakeFontFace);
  vi.stubGlobal("document", {
    fonts: {
      add: (f: FakeFontFace) => live.add(f),
      delete: (f: FakeFontFace) => live.delete(f),
      check: () => true,
    },
  });
  vi.resetModules();
  registry = await import("@/app/utils/page-font-registry");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("page-font-registry", () => {
  it("never evicts the pinned visible window when warm-ahead faces exceed the cap", () => {
    registry.ensurePageFonts([300, 301, 302], edition, { pin: true });
    for (let p = 400; p < 430; p++) registry.ensurePageFonts([p], edition);

    const families = liveFamilies();
    for (const p of [300, 301, 302]) expect(families.has(familyOf(p))).toBe(true);
    expect(live.size).toBe(24);
  });

  it("evicts by recency, not by page number", () => {
    // Pages registered in descending order: the highest page is the oldest.
    for (let p = 130; p > 106; p--) registry.ensurePageFonts([p], edition);
    expect(live.size).toBe(24);

    registry.ensurePageFonts([1], edition);
    const families = liveFamilies();
    expect(families.has(familyOf(130))).toBe(false);
    expect(families.has(familyOf(107))).toBe(true);
    expect(families.has(familyOf(1))).toBe(true);
  });

  it("re-creates an errored face on the next call instead of keeping it", () => {
    registry.ensurePageFonts([10], edition, { pin: true });
    const [first] = Array.from(live);
    first.status = "error";

    registry.ensurePageFonts([10], edition, { pin: true });
    const [second] = Array.from(live);
    expect(live.size).toBe(1);
    expect(second).not.toBe(first);
  });

  it("reports a page ready only when its face is registered and loaded", () => {
    // check() is true here — a missing face must still not count as ready.
    expect(registry.isPageFontLoaded(5, edition)).toBe(false);

    registry.ensurePageFonts([5], edition, { pin: true });
    expect(registry.isPageFontLoaded(5, edition)).toBe(false);

    const [face] = Array.from(live);
    face.status = "loaded";
    expect(registry.isPageFontLoaded(5, edition)).toBe(true);

    face.status = "error";
    expect(registry.isPageFontLoaded(5, edition)).toBe(false);
  });

  it("keeps the check() signal for colour-glyph editions, which never enter the registry", () => {
    const tajweed = getMushafEdition(TAJWEED_MUSHAF_ID);
    const check = vi.fn().mockReturnValue(false);
    (document.fonts as unknown as { check: typeof check }).check = check;

    expect(registry.isPageFontLoaded(5, tajweed)).toBe(false);
    check.mockReturnValue(true);
    expect(registry.isPageFontLoaded(5, tajweed)).toBe(true);
    expect(check).toHaveBeenCalledWith(`1px "${tajweed.fontFamily(5)}"`);
  });
});
