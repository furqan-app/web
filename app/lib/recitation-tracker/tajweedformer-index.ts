import { TAJWEEDFORMER_REF_INDEX_DB } from "@/app/constants/offline";

const STORE_NAME = "indexes";
const SCHEMA_VERSION = 1;
const GRAM_SIZE = 3;

export type TajweedFormerVerseRef = {
  surah: number;
  ayah: number;
  /** Phonetic token ids (units without the word bar). */
  tokens: number[];
};

export type TajweedFormerTrigramIndex = {
  /** Keys are joined sorted trigrams; postings are verse index ids. */
  grams: Map<string, number[]>;
  verses: TajweedFormerVerseRef[];
};

export type PackedTajweedFormerIndexRecord = {
  schemaVersion: number;
  build: string;
  grams: Map<string, number[]>;
  verses: TajweedFormerVerseRef[];
};

function gramsOf(tokens: readonly number[]): string[] {
  if (tokens.length < GRAM_SIZE) {
    return tokens.length === 0 ? [] : [`${tokens.join(",")}`];
  }
  const out: string[] = [];
  for (let i = 0; i + GRAM_SIZE <= tokens.length; i++) {
    out.push(`${tokens[i]},${tokens[i + 1]},${tokens[i + 2]}`);
  }
  return out;
}

/** Builds a compact phonetic trigram inverted index over the whole Quran. */
export function buildTajweedFormerTrigramIndex(
  verses: readonly TajweedFormerVerseRef[],
): TajweedFormerTrigramIndex {
  const grams = new Map<string, number[]>();
  verses.forEach((verse, verseId) => {
    const seen = new Set<string>();
    for (const gram of gramsOf(verse.tokens)) {
      if (seen.has(gram)) continue;
      seen.add(gram);
      const list = grams.get(gram);
      if (list) list.push(verseId);
      else grams.set(gram, [verseId]);
    }
  });
  return { grams, verses: verses.map((v) => ({ ...v, tokens: [...v.tokens] })) };
}

export type TajweedFormerIndexMatch = {
  surah: number;
  ayah: number;
  score: number;
};

/**
 * Queries the trigram index for the best candidate verses. Score = matched
 * unique query trigrams; candidates with a single shared gram are kept only
 * when no stronger candidate exists (disambiguation happens as speech grows).
 */
export function queryTajweedFormerIndex(
  index: TajweedFormerTrigramIndex,
  tokens: readonly number[],
  limit = 3,
): TajweedFormerIndexMatch[] {
  const queryGrams = new Set(gramsOf(tokens));
  if (queryGrams.size === 0) return [];
  const scores = new Map<number, number>();
  for (const gram of Array.from(queryGrams)) {
    const postings = index.grams.get(gram);
    if (!postings) continue;
    for (const verseId of postings) {
      scores.set(verseId, (scores.get(verseId) ?? 0) + 1);
    }
  }
  return Array.from(scores.entries())
    .map(([verseId, score]) => ({
      surah: index.verses[verseId].surah,
      ayah: index.verses[verseId].ayah,
      score,
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.surah - b.surah ||
        a.ayah - b.ayah,
    )
    .slice(0, limit);
}

type IdbFactoryLike = {
  open(name: string, version?: number): IDBOpenDBRequest;
};

function defaultIndexedDb(): IdbFactoryLike | undefined {
  return typeof indexedDB !== "undefined"
    ? (indexedDB as unknown as IdbFactoryLike)
    : undefined;
}

function openDb(factory: IdbFactoryLike): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(TAJWEEDFORMER_REF_INDEX_DB, SCHEMA_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
  });
}

export async function readCachedTajweedFormerIndex(
  build: string,
  factory: IdbFactoryLike | undefined = defaultIndexedDb(),
): Promise<PackedTajweedFormerIndexRecord | null> {
  if (!factory) return null;
  try {
    const db = await openDb(factory);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(`${build}:${SCHEMA_VERSION}`);
        req.onsuccess = () => {
          const value = req.result as PackedTajweedFormerIndexRecord | undefined;
          resolve(
            value &&
              value.schemaVersion === SCHEMA_VERSION &&
              value.build === build &&
              value.grams instanceof Map
              ? value
              : null,
          );
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function writeCachedTajweedFormerIndex(
  record: PackedTajweedFormerIndexRecord,
  factory: IdbFactoryLike | undefined = defaultIndexedDb(),
): Promise<void> {
  if (!factory) return;
  try {
    const db = await openDb(factory);
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record, `${record.build}:${SCHEMA_VERSION}`);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Best-effort index persistence: never block inference on storage errors.
  }
}

export async function clearCachedTajweedFormerIndex(
  factory: IdbFactoryLike | undefined = defaultIndexedDb(),
): Promise<void> {
  if (!factory) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const req = factory.open(TAJWEEDFORMER_REF_INDEX_DB);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
  } catch {
    // Ignore restricted storage contexts.
  }
}
