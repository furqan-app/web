import { describe, expect, it } from "vitest";
import {
  buildTajweedFormerTrigramIndex,
  clearCachedTajweedFormerIndex,
  queryTajweedFormerIndex,
  readCachedTajweedFormerIndex,
  writeCachedTajweedFormerIndex,
} from "./tajweedformer-index";

describe("TajweedFormer trigram index", () => {
  const verses = [
    { surah: 1, ayah: 1, tokens: [1, 2, 3, 4, 5, 6] },
    { surah: 1, ayah: 2, tokens: [1, 2, 3, 7, 8, 9] },
    { surah: 2, ayah: 3, tokens: [10, 11, 12, 13, 14, 15] },
  ];

  it("builds unique postings per verse and ranks matching candidates", () => {
    const index = buildTajweedFormerTrigramIndex(verses);
    expect(index.grams.get("3,4,5")).toEqual([0]);
    expect(queryTajweedFormerIndex(index, [3, 4, 5])).toEqual([
      { surah: 1, ayah: 1, score: 1 },
    ]);
    const matches = queryTajweedFormerIndex(index, [1, 2, 3, 4, 5]);
    expect(matches[0]).toEqual({ surah: 1, ayah: 1, score: 3 });
    expect(matches[1]).toEqual({ surah: 1, ayah: 2, score: 1 });
  });

  it("deduplicates repeated grams within a verse and handles short queries", () => {
    const index = buildTajweedFormerTrigramIndex([
      { surah: 3, ayah: 1, tokens: [5, 6, 7, 5, 6, 7] },
    ]);
    expect(index.grams.get("5,6,7")).toEqual([0]);
    expect(queryTajweedFormerIndex(index, [5, 6, 7])[0].score).toBe(1);
    expect(queryTajweedFormerIndex(index, [5, 6])).toEqual([]);
    expect(queryTajweedFormerIndex(index, [42, 43, 44])).toEqual([]);
    expect(queryTajweedFormerIndex(index, [])).toEqual([]);
  });

  it("keeps candidate ties in deterministic surah/ayah order and honors limit", () => {
    const index = buildTajweedFormerTrigramIndex([
      ...verses,
      { surah: 4, ayah: 1, tokens: [1, 2, 3] },
      { surah: 3, ayah: 9, tokens: [1, 2, 3] },
    ]);
    const matches = queryTajweedFormerIndex(index, [1, 2, 3], 2);
    expect(matches).toHaveLength(2);
    expect(matches.map((m) => `${m.surah}:${m.ayah}`)).toEqual(["1:1", "1:2"]);
  });

  it("is safe when IndexedDB is unavailable", async () => {
    await expect(readCachedTajweedFormerIndex("build-1", undefined)).resolves.toBeNull();
    await expect(
      writeCachedTajweedFormerIndex(
        {
          schemaVersion: 1,
          build: "build-1",
          grams: new Map(),
          verses: [],
        },
        undefined,
      ),
    ).resolves.toBeUndefined();
    await expect(clearCachedTajweedFormerIndex(undefined)).resolves.toBeUndefined();
  });
});
