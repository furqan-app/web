import { describe, expect, it } from "vitest";
import type { NormalizedReciterTimings } from "@/app/lib/recitation/static-timings-provider";
import {
  clampVerseTimings,
  normalizeMuslimappuz,
  normalizeQul,
} from "@/scripts/quran-reciters/build-timings.js";

describe("scripts/quran-reciters/build-timings", () => {
  it("clamps overlapping adjacent verse boundaries without inverting a verse", () => {
    const clamped = clampVerseTimings([
      ["1:1", 1000, 3050, [[1, 1000, 3000]]],
      ["1:2", 3000, 6000, [[1, 3000, 5900]]],
    ]);
    expect(clamped[0][2]).toBe(3000);
    expect(clamped[1][1]).toBe(3000);
  });

  it("normalizes muslimappuz 0-based relative segments into 1-based absolute chapter ms", () => {
    const raw: Record<string, unknown> = { "~s": {} as Record<string, [number, number][]> };
    const surahBounds = raw["~s"] as Record<string, [number, number][]>;
    for (let ch = 1; ch <= 114; ch++) {
      surahBounds[String(ch)] = [
        [5000, 8050],
        [8000, 12000],
      ];
      raw[`${ch}:1`] = [0, 1, 100, 900, 1, 2, 950, 2000];
      raw[`${ch}:2`] = [0, 1, 50, 1000];
    }

    const normalized = normalizeMuslimappuz(raw) as NormalizedReciterTimings;
    expect(normalized["1"].d).toBe(12000);
    expect(normalized["1"].v[0]).toEqual([
      "1:1",
      5000,
      8000, // clamped from 8050 to next verse's 8000
      [
        [1, 5100, 5900],
        [2, 5950, 7000],
      ],
    ]);
    expect(normalized["1"].v[1]).toEqual(["1:2", 8000, 12000, [[1, 8050, 9000]]]);
  });

  it("normalizes both QUL Shape A (map) and Shape B (array) identically and filters malformed segments", () => {
    const shapeA: Record<string, unknown> = {};
    const shapeB: unknown[] = [];

    for (let ch = 1; ch <= 114; ch++) {
      const entry = {
        timestamp_from: 100,
        timestamp_to: 2500,
        segments: [
          [1, 120, 800],
          [2, 900], // malformed 2-tuple should be dropped
          [2, 850, 2400],
        ],
      };
      shapeA[`${ch}:1`] = entry;
      shapeB.push({ verse_key: `${ch}:1`, ...entry });
    }

    const fromA = normalizeQul(shapeA) as NormalizedReciterTimings;
    const fromB = normalizeQul(shapeB) as NormalizedReciterTimings;
    expect(fromA).toEqual(fromB);
    expect(fromA["1"].d).toBe(2500);
    expect(fromA["1"].v[0][3]).toEqual([
      [1, 120, 800],
      [2, 850, 2400],
    ]);
  });
});
