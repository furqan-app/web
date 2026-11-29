import { describe, expect, it } from "vitest";
import {
  getHizbPageRange,
  getJuzPageRange,
  getPageJuzNumber,
  getRubPageRange,
  getSurahPageRange,
} from "./resolve-units";

describe("resolve-units", () => {
  it("getSurahPageRange resolves single and multi-surah canonical page bounds", async () => {
    expect(await getSurahPageRange(1)).toEqual({ startPage: 1, endPage: 1 });
    expect(await getSurahPageRange(18)).toEqual({ startPage: 293, endPage: 304 });
    expect(await getSurahPageRange(112, 114)).toEqual({
      startPage: 604,
      endPage: 604,
    });
  });

  it("getSurahPageRange returns null for invalid surah inputs", async () => {
    expect(await getSurahPageRange(0)).toBeNull();
    expect(await getSurahPageRange(115)).toBeNull();
    expect(await getSurahPageRange(10, 5)).toBeNull();
    expect(await getSurahPageRange(1.5 as unknown as number)).toBeNull();
  });

  it("getJuzPageRange and getPageJuzNumber match canonical mushaf page boundaries", async () => {
    expect(await getJuzPageRange(1)).toEqual({ startPage: 1, endPage: 21 });
    expect(await getJuzPageRange(7)).toMatchObject({ startPage: 121 });
    expect(await getJuzPageRange(30)).toMatchObject({ endPage: 604 });
    expect(await getJuzPageRange(0)).toBeNull();
    expect(await getJuzPageRange(31)).toBeNull();

    expect(await getPageJuzNumber(1)).toBe(1);
    // Boundary page 121 (5:77..5:82) belongs to juz 7 in canonical PageMetadata.
    expect(await getPageJuzNumber(121)).toBe(7);
    expect(await getPageJuzNumber(604)).toBe(30);
    expect(await getPageJuzNumber(0)).toBeNull();
    expect(await getPageJuzNumber(605)).toBeNull();
  });

  it("getHizbPageRange resolves valid hizbs and rejects out-of-range inputs", async () => {
    expect(await getHizbPageRange(1)).toEqual({ startPage: 1, endPage: 11 });
    expect(await getHizbPageRange(60)).toMatchObject({ endPage: 604 });
    expect(await getHizbPageRange(0)).toBeNull();
    expect(await getHizbPageRange(61)).toBeNull();
  });

  it("getRubPageRange resolves valid rubs and rejects out-of-range inputs", async () => {
    expect(await getRubPageRange(1)).toEqual({ startPage: 1, endPage: 5 });
    expect(await getRubPageRange(240)).toMatchObject({ endPage: 604 });
    expect(await getRubPageRange(0)).toBeNull();
    expect(await getRubPageRange(241)).toBeNull();
  });
});
