import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  mapTajweedFormerRefToPosition,
  mapTajweedFormerVerseToFurqanWordNumbers,
  mapTajweedFormerWordToFurqanLocation,
  mapTajweedFormerWordToFurqanRef,
  verifyTajweedFormerWordCount,
} from "./tajweedformer-word-map";

describe("TajweedFormer word map", () => {
  it("maps 0-based reference indexes to 1-based Furqan locations and reverses them", () => {
    const position = { surah: 2, ayah: 255, index: 0 };
    expect(mapTajweedFormerWordToFurqanLocation(position)).toBe("2:255:1");
    expect(mapTajweedFormerWordToFurqanRef(position)).toEqual({
      surah: 2,
      ayah: 255,
      word: 1,
    });
    expect(mapTajweedFormerRefToPosition({ surah: 2, ayah: 255, word: 1 })).toEqual({
      surah: 2,
      ayah: 255,
      index: 0,
    });
  });

  it("verifies ayah word counts against the committed QDC word map", () => {
    const words = {
      "1:1:1": { u: "بِسْمِ", h: "بِسۡمِ" },
      "1:1:2": { u: "ٱللَّهِ", h: "ٱللَّهِ" },
      "1:1:3": { u: "ٱلرَّحْمَـٰنِ", h: "ٱلرَّحۡمَٰنِ" },
      "1:1:4": { u: "ٱلرَّحِيمِ", h: "ٱلرَّحِيمِ" },
      "1:2:1": { u: "ٱلْحَمْدُ", h: "ٱلۡحَمۡدُ" },
    };
    expect(verifyTajweedFormerWordCount(words, 1, 1, 4)).toBe(true);
    expect(verifyTajweedFormerWordCount(words, 1, 1, 5)).toBe(false);
    expect(verifyTajweedFormerWordCount(words, 1, 3, 0)).toBe(true);
  });

  it("every committed QDC location maps round-trip to a valid Furqan word ref", () => {
    const file = path.join(process.cwd(), "public/quran/words.json");
    const words = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    const invalid: string[] = [];
    let count = 0;
    for (const location of Object.keys(words)) {
      const [surahRaw, ayahRaw, wordRaw] = location.split(":");
      const surah = Number(surahRaw);
      const ayah = Number(ayahRaw);
      const word = Number(wordRaw);
      const position = mapTajweedFormerRefToPosition({ surah, ayah, word });
      const roundTrip = mapTajweedFormerWordToFurqanLocation(position);
      if (
        !(surah >= 1 && surah <= 114 && ayah >= 1 && word >= 1) ||
        roundTrip !== location
      ) {
        invalid.push(`${location} -> ${roundTrip}`);
      }
      count += 1;
    }
    expect(invalid).toEqual([]);
    expect(count).toBe(77430);
  });

  it("maps grouped Huruf Muqatta'ah phonetic letters to their single QDC mushaf word", () => {
    // 2:1 الٓمٓ (3 phonetic letters -> 1 QDC mushaf word)
    expect(
      mapTajweedFormerVerseToFurqanWordNumbers([
        { stoppableAfter: false },
        { stoppableAfter: false },
        { stoppableAfter: true },
      ]),
    ).toEqual([1, 1, 1]);

    // 10:1 الٓرۚ تِلْكَ ءَايَٰتُ ... (3 phonetic letters -> word 1, then words 2..5)
    expect(
      mapTajweedFormerVerseToFurqanWordNumbers([
        { stoppableAfter: false },
        { stoppableAfter: false },
        { stoppableAfter: true },
        { stoppableAfter: true },
        { stoppableAfter: true },
      ]),
    ).toEqual([1, 1, 1, 2, 3]);

    // Normal ayah (omitted stoppableAfter behaves as stoppable)
    expect(mapTajweedFormerVerseToFurqanWordNumbers([{}, {}, {}])).toEqual([
      1, 2, 3,
    ]);
  });
});
