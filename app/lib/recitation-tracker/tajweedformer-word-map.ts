import type { WordRef } from "@/app/lib/recitation-tracker/types";

export type TajweedFormerWordPosition = {
  surah: number;
  ayah: number;
  /** 0-based index as `model.reference.words(surah, ayah)` numbers words. */
  index: number;
};

/**
 * Pure edition-invariant mapper from Quran Lab reference word indexes (0-based)
 * to Furqan's `surah:ayah:word` (1-based word) location. All three mushaf
 * editions share QDC word numbering; `public/quran/words.json` verifies it.
 */
export function mapTajweedFormerWordToFurqanLocation(
  position: TajweedFormerWordPosition,
): string {
  return `${position.surah}:${position.ayah}:${position.index + 1}`;
}

export function mapTajweedFormerWordToFurqanRef(
  position: TajweedFormerWordPosition,
): WordRef {
  return {
    surah: position.surah,
    ayah: position.ayah,
    word: position.index + 1,
  };
}

export function mapTajweedFormerRefToPosition(ref: WordRef): TajweedFormerWordPosition {
  return {
    surah: ref.surah,
    ayah: ref.ayah,
    index: Math.max(0, ref.word - 1),
  };
}

/**
 * Maps an ayah's ordered Quran Lab phonetic words to 1-based Furqan/QDC mushaf
 * word numbers. Quran Lab splits multi-letter Huruf Muqatta'ah (e.g. `2:1 الٓمٓ`,
 * `10:1 الٓرۚ`) into separate phonetic words with `stoppableAfter === false` on
 * every non-final letter, whereas QDC treats the muqatta'ah token as a single
 * mushaf word. Words with `stoppableAfter !== false` advance the mushaf word
 * counter by 1, preserving exact 1-to-1 numbering on every normal ayah.
 */
export function mapTajweedFormerVerseToFurqanWordNumbers(
  words: ReadonlyArray<{ stoppableAfter?: boolean }>,
): number[] {
  const result: number[] = [];
  let mushafWord = 1;
  for (const word of words) {
    result.push(mushafWord);
    if (word.stoppableAfter !== false) {
      mushafWord += 1;
    }
  }
  return result;
}

export type QdcWordMap = Record<string, { u: string; h: string }>;

/**
 * Verifies reference word counts for an ayah against the committed QDC word
 * map (key format `surah:ayah:word`, 1-based). Returns true when every
 * reference word index maps to an existing QDC entry and no extra QDC word
 * exists for that ayah.
 */
export function verifyTajweedFormerWordCount(
  words: QdcWordMap,
  surah: number,
  ayah: number,
  referenceWordCount: number,
): boolean {
  let qdcCount = 0;
  const prefix = `${surah}:${ayah}:`;
  for (const key of Object.keys(words)) {
    if (key.startsWith(prefix)) qdcCount += 1;
  }
  return qdcCount === referenceWordCount;
}
