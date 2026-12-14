import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReferenceIndex, type ReferenceAssetV3 } from "@tilawa/core";
import {
  clearCachedReferenceIndex,
  PackedGramMap,
  packReferenceIndex,
  readCachedReferenceIndex,
  TILAWA_REF_INDEX_DB_NAME,
  unpackReferenceIndex,
  writeCachedReferenceIndex,
} from "@/app/lib/recitation-tracker/reference-index-cache";

function makeSampleAsset(): ReferenceAssetV3 {
  return {
    version: "ref-v3",
    profile: { rewaya: "hafs" },
    inventory: {
      id: "tilawa-atomic-v3",
      size: 6,
      compact_tokens: "|abcde",
    },
    ayahs: [
      {
        s: 1,
        a: 1,
        w: ["بِسْمِ", "ٱللَّهِ"],
        p: "abcd|bcde",
        o: [0, 5],
        iso: [["abcd"], ["bcde"]],
        waqf: [["abc"], ["bcd"]],
        wm: [0, 0],
        we: "bcdea",
        aux: {
          gem: "000000000",
          madd: "000000000",
          tafkheem: "000000000",
          ghunna: "000000000",
          qalqalah: "000000000",
        },
      },
      {
        s: 1,
        a: 2,
        w: ["ٱلْحَمْدُ"],
        p: "abce",
        o: [0],
        iso: [["abce"]],
        waqf: [["abc"]],
        wm: [0],
        we: "",
        aux: {
          gem: "0000",
          madd: "0000",
          tafkheem: "0000",
          ghunna: "0000",
          qalqalah: "0000",
        },
      },
    ],
  };
}

describe("reference-index-cache", () => {
  it("packs and unpacks ReferenceIndex losslessly with matching grams, words, aux, and wordAt()", () => {
    const original = loadReferenceIndex(makeSampleAsset());
    const packed = packReferenceIndex(original, "abc123sha");
    const restored = unpackReferenceIndex(packed);

    expect(restored.version).toBe(original.version);
    expect(restored.inventoryId).toBe(original.inventoryId);
    expect(Array.from(restored.tokens)).toEqual(Array.from(original.tokens));
    expect(restored.phonemes).toBe(original.phonemes);
    expect(restored.words).toEqual(original.words);
    expect(restored.wordForms).toEqual(original.wordForms);
    expect(restored.isolatedWordForms).toEqual(original.isolatedWordForms);
    expect(restored.wordText).toEqual(original.wordText);
    expect(restored.boundary).toBe(original.boundary);
    expect(restored.waqfForms).toEqual(original.waqfForms);
    expect(restored.waslForms).toEqual(original.waslForms);
    expect(restored.aux).toEqual(original.aux);
    expect(restored.gramSize).toBe(original.gramSize);

    // PackedGramMap matches every 4-gram posting list and missing keys.
    expect(restored.grams).toBeInstanceOf(PackedGramMap);
    expect(restored.grams.size).toBe(original.grams.size);
    original.grams.forEach((expectedHits, key) => {
      expect(restored.grams.has(key)).toBe(true);
      expect(Array.from(restored.grams.get(key) ?? [])).toEqual(expectedHits);
    });
    expect(restored.grams.get("zzzz")).toBeUndefined();
    expect(restored.grams.has("zzzz")).toBe(false);

    // wordAt binary search matches original for every phoneme offset.
    for (let offset = 0; offset < original.phonemes.length; offset++) {
      expect(restored.wordAt(offset)).toBe(original.wordAt(offset));
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists, reads, validates sha256/schemaVersion, and clears IndexedDB entries", async () => {
    const stores = new Map<string, Map<string, unknown>>();
    const deletedDbs: string[] = [];

    const fakeIndexedDB = {
      open: (name: string) => {
        const req: {
          result?: unknown;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
          onerror?: () => void;
          onblocked?: () => void;
        } = {};
        const dbStores = stores.get(name) ?? new Map<string, Map<string, unknown>>();
        stores.set(name, dbStores as unknown as Map<string, unknown>);

        const storeMap = (dbStores as unknown as Map<string, Map<string, unknown>>);
        const db = {
          objectStoreNames: {
            contains: (s: string) => storeMap.has(s),
          },
          createObjectStore: (s: string) => {
            if (!storeMap.has(s)) storeMap.set(s, new Map());
          },
          transaction: (s: string) => {
            const tx: {
              oncomplete?: () => void;
              onerror?: () => void;
              onabort?: () => void;
              objectStore: () => {
                get: (k: string) => { result?: unknown; onsuccess?: () => void; onerror?: () => void };
                put: (v: unknown, k: string) => void;
              };
            } = {
              objectStore: () => ({
                get: (k: string) => {
                  const getReq: { result?: unknown; onsuccess?: () => void } = {};
                  queueMicrotask(() => {
                    getReq.result = storeMap.get(s)?.get(k);
                    getReq.onsuccess?.();
                  });
                  return getReq;
                },
                put: (v: unknown, k: string) => {
                  storeMap.get(s)?.set(k, v);
                  queueMicrotask(() => tx.oncomplete?.());
                },
              }),
            };
            return tx;
          },
          close: vi.fn(),
        };

        queueMicrotask(() => {
          req.result = db;
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
      deleteDatabase: (name: string) => {
        const req: { onsuccess?: () => void } = {};
        deletedDbs.push(name);
        stores.delete(name);
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    };

    vi.stubGlobal("indexedDB", fakeIndexedDB);

    const original = loadReferenceIndex(makeSampleAsset());
    expect(await readCachedReferenceIndex("reference/ref-v3.json", "sha-ok")).toBeNull();

    await writeCachedReferenceIndex("reference/ref-v3.json", "sha-ok", original);

    const hit = await readCachedReferenceIndex("reference/ref-v3.json", "sha-ok");
    expect(hit).not.toBeNull();
    expect(hit?.words).toEqual(original.words);

    // Mismatched sha256 invalidates cache hit.
    expect(await readCachedReferenceIndex("reference/ref-v3.json", "sha-other")).toBeNull();

    // Mutate stored schemaVersion to verify schema-version guard.
    const rawMap = stores.get(TILAWA_REF_INDEX_DB_NAME) as unknown as Map<
      string,
      Map<string, { schemaVersion: number }>
    >;
    const storedRecord = rawMap.get("indexes")?.get("reference/ref-v3.json");
    if (storedRecord) storedRecord.schemaVersion = 999;
    expect(await readCachedReferenceIndex("reference/ref-v3.json", "sha-ok")).toBeNull();

    await clearCachedReferenceIndex();
    expect(deletedDbs).toEqual([TILAWA_REF_INDEX_DB_NAME]);
    expect(await readCachedReferenceIndex("reference/ref-v3.json", "sha-ok")).toBeNull();
  });
});
