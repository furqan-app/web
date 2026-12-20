import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCachedSurahName,
  getCachedUthmaniWordText,
  getUthmaniTextFromWordsMap,
  isReadableArabicWord,
  loadSurahNamesMap,
  loadUthmaniWordsMap,
  resetUthmaniWordLookupCacheForTests,
} from "./uthmani-word-lookup";

describe("uthmani-word-lookup", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetUthmaniWordLookupCacheForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetUthmaniWordLookupCacheForTests();
  });

  it("filters out phonetic Latin tokens, digits, and PUA glyphs", () => {
    expect(isReadableArabicWord("بِسۡمِ")).toBe(true);
    expect(isReadableArabicWord("ءiنa")).toBe(false);
    expect(isReadableArabicWord("aa")).toBe(false);
    expect(isReadableArabicWord("2:1:1")).toBe(false);
    expect(isReadableArabicWord("\uE001")).toBe(false);
    expect(isReadableArabicWord("")).toBe(false);
  });

  it("retries loadUthmaniWordsMap after a failed fetch and caches once loaded", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ "1:1:1": { u: "بِسْمِ", h: "بِسۡمِ" } }),
      });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(await loadUthmaniWordsMap()).toBeNull();
    const map = await loadUthmaniWordsMap();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getUthmaniTextFromWordsMap(map, "1:1:1")).toBe("بِسۡمِ");
    expect(getCachedUthmaniWordText("1:1:1", "aa")).toBe("بِسۡمِ");

    // Subsequent calls return the cached resolved map without refetching.
    expect(await loadUthmaniWordsMap()).toBe(map);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries loadSurahNamesMap after non-OK HTTP status and serves localized names", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, json: async () => null })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { id: 1, name_arabic: "الفاتحة", name_simple: "Al-Fatihah" },
        ],
      });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(await loadSurahNamesMap()).toBeNull();
    const names = await loadSurahNamesMap();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getCachedSurahName(1, "ar", names)).toBe("الفاتحة");
    expect(getCachedSurahName(1, "en", names)).toBe("Al-Fatihah");
  });
});
