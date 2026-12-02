import type { WordRef } from "@/app/lib/recitation-tracker/types";

/**
 * Empirically verified merged-word verses where `@tilawa/core` (`ref-v3.json`)
 * splits two words that QDC (`public/quran/words.json`) stores in one `location`
 * across all three mushaf editions (`1`, `2`, `19`). See ADR 0080.
 */
const MERGED_WORD_VERSES: Readonly<Record<string, number>> = {
  "2:181": 3,
  "8:6": 4,
  "13:37": 8,
  "37:130": 3,
};

/** Formats a `WordRef` into a Furqan `"surah:ayah:pos"` location string. */
export function formatWordLocation(ref: WordRef): string {
  return `${ref.surah}:${ref.ayah}:${ref.word}`;
}

/** Formats a `WordRef` (or verse portion) into `"surah:ayah"`. */
export function formatVerseKey(ref: Pick<WordRef, "surah" | "ayah">): string {
  return `${ref.surah}:${ref.ayah}`;
}

/** Parses `"surah:ayah:pos"` into a validated positive-integer `WordRef`. */
export function parseWordLocation(location: string): WordRef | null {
  const parts = location.split(":");
  if (parts.length !== 3) return null;
  const surah = Number(parts[0]);
  const ayah = Number(parts[1]);
  const word = Number(parts[2]);
  if (
    !Number.isInteger(surah) ||
    !Number.isInteger(ayah) ||
    !Number.isInteger(word) ||
    surah <= 0 ||
    ayah <= 0 ||
    word <= 0
  ) {
    return null;
  }
  return { surah, ayah, word };
}

/** Compares two `WordRef`s in natural Quran order (surah -> ayah -> word). */
export function compareWordRef(a: WordRef, b: WordRef): number {
  if (a.surah !== b.surah) return a.surah - b.surah;
  if (a.ayah !== b.ayah) return a.ayah - b.ayah;
  return a.word - b.word;
}

/**
 * Maps a 1-based `WordRef` from Tilawa `ref-v3` to Furqan's canonical
 * `public/quran/words.json` word index (shared across mushaf editions 1, 2, 19).
 */
export function mapTilawaWordToFurqanRef(ref: WordRef): WordRef {
  const mergeStart = MERGED_WORD_VERSES[formatVerseKey(ref)];
  if (mergeStart === undefined || ref.word <= mergeStart) {
    return { surah: ref.surah, ayah: ref.ayah, word: ref.word };
  }
  return { surah: ref.surah, ayah: ref.ayah, word: ref.word - 1 };
}

/** Convenience wrapper returning the mapped `"surah:ayah:pos"` key directly. */
export function mapTilawaWordToFurqanLocation(ref: WordRef): string {
  return formatWordLocation(mapTilawaWordToFurqanRef(ref));
}
