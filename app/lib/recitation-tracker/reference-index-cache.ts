import type { ReferenceIndex } from "@tilawa/core";

type ReferenceWord = ReferenceIndex["words"][number];

export const TILAWA_REF_INDEX_DB_NAME = "tilawa-ref-index-v1";
const STORE_NAME = "indexes";
const SCHEMA_VERSION = 1;

export type PackedReferenceIndexRecord = {
  schemaVersion: number;
  sha256: string;
  version: string;
  inventoryId: string;
  tokens: string[];
  phonemes: string;
  /** Interleaved `[surah, ayah, word, start, end]` per word (5 Int32s/word). */
  wordsPacked: Int32Array;
  wordForms: readonly (readonly string[])[] | undefined;
  isolatedWordForms: readonly string[] | undefined;
  wordText: readonly string[] | undefined;
  boundary: string | undefined;
  waqfForms: readonly (readonly string[])[] | undefined;
  waslForms: readonly (string | undefined)[] | undefined;
  aux: ReferenceIndex["aux"];
  gramSize: number;
  /** Sorted unique 4-gram keys joined by `\0` (single string allocation). */
  gramKeysJoined: string;
  /** Length `gramCount + 1`: posting range for key `i` is `[offsets[i], offsets[i + 1])`. */
  gramOffsets: Uint32Array;
  gramPostings: Uint32Array;
};

/**
 * Memory-light `ReadonlyMap<string, readonly number[]>` backed by a sorted key
 * list and flat `Uint32Array` postings table. Avoids allocating a 35k-entry JS
 * `Map` + 35k JS arrays on every cold start while preserving exact lookup
 * semantics for `@tilawa/core`'s `tracker.js` (`index.grams.get(...)`).
 */
export class PackedGramMap implements ReadonlyMap<string, readonly number[]> {
  private readonly keysArr: string[];
  private readonly offsets: Uint32Array;
  private readonly postings: Uint32Array;

  constructor(
    keysArr: string[],
    offsets: Uint32Array,
    postings: Uint32Array,
  ) {
    this.keysArr = keysArr;
    this.offsets = offsets;
    this.postings = postings;
  }

  get size(): number {
    return this.keysArr.length;
  }

  private findIndex(key: string): number {
    const arr = this.keysArr;
    let lo = 0;
    let hi = arr.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const cur = arr[mid];
      if (cur === key) return mid;
      if (cur < key) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  get(key: string): readonly number[] | undefined {
    const idx = this.findIndex(key);
    if (idx < 0) return undefined;
    return this.postings.subarray(
      this.offsets[idx],
      this.offsets[idx + 1],
    ) as unknown as readonly number[];
  }

  has(key: string): boolean {
    return this.findIndex(key) >= 0;
  }

  forEach(
    callbackfn: (
      value: readonly number[],
      key: string,
      map: ReadonlyMap<string, readonly number[]>,
    ) => void,
    thisArg?: unknown,
  ): void {
    for (let i = 0; i < this.keysArr.length; i++) {
      const value = this.postings.subarray(
        this.offsets[i],
        this.offsets[i + 1],
      ) as unknown as readonly number[];
      callbackfn.call(thisArg, value, this.keysArr[i], this);
    }
  }

  *entries(): MapIterator<[string, readonly number[]]> {
    for (let i = 0; i < this.keysArr.length; i++) {
      yield [
        this.keysArr[i],
        this.postings.subarray(
          this.offsets[i],
          this.offsets[i + 1],
        ) as unknown as readonly number[],
      ];
    }
  }

  *keys(): MapIterator<string> {
    for (let i = 0; i < this.keysArr.length; i++) {
      yield this.keysArr[i];
    }
  }

  *values(): MapIterator<readonly number[]> {
    for (let i = 0; i < this.keysArr.length; i++) {
      yield this.postings.subarray(
        this.offsets[i],
        this.offsets[i + 1],
      ) as unknown as readonly number[];
    }
  }

  [Symbol.iterator](): MapIterator<[string, readonly number[]]> {
    return this.entries();
  }
}

export function packReferenceIndex(
  index: ReferenceIndex,
  sha256: string,
): PackedReferenceIndexRecord {
  const wordsCount = index.words.length;
  const wordsPacked = new Int32Array(wordsCount * 5);
  for (let i = 0; i < wordsCount; i++) {
    const w = index.words[i];
    const base = i * 5;
    wordsPacked[base] = w.surah;
    wordsPacked[base + 1] = w.ayah;
    wordsPacked[base + 2] = w.word;
    wordsPacked[base + 3] = w.start;
    wordsPacked[base + 4] = w.end;
  }

  const sortedKeys = Array.from(index.grams.keys()).sort();
  const gramOffsets = new Uint32Array(sortedKeys.length + 1);
  let totalPostings = 0;
  for (let i = 0; i < sortedKeys.length; i++) {
    gramOffsets[i] = totalPostings;
    totalPostings += index.grams.get(sortedKeys[i])?.length ?? 0;
  }
  gramOffsets[sortedKeys.length] = totalPostings;

  const gramPostings = new Uint32Array(totalPostings);
  let pos = 0;
  for (let i = 0; i < sortedKeys.length; i++) {
    const list = index.grams.get(sortedKeys[i]);
    if (!list) continue;
    for (let j = 0; j < list.length; j++) {
      gramPostings[pos++] = list[j];
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    sha256,
    version: index.version,
    inventoryId: index.inventoryId,
    tokens: Array.from(index.tokens),
    phonemes: index.phonemes,
    wordsPacked,
    wordForms: index.wordForms,
    isolatedWordForms: index.isolatedWordForms,
    wordText: index.wordText,
    boundary: index.boundary,
    waqfForms: index.waqfForms,
    waslForms: index.waslForms,
    aux: index.aux,
    gramSize: index.gramSize,
    gramKeysJoined: sortedKeys.join("\0"),
    gramOffsets,
    gramPostings,
  };
}

export function unpackReferenceIndex(
  record: PackedReferenceIndexRecord,
): ReferenceIndex {
  const packed = record.wordsPacked;
  const wordCount = Math.floor(packed.length / 5);
  const words: ReferenceWord[] = new Array(wordCount);
  const starts = new Int32Array(wordCount);
  for (let i = 0; i < wordCount; i++) {
    const base = i * 5;
    const start = packed[base + 3];
    starts[i] = start;
    words[i] = {
      surah: packed[base],
      ayah: packed[base + 1],
      word: packed[base + 2],
      start,
      end: packed[base + 4],
    };
  }

  const keysArr =
    record.gramKeysJoined.length > 0 ? record.gramKeysJoined.split("\0") : [];
  const grams = new PackedGramMap(
    keysArr,
    record.gramOffsets,
    record.gramPostings,
  );

  const wordAt = (offset: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  return {
    version: record.version,
    inventoryId: record.inventoryId,
    tokens: new Set(record.tokens),
    phonemes: record.phonemes,
    words,
    wordForms: record.wordForms,
    isolatedWordForms: record.isolatedWordForms,
    wordText: record.wordText,
    boundary: record.boundary,
    waqfForms: record.waqfForms,
    waslForms: record.waslForms,
    aux: record.aux,
    gramSize: record.gramSize,
    grams,
    wordAt,
  };
}

function openRefIndexDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(TILAWA_REF_INDEX_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readCachedReferenceIndex(
  cacheKey: string,
  expectedSha256: string,
): Promise<ReferenceIndex | null> {
  const db = await openRefIndexDb();
  if (!db) return null;
  try {
    const record = await new Promise<PackedReferenceIndexRecord | undefined>(
      (resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(cacheKey);
        req.onsuccess = () =>
          resolve(req.result as PackedReferenceIndexRecord | undefined);
        req.onerror = () => resolve(undefined);
      },
    );
    if (
      !record ||
      record.schemaVersion !== SCHEMA_VERSION ||
      record.sha256 !== expectedSha256
    ) {
      return null;
    }
    return unpackReferenceIndex(record);
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function writeCachedReferenceIndex(
  cacheKey: string,
  sha256: string,
  index: ReferenceIndex,
): Promise<void> {
  const db = await openRefIndexDb();
  if (!db) return;
  try {
    const packed = packReferenceIndex(index, sha256);
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(packed, cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Best-effort cache write; ignore quota or restricted-storage failures.
  } finally {
    db.close();
  }
}

export async function clearCachedReferenceIndex(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(TILAWA_REF_INDEX_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
