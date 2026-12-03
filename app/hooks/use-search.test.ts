import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { isSearchQueryValid } from "../constants/search";
import {
  searchChaptersOffline,
  searchVersesOffline,
} from "./use-search";

const PUBLIC_DIR = path.join(process.cwd(), "public");

function readPublicJsonText(url: string): string {
  return fs.readFileSync(path.join(PUBLIC_DIR, url.slice(1)), "utf-8");
}

function makePublicFetchStub(
  fetchCounts: Map<string, number>,
  failOnceUrls = new Set<string>(),
) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    fetchCounts.set(url, (fetchCounts.get(url) ?? 0) + 1);
    if (failOnceUrls.has(url)) {
      failOnceUrls.delete(url);
      return new Response("Service Unavailable", { status: 503 });
    }
    if (!url.startsWith("/quran/")) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(readPublicJsonText(url), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("local-only search", () => {
  const fetchCounts = new Map<string, number>();

  beforeAll(() => {
    vi.stubGlobal("fetch", makePublicFetchStub(fetchCounts));
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("requires 2+ trimmed characters via isSearchQueryValid", () => {
    expect(isSearchQueryValid("")).toBe(false);
    expect(isSearchQueryValid("   ")).toBe(false);
    expect(isSearchQueryValid("ا")).toBe(false);
    expect(isSearchQueryValid("ال")).toBe(true);
  });

  it("normalizes hamza-alif in verse search, deduplicates module fetches, and paginates", async () => {
    const withHamza = await searchVersesOffline("إياك", 10, 0, 2);
    const bareAlif = await searchVersesOffline("اياك", 10, 0, 2);

    expect(withHamza.total).toBeGreaterThan(0);
    expect(withHamza.total).toBe(bareAlif.total);
    expect(withHamza.results.map((r) => r.verse_key)).toEqual(
      bareAlif.results.map((r) => r.verse_key),
    );
    expect(withHamza.results.some((r) => r.verse_key === "1:5")).toBe(true);

    const page1 = await searchVersesOffline("الرحمن", 20, 0, 2);
    const page2 = await searchVersesOffline("الرحمن", 20, 20, 2);
    expect(page1.total).toBe(48);
    expect(page2.total).toBe(48);
    expect(page1.results).toHaveLength(20);
    expect(page2.results).toHaveLength(20);
    expect(page1.results[19].verse_key).not.toBe(page2.results[0].verse_key);

    // search-index, chapters, and mushaf 2 verse-pages are cached across queries.
    expect(fetchCounts.get("/quran/search-index.json")).toBe(1);
    expect(fetchCounts.get("/quran/chapters.json")).toBe(1);
    expect(fetchCounts.get("/quran/verse-pages/2.json")).toBe(1);
  });

  it("resolves edition-specific page numbers and uses versePagesOverride without refetching", async () => {
    const m19Override = JSON.parse(
      readPublicJsonText("/quran/verse-pages/19.json"),
    ) as Record<string, number>;

    const m2 = await searchVersesOffline("اهل الكتاب لا تغلوا", 20, 0, 2);
    const m19 = await searchVersesOffline(
      "اهل الكتاب لا تغلوا",
      20,
      0,
      19,
      m19Override,
    );

    const v2 = m2.results.find((r) => r.verse_key === "5:77");
    const v19 = m19.results.find((r) => r.verse_key === "5:77");
    expect(v2?.page_number).toBe(121);
    expect(v19?.page_number).toBe(120);
    expect(fetchCounts.get("/quran/verse-pages/19.json")).toBeUndefined();
  });

  it("matches chapters by numeric id (Western & Arabic-Indic digits), English, and strict Arabic", async () => {
    const byArabicNum = await searchChaptersOffline("١٨");
    expect(byArabicNum.results[0]?.id).toBe(18);
    expect(byArabicNum.results[0]?.name_simple).toBe("Al-Kahf");

    const byWesternNum = await searchChaptersOffline("114");
    expect(byWesternNum.results[0]?.id).toBe(114);

    const bySimple = await searchChaptersOffline("rahman");
    expect(bySimple.results.some((c) => c.id === 55)).toBe(true);

    // Chapter search preserves strict Arabic matching (hamza is not folded on chapter names).
    const withHamza = await searchChaptersOffline("الأنعام");
    const withoutHamza = await searchChaptersOffline("الانعام");
    expect(withHamza.results.some((c) => c.id === 6)).toBe(true);
    expect(withoutHamza.results.some((c) => c.id === 6)).toBe(false);
  });
});

describe("local-only search error propagation and retry recovery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("rejects on search-index.json failure and recovers on retry", async () => {
    const counts = new Map<string, number>();
    vi.stubGlobal(
      "fetch",
      makePublicFetchStub(counts, new Set(["/quran/search-index.json"])),
    );
    vi.resetModules();
    const mod = await import("./use-search");

    await expect(mod.searchVersesOffline("اياك", 10, 0, 2)).rejects.toThrow(
      /search-index 503/,
    );
    const recovered = await mod.searchVersesOffline("اياك", 10, 0, 2);
    expect(recovered.results.some((r) => r.verse_key === "1:5")).toBe(true);
    expect(counts.get("/quran/search-index.json")).toBe(2);
  });

  it("rejects on chapters.json failure without poisoning chapter search or verse match cache", async () => {
    const counts = new Map<string, number>();
    vi.stubGlobal(
      "fetch",
      makePublicFetchStub(counts, new Set(["/quran/chapters.json"])),
    );
    vi.resetModules();
    const mod = await import("./use-search");

    await expect(mod.searchChaptersOffline("الفاتحة")).rejects.toThrow(
      /chapters 503/,
    );
    const recoveredChapters = await mod.searchChaptersOffline("الفاتحة");
    expect(recoveredChapters.results[0]?.id).toBe(1);

    // Verify retry recovery with empty module caches when chapters.json fails mid-verse search.
    const counts2 = new Map<string, number>();
    vi.stubGlobal(
      "fetch",
      makePublicFetchStub(counts2, new Set(["/quran/chapters.json"])),
    );
    vi.resetModules();
    const mod2 = await import("./use-search");

    await expect(mod2.searchVersesOffline("اياك", 10, 0, 2)).rejects.toThrow(
      /chapters 503/,
    );
    const recoveredVerses = await mod2.searchVersesOffline("اياك", 10, 0, 2);
    expect(recoveredVerses.results[0]?.chapter.name_simple).toBe("Al-Fatihah");
  });

  it("rejects on verse-pages/{mushafId}.json failure instead of caching page_number 1", async () => {
    const counts = new Map<string, number>();
    vi.stubGlobal(
      "fetch",
      makePublicFetchStub(counts, new Set(["/quran/verse-pages/2.json"])),
    );
    vi.resetModules();
    const mod = await import("./use-search");

    await expect(
      mod.searchVersesOffline("اهل الكتاب لا تغلوا", 20, 0, 2),
    ).rejects.toThrow(/verse-pages 503/);

    const recovered = await mod.searchVersesOffline(
      "اهل الكتاب لا تغلوا",
      20,
      0,
      2,
    );
    const v2 = recovered.results.find((r) => r.verse_key === "5:77");
    expect(v2?.page_number).toBe(121);
    expect(counts.get("/quran/verse-pages/2.json")).toBe(2);
  });
});
