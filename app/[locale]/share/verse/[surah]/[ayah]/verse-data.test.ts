import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});

import { getShareVerseData } from "./verse-data";

describe("getShareVerseData", () => {
  it("loads canonical verse data from static JSON and strips ۞ markers", async () => {
    const fatihah = await getShareVerseData(1, 1);
    expect(fatihah).toMatchObject({
      verseKey: "1:1",
      surahNum: 1,
      ayahNum: 1,
      pageNumber: 1,
      surahNameArabic: "الفاتحة",
      surahNameSimple: "Al-Fatihah",
    });
    expect(fatihah?.plainText.length).toBeGreaterThan(0);

    // 2:142 starts with ۞ in text_uthmani; plainText strips it.
    const rubStart = await getShareVerseData(2, 142);
    expect(rubStart).toMatchObject({
      verseKey: "2:142",
      surahNum: 2,
      ayahNum: 142,
      pageNumber: 22,
    });
    expect(rubStart?.plainText).not.toContain("۞");
    expect(rubStart?.plainText).toContain("سَيَقُولُ");
  });

  it("returns null for out-of-bounds or invalid surah/ayah inputs", async () => {
    expect(await getShareVerseData(0, 1)).toBeNull();
    expect(await getShareVerseData(115, 1)).toBeNull();
    expect(await getShareVerseData(1, 99)).toBeNull();
    expect(await getShareVerseData(1.5, 1)).toBeNull();
  });
});
