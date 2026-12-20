export type WordsJsonEntry = {
  u?: string;
  h?: string;
};

export type WordsJsonMap = Record<string, WordsJsonEntry>;

export type SurahNameEntry = {
  arabic: string;
  simple: string;
};

export type SurahNamesMap = Record<number, SurahNameEntry>;

let wordsJsonPromise: Promise<WordsJsonMap | null> | null = null;
let wordsJsonResolved: WordsJsonMap | null = null;
let surahNamesPromise: Promise<SurahNamesMap | null> | null = null;
let surahNamesResolved: SurahNamesMap | null = null;

/**
 * Returns true only when `text` looks like authentic Arabic script and NOT
 * raw phonetic model tokens (e.g. `ءiنa`, `aa`, `uu`, or numeric token IDs).
 */
export function isReadableArabicWord(text: string | null | undefined): text is string {
  if (!text) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Reject any Latin phonetic notation, digits, colons, or PUA codepoints
  if (/[A-Za-z0-9:|]/.test(trimmed)) return false;
  if (/[\uE000-\uF8FF]/.test(trimmed)) return false;
  return /[\u0600-\u06FF]/.test(trimmed);
}

/**
 * Synchronous lookup for a word's readable Uthmani text from the live DOM or
 * already-loaded `words.json` cache. Never returns raw phonetic symbols.
 */
export function getCachedUthmaniWordText(
  location: string,
  candidate?: string | null,
): string | null {
  if (isReadableArabicWord(candidate)) return candidate.trim();

  if (typeof document !== "undefined") {
    const el = document.querySelector<HTMLElement>(
      `.fq-qword[data-fq-word="${location}"]`,
    );
    const attr = el?.getAttribute("data-fq-word-text");
    if (isReadableArabicWord(attr)) return attr.trim();
  }

  const fromCache = wordsJsonResolved?.[location];
  const cachedText = fromCache?.h || fromCache?.u;
  if (isReadableArabicWord(cachedText)) return cachedText.trim();

  return null;
}

/**
 * Lazily fetches `/quran/words.json` on demand (only when the review modal
 * needs Uthmani text for words no longer mounted in the active reader panel).
 * Never called on mount (ADR 0049).
 */
export function getUthmaniTextFromWordsMap(
  map: WordsJsonMap | null | undefined,
  location: string,
): string | null {
  const entry = map?.[location];
  const text = entry?.h || entry?.u;
  return isReadableArabicWord(text) ? text.trim() : null;
}

export async function loadUthmaniWordsMap(): Promise<WordsJsonMap | null> {
  if (wordsJsonResolved) return wordsJsonResolved;
  if (typeof fetch !== "function") return null;
  if (!wordsJsonPromise) {
    const req = fetch("/quran/words.json")
      .then((res) => (res.ok ? (res.json() as Promise<WordsJsonMap>) : null))
      .then((data) => {
        if (data && typeof data === "object") {
          wordsJsonResolved = data;
          return data;
        }
        wordsJsonPromise = null;
        return null;
      })
      .catch(() => {
        wordsJsonPromise = null;
        return null;
      });
    wordsJsonPromise = req;
  }
  return wordsJsonPromise;
}

/** Synchronous Surah name lookup once `/quran/chapters.json` has been loaded. */
export function getCachedSurahName(
  surahId: number,
  locale: string,
  map?: SurahNamesMap | null,
): string | null {
  const entry = (map ?? surahNamesResolved)?.[surahId];
  if (!entry) return null;
  return locale.startsWith("ar") ? entry.arabic : entry.simple;
}

/**
 * Lazily fetches `/quran/chapters.json` on demand (only when the review modal
 * or word feedback popover opens). Never called on mount (ADR 0049).
 */
export async function loadSurahNamesMap(): Promise<SurahNamesMap | null> {
  if (surahNamesResolved) return surahNamesResolved;
  if (typeof fetch !== "function") return null;
  if (!surahNamesPromise) {
    const req = fetch("/quran/chapters.json")
      .then((res) =>
        res.ok
          ? (res.json() as Promise<
              Array<{ id?: number; name_arabic?: string; name_simple?: string }>
            >)
          : null,
      )
      .then((rows) => {
        if (!Array.isArray(rows)) {
          surahNamesPromise = null;
          return null;
        }
        const map: SurahNamesMap = {};
        for (const row of rows) {
          if (typeof row?.id === "number" && row.name_arabic && row.name_simple) {
            map[row.id] = {
              arabic: row.name_arabic,
              simple: row.name_simple,
            };
          }
        }
        surahNamesResolved = map;
        return map;
      })
      .catch(() => {
        surahNamesPromise = null;
        return null;
      });
    surahNamesPromise = req;
  }
  return surahNamesPromise;
}

/** Resets cached lookup state for deterministic unit tests. */
export function resetUthmaniWordLookupCacheForTests(): void {
  wordsJsonPromise = null;
  wordsJsonResolved = null;
  surahNamesPromise = null;
  surahNamesResolved = null;
}
