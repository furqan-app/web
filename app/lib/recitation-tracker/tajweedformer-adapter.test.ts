import { describe, expect, it, vi } from "vitest";
import {
  createTajweedFormerTrackerEngine,
  mapTajweedFormerError,
  probeTajweedFormerFallback,
  type TajweedFormerChunkLike,
  type TajweedFormerClientLike,
  type TajweedFormerHeadsLike,
  type TajweedFormerReferenceFormLike,
  type TajweedFormerReferenceWordLike,
  type TajweedFormerSessionLike,
  type TajweedFormerSdkLike,
} from "./tajweedformer-adapter";
import type {
  DownloadProgress,
  EngineStatus,
  RawPositionUpdate,
  TrackerEngineCallbacks,
} from "./types";

function makeCallbacks() {
  return {
    onStatus: vi.fn(),
    onProgress: vi.fn(),
    onModelReady: vi.fn(),
    onSharingAvailable: vi.fn(),
    onPosition: vi.fn(),
    onChecker: vi.fn(),
    onError: vi.fn(),
    onSessionEnded: vi.fn(),
  } satisfies TrackerEngineCallbacks;
}

const DEFAULT_WORD_1 = [2, 31, 3, 32];
const DEFAULT_WORD_2 = [4, 31, 5, 33];

function createFakeSdk(
  options: {
    cachedBytes?: number;
    referenceDownloaded?: boolean;
    finish?: TajweedFormerSessionLike["finish"];
    chunks?:
      Iterable<TajweedFormerChunkLike> | AsyncIterable<TajweedFormerChunkLike>;
    words?: (
      surah: number,
      ayah: number,
    ) => Promise<TajweedFormerReferenceWordLike[]>;
    crossAyah?: (
      surah: number,
      ayah: number,
    ) => Promise<{
      previous: TajweedFormerReferenceFormLike[];
      next: TajweedFormerReferenceFormLike[];
    }>;
  } = {},
) {
  const finish = vi.fn(
    options.finish ??
      (async (): Promise<TajweedFormerHeadsLike> => ({
        get: () => null,
        names: [],
      })),
  );
  const cancel = vi.fn(async () => undefined);
  const chunks = options.chunks ?? [
    {
      startMs: 0,
      endMs: 500,
      decoded: {
        settled: 9,
        tokens: [
          ...DEFAULT_WORD_1,
          1, // wordBar between words — must be stripped cleanly!
          ...DEFAULT_WORD_2,
        ].map((id, i) => ({
          id,
          firstMs: i * 40,
          peakMs: i * 40 + 20,
          lastMs: i * 40 + 35,
        })),
      },
    },
  ];
  const session: TajweedFormerSessionLike = {
    chunks: {
      async *[Symbol.asyncIterator]() {
        for await (const chunk of chunks) yield chunk;
      },
    },
    finish,
    cancel,
  };
  const fetch = vi.fn(async () => undefined);
  const words = vi.fn(
    options.words ??
      (async (surah: number, ayah: number) => {
        if (surah === 1 && ayah === 1) {
          return [
            { index: 0, units: DEFAULT_WORD_1, flags: [], madd: [], forms: [] },
            { index: 1, units: DEFAULT_WORD_2, flags: [], madd: [], forms: [] },
          ];
        }
        return [];
      }),
  );
  const crossAyah = vi.fn(
    options.crossAyah ?? (async () => ({ previous: [], next: [] })),
  );
  const listen = vi.fn(async () => session);
  const removeModels = vi.fn(async () => undefined);
  const close = vi.fn(async () => undefined);
  const storage = vi.fn(async () => ({
    models:
      options.cachedBytes === 0
        ? []
        : [
            {
              version: "4.1.2",
              build: "test-build",
              bytes: options.cachedBytes ?? 56_000_000,
            },
          ],
  }));
  const prefetch = vi.fn(
    async (opts?: {
      onProgress?: (p: { bytesDone: number; bytesTotal: number }) => void;
      version?: string;
    }) => {
      opts?.onProgress?.({ bytesDone: 28_000_000, bytesTotal: 56_000_000 });
      opts?.onProgress?.({ bytesDone: 56_000_000, bytesTotal: 56_000_000 });
    },
  );
  const sharing = {
    isAvailable: true,
    isOn: false,
    setOn: vi.fn(async () => undefined),
    ask: vi.fn(async () => ({ yes: true })),
    delete: vi.fn(async () => undefined),
  };
  const model = {
    id: "test-model",
    version: "4.1.2",
    build: "test-build",
    reference: {
      isDownloaded: options.referenceDownloaded ?? true,
      fetch,
      words,
      crossAyah,
    },
    listen,
    close,
  };
  const client: TajweedFormerClientLike = {
    model: vi.fn(async () => model),
    storage,
    prefetch,
    removeModels,
    close,
    sharing,
  };
  const sdk: TajweedFormerSdkLike = {
    TajweedClient: { create: vi.fn(async () => client) },
  };
  return {
    sdk,
    client,
    model,
    crossAyah,
    session,
    finish,
    cancel,
    fetch,
    words,
    listen,
    storage,
    prefetch,
    removeModels,
    close,
    sharing,
  };
}

const bounds = {
  first: { surah: 1, ayah: 1, word: 1 },
  last: { surah: 1, ayah: 1, word: 2 },
};

describe("TajweedFormer adapter error mapping", () => {
  it("maps SDK failures to tracker error codes and connection needs", () => {
    expect(
      mapTajweedFormerError({
        name: "TajweedError",
        message: "offline",
        code: "needs_connection",
        errorCause: { needs: "lease" },
      }),
    ).toEqual({
      code: "needs-connection",
      message: "offline",
      needs: "lease",
    });
    expect(
      mapTajweedFormerError({ code: "microphone_denied", message: "no" }),
    ).toMatchObject({
      code: "mic-denied",
    });
    expect(
      mapTajweedFormerError({ code: "model_unavailable", message: "bad" }),
    ).toMatchObject({ code: "model-load-failed" });
    expect(
      mapTajweedFormerError({ code: "cancelled", message: "stop" }),
    ).toMatchObject({ code: "inference-failed" });
  });

  it("probes Tilawa fallback only when both model and runtime are cached", async () => {
    const ort = vi.fn(async () => true);
    const model = vi.fn(async () => false);
    await expect(
      probeTajweedFormerFallback({
        checkTilawaCached: model,
        checkTilawaOrtCached: ort,
      }),
    ).resolves.toBe(false);
    expect(ort).not.toHaveBeenCalled();

    await expect(
      probeTajweedFormerFallback({
        checkTilawaCached: async () => true,
        checkTilawaOrtCached: async () => true,
      }),
    ).resolves.toBe(true);
  });
});

describe("createTajweedFormerTrackerEngine", () => {
  it("streams an already-read same-page rewind without forward errors or stale acoustic neighbours", async () => {
    try {
      vi.resetModules();
      const judge = await import("./tajweedformer-judge");
      const evaluated: Parameters<typeof judge.evaluateCalibratedWord>[0][] =
        [];
      vi.spyOn(judge, "evaluateCalibratedWord").mockImplementation((input) => {
        evaluated.push(input);
        return [];
      });
      const { createTajweedFormerTrackerEngine: createEngine } =
        await import("./tajweedformer-adapter");
      const verseWords = (ayah: number) =>
        Array.from({ length: 4 }, (_, index) => {
          const base = ayah * 40 + index * 6;
          return {
            index,
            units: [base + 2, base + 3, base + 4, base + 5],
          };
        });
      const third = verseWords(3);
      const second = verseWords(2);
      const first = verseWords(1);
      const firstIds = first.flatMap((word) => word.units);
      const secondIds = second.flatMap((word) => word.units);
      const thirdIds = third.slice(0, 3).flatMap((word) => word.units);
      const initialIds = [...firstIds, ...secondIds, ...thirdIds];
      const rewindIds = first.slice(0, 2).flatMap((word) => word.units);
      const timed = (ids: number[]) =>
        ids.map((id, index) => ({
          id,
          firstMs: index * 40,
          peakMs: index * 40 + 20,
          lastMs: index * 40 + 35,
        }));
      const fake = createFakeSdk({
        chunks: [
          {
            startMs: 0,
            endMs: 400,
            decoded: {
              settled: firstIds.length,
              tokens: timed(firstIds),
            },
          },
          {
            startMs: 400,
            endMs: 800,
            decoded: {
              settled: firstIds.length + secondIds.length,
              tokens: timed([...firstIds, ...secondIds]),
            },
          },
          {
            startMs: 800,
            endMs: 1200,
            decoded: {
              settled: initialIds.length,
              tokens: timed(initialIds),
            },
          },
          {
            startMs: 1200,
            endMs: 1600,
            decoded: {
              settled: initialIds.length + rewindIds.length,
              tokens: timed([...initialIds, ...rewindIds]),
            },
          },
        ],
        words: async (surah, ayah) =>
          surah === 1 && ayah <= 8 ? verseWords(ayah) : [],
      });
      const callbacks = makeCallbacks();
      const engine = createEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => ({
          first: { surah: 1, ayah: 1, word: 1 },
          last: { surah: 1, ayah: 3, word: 4 },
        }),
        getActivePageWordBounds: () => ({
          first: { surah: 1, ayah: 1, word: 1 },
          last: { surah: 1, ayah: 3, word: 4 },
        }),
      });
      engine.setStrictness?.("strict");
      const handle = await engine.start({ mode: "passage" }, callbacks);
      await vi.waitFor(() =>
        expect(callbacks.onPosition).toHaveBeenCalledWith(
          expect.objectContaining({
            word: { surah: 1, ayah: 1, word: 2 },
          }),
        ),
      );
      expect(callbacks.onChecker).not.toHaveBeenCalledWith(
        expect.objectContaining({
          errorClass: expect.stringMatching(
            /^(wrong_word|omitted_word|skipped_passage)$/,
          ),
        }),
      );
      const repeatedFirst = evaluated.find(
        (input) => input.surah === 1 && input.ayah === 1 && input.index === 0,
      );
      expect(repeatedFirst).toMatchObject({
        prevUnits: undefined,
        nextUnits: first[1].units,
      });
      await handle.stop();
    } finally {
      vi.restoreAllMocks();
      vi.resetModules();
    }
  });

  it.each([
    {
      label: "omitted word advanced past by consecutive lookahead",
      errorClass: "omitted_word",
      interveningIds: [] as number[],
    },
    {
      label: "wrong word advanced past by consecutive lookahead",
      errorClass: "wrong_word",
      interveningIds: [90, 91, 92, 93],
    },
  ])(
    "replays and resolves an exposed same-page $label",
    async ({ errorClass, interveningIds }) => {
      const words = Array.from({ length: 5 }, (_, index) => {
        const base = index * 6;
        return [base + 2, base + 31, base + 3, base + 32, base + 4];
      });
      const initialIds = [...words[0], ...words[1]];
      const advancedIds = [
        ...initialIds,
        ...interveningIds,
        ...words[3],
        ...words[4],
      ];
      const correctedIds = [...advancedIds, ...words[2], ...words[3]];
      const timed = (ids: number[]) =>
        ids.map((id, index) => ({
          id,
          firstMs: index * 40,
          peakMs: index * 40 + 20,
          lastMs: index * 40 + 35,
        }));
      const fake = createFakeSdk({
        chunks: [
          {
            startMs: 0,
            endMs: 400,
            decoded: {
              settled: initialIds.length,
              tokens: timed(initialIds),
            },
          },
          {
            startMs: 400,
            endMs: 900,
            decoded: {
              settled: advancedIds.length,
              tokens: timed(advancedIds),
            },
          },
          {
            startMs: 900,
            endMs: 1400,
            decoded: {
              settled: correctedIds.length,
              tokens: timed(correctedIds),
            },
          },
        ],
        words: async (surah, ayah) =>
          surah === 1 && ayah === 1
            ? words.map((units, index) => ({ index, units }))
            : [],
      });
      const callbacks = makeCallbacks();
      const engine = createTajweedFormerTrackerEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => ({
          first: { surah: 1, ayah: 1, word: 1 },
          last: { surah: 1, ayah: 1, word: 5 },
        }),
        getActivePageWordBounds: () => ({
          first: { surah: 1, ayah: 1, word: 1 },
          last: { surah: 1, ayah: 1, word: 5 },
        }),
      });

      const handle = await engine.start({ mode: "passage" }, callbacks);
      await vi.waitFor(() =>
        expect(callbacks.onChecker).toHaveBeenCalledWith(
          expect.objectContaining({
            state: "resolved",
            errorClass,
            location: { surah: 1, ayah: 1, word: 3 },
          }),
        ),
      );

      const mistakeUpdates = callbacks.onChecker.mock.calls
        .map(([update]) => update)
        .filter((update) => update.errorClass === errorClass);
      expect(mistakeUpdates.map((update) => update.state)).toEqual([
        "confirmed",
        "resolved",
      ]);
      expect(callbacks.onPosition).toHaveBeenCalledWith(
        expect.objectContaining({
          word: { surah: 1, ayah: 1, word: 3 },
          deferPronunciationResolution: true,
        }),
      );
      await handle.stop();
    },
  );

  it("resolves an immediate held wrong word when the current word is recited cleanly", async () => {
    const words = Array.from({ length: 4 }, (_, index) => {
      const base = index * 6;
      return [base + 2, base + 31, base + 3, base + 32, base + 4];
    });
    const initialIds = [...words[0], ...words[1]];
    const wrongIds = [...initialIds, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99];
    const correctedIds = [...wrongIds, ...words[2], ...words[3]];
    const timed = (ids: number[]) =>
      ids.map((id, index) => ({
        id,
        firstMs: index * 40,
        peakMs: index * 40 + 20,
        lastMs: index * 40 + 35,
      }));
    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 400,
          decoded: { settled: initialIds.length, tokens: timed(initialIds) },
        },
        {
          startMs: 400,
          endMs: 800,
          decoded: { settled: wrongIds.length, tokens: timed(wrongIds) },
        },
        {
          startMs: 800,
          endMs: 1300,
          decoded: {
            settled: correctedIds.length,
            tokens: timed(correctedIds),
          },
        },
      ],
      words: async (surah, ayah) =>
        surah === 1 && ayah === 1
          ? words.map((units, index) => ({ index, units }))
          : [],
    });
    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 1, word: 4 },
      }),
      getActivePageWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 1, word: 4 },
      }),
    });

    const handle = await engine.start({ mode: "passage" }, callbacks);
    await vi.waitFor(() =>
      expect(callbacks.onChecker).toHaveBeenCalledWith(
        expect.objectContaining({
          state: "resolved",
          errorClass: "wrong_word",
          location: { surah: 1, ayah: 1, word: 3 },
        }),
      ),
    );
    expect(
      callbacks.onChecker.mock.calls
        .map(([update]) => update)
        .filter((update) => update.errorClass === "wrong_word")
        .map((update) => update.state),
    ).toEqual(["confirmed", "resolved"]);
    await handle.stop();
  });

  it("does not make unseen words before a mid-ayah lock eligible for rewind", async () => {
    const words = [
      [2, 31, 3, 32],
      [4, 31, 5, 33],
      [6, 32, 7, 34],
      [8, 33, 9, 35],
    ];
    const first = [...words[1], ...words[2], ...words[3]];
    const all = [...first, ...words[0], ...words[1]];
    const timed = (ids: number[]) =>
      ids.map((id, i) => ({
        id,
        firstMs: i * 40,
        peakMs: i * 40 + 20,
        lastMs: i * 40 + 35,
      }));
    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 600,
          decoded: { settled: first.length, tokens: timed(first) },
        },
        {
          startMs: 600,
          endMs: 1200,
          decoded: { settled: all.length, tokens: timed(all) },
        },
      ],
      words: async (surah, ayah) =>
        surah === 1 && ayah === 1
          ? words.map((units, index) => ({ index, units }))
          : [],
    });
    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        ...bounds,
        last: { surah: 1, ayah: 1, word: 4 },
      }),
      getActivePageWordBounds: () => ({
        ...bounds,
        last: { surah: 1, ayah: 1, word: 4 },
      }),
    });
    const handle = await engine.start({ mode: "passage" }, callbacks);
    await vi.waitFor(() => expect(callbacks.onPosition).toHaveBeenCalled());
    expect(callbacks.onPosition.mock.calls[0][0].word).toEqual({
      surah: 1,
      ayah: 1,
      word: 2,
    });
    expect(callbacks.onPosition).not.toHaveBeenCalledWith(
      expect.objectContaining({ word: { surah: 1, ayah: 1, word: 1 } }),
    );
    expect(callbacks.onChecker).not.toHaveBeenCalledWith(
      expect.objectContaining({
        errorClass: expect.stringMatching(
          /^(wrong_word|omitted_word|skipped_passage)$/,
        ),
      }),
    );
    await handle.stop();
  });

  it("never rewinds into the spread partner or emits errors for its hidden history", async () => {
    const pageOne = [
      [10, 11, 12, 13],
      [14, 15, 16, 17],
    ];
    const pageTwo = [
      [20, 21, 22, 23],
      [24, 25, 26, 27],
    ];
    const initial = pageTwo.flat();
    const hiddenPrior = pageOne.flat();
    const timed = (ids: number[]) =>
      ids.map((id, index) => ({
        id,
        firstMs: index * 40,
        peakMs: index * 40 + 20,
        lastMs: index * 40 + 35,
      }));
    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 500,
          decoded: { settled: initial.length, tokens: timed(initial) },
        },
        {
          startMs: 500,
          endMs: 1000,
          decoded: {
            settled: initial.length + hiddenPrior.length,
            tokens: timed([...initial, ...hiddenPrior]),
          },
        },
      ],
      words: async (surah, ayah) => {
        const source =
          surah === 1 ? (ayah === 1 ? pageOne : ayah === 2 ? pageTwo : []) : [];
        return source.map((units, index) => ({ index, units }));
      },
    });
    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 2, word: 2 },
      }),
      getActivePageWordBounds: () => ({
        first: { surah: 1, ayah: 2, word: 1 },
        last: { surah: 1, ayah: 2, word: 2 },
      }),
    });
    const handle = await engine.start({ mode: "passage" }, callbacks);
    await vi.waitFor(() =>
      expect(callbacks.onPosition).toHaveBeenCalledWith(
        expect.objectContaining({
          word: { surah: 1, ayah: 2, word: 2 },
        }),
      ),
    );
    expect(callbacks.onPosition).not.toHaveBeenCalledWith(
      expect.objectContaining({
        word: expect.objectContaining({ ayah: 1 }),
      }),
    );
    expect(callbacks.onChecker).not.toHaveBeenCalledWith(
      expect.objectContaining({
        errorClass: expect.stringMatching(
          /^(wrong_word|omitted_word|skipped_passage)$/,
        ),
      }),
    );
    await handle.stop();
  });

  it("keeps normal forward page turnover and rejects rewind into the page just left", async () => {
    const firstPage = [
      [10, 11, 12, 13],
      [14, 15, 16, 17],
    ];
    const secondPage = [
      [20, 21, 22, 23],
      [24, 25, 26, 27],
    ];
    const firstIds = firstPage.flat();
    const secondIds = secondPage.flat();
    const timed = (ids: number[]) =>
      ids.map((id, index) => ({
        id,
        firstMs: index * 40,
        peakMs: index * 40 + 20,
        lastMs: index * 40 + 35,
      }));
    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 500,
          decoded: { settled: firstIds.length, tokens: timed(firstIds) },
        },
        {
          startMs: 500,
          endMs: 1000,
          decoded: {
            settled: firstIds.length + secondIds.length,
            tokens: timed([...firstIds, ...secondIds]),
          },
        },
        {
          startMs: 1000,
          endMs: 1500,
          decoded: {
            settled: firstIds.length * 2 + secondIds.length,
            tokens: timed([...firstIds, ...secondIds, ...firstIds]),
          },
        },
      ],
      words: async (surah, ayah) => {
        const source =
          surah === 1
            ? ayah === 1
              ? firstPage
              : ayah === 2
                ? secondPage
                : []
            : [];
        return source.map((units, index) => ({ index, units }));
      },
    });
    let activePage = 1;
    const callbacks = makeCallbacks();
    callbacks.onPosition.mockImplementation((update: RawPositionUpdate) => {
      if (update.word?.ayah === 2) activePage = 2;
    });
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 2, word: 2 },
      }),
      getActivePageWordBounds: () =>
        activePage === 1
          ? {
              first: { surah: 1, ayah: 1, word: 1 },
              last: { surah: 1, ayah: 1, word: 2 },
            }
          : {
              first: { surah: 1, ayah: 2, word: 1 },
              last: { surah: 1, ayah: 2, word: 2 },
            },
    });
    const handle = await engine.start({ mode: "passage" }, callbacks);
    await vi.waitFor(() => expect(activePage).toBe(2));
    const emittedAyahs = callbacks.onPosition.mock.calls
      .map(([update]) => update.word?.ayah)
      .filter((ayah): ayah is number => ayah !== undefined);
    const firstSecondPageIndex = emittedAyahs.indexOf(2);
    expect(firstSecondPageIndex).toBeGreaterThanOrEqual(0);
    expect(emittedAyahs.slice(firstSecondPageIndex)).not.toContain(1);
    expect(callbacks.onChecker).not.toHaveBeenCalledWith(
      expect.objectContaining({
        errorClass: expect.stringMatching(
          /^(wrong_word|omitted_word|skipped_passage)$/,
        ),
      }),
    );
    await handle.stop();
  });

  it("continues across a decoder gap without reporting or grading the unverified spans", async () => {
    vi.resetModules();
    const judge = await import("./tajweedformer-judge");
    const evaluate = vi
      .spyOn(judge, "evaluateCalibratedWord")
      .mockReturnValue([]);
    const { createTajweedFormerTrackerEngine: createEngine } =
      await import("./tajweedformer-adapter");
    try {
      const units = [
        [4, 31, 5, 32, 6],
        [7, 33, 8, 32, 9],
        [2, 32, 26, 31],
        [24, 34, 27, 31],
        [15, 17, 31, 21, 34],
        [2, 34, 9, 31, 25, 31],
        [28, 31, 26, 36, 7, 31],
        [28, 31, 2, 34, 24, 31],
      ];
      const prefix = [...units[0], ...units[1], 2, 32, 26];
      const tail = [
        31,
        15,
        17,
        31,
        21,
        9,
        31,
        25,
        31,
        ...units[6],
        ...units[7],
      ];
      const lookaheadPage = {
        ...bounds,
        last: { surah: 1, ayah: 1, word: units.length },
      };
      const fake = createFakeSdk({
        chunks: [0, 2, 4, 5, 7, 11, 13, 15, tail.length].map((length) => {
          const ids = [...prefix, ...tail.slice(0, length)];
          return {
            endMs: ids.length * 40 + 120,
            decoded: {
              settled: ids.length,
              tokens: ids.map((id, index) => ({
                id,
                firstMs: index * 40,
                lastMs: index * 40 + 35,
              })),
            },
          };
        }),
        words: async (surah, ayah) =>
          surah === 1 && ayah === 1
            ? units.map((word, index) => ({
                index,
                units: word,
                forms:
                  index === 2
                    ? [{ start: "wasl", end: "waqf", units: [2, 32, 26] }]
                    : [],
              }))
            : [],
      });
      const callbacks = makeCallbacks();
      const engine = createEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => lookaheadPage,
        getActivePageWordBounds: () => lookaheadPage,
      });
      engine.setStrictness?.("strict");
      const handle = await engine.start({ mode: "passage" }, callbacks);
      await vi.waitFor(() =>
        expect(callbacks.onPosition).toHaveBeenCalledWith(
          expect.objectContaining({ word: { surah: 1, ayah: 1, word: 8 } }),
        ),
      );
      await handle.stop();
      expect(callbacks.onChecker).not.toHaveBeenCalled();
      const evaluated = evaluate.mock.calls.map(([input]) => input.index);
      expect(evaluated).toContain(6);
      expect(evaluated).not.toContain(3);
      expect(evaluated).not.toContain(4);
      expect(evaluated).not.toContain(5);
    } finally {
      vi.restoreAllMocks();
      vi.resetModules();
    }
  });

  it("resolves a repeated pronunciation finding only after its acoustic site passes", async () => {
    try {
      vi.resetModules();
      const judge = await import("./tajweedformer-judge");
      let firstWordChecks = 0;
      const evaluate = vi
        .spyOn(judge, "evaluateCalibratedWord")
        .mockImplementation((input) => {
          if (input.index !== 0) return [];
          firstWordChecks++;
          if (firstWordChecks === 2) return [];
          if (firstWordChecks < 4) {
            return [
              {
                id: `tajweed:${input.sessionTag}:1:1:1:madd-1`,
                location: "1:1:1",
                ref: { surah: 1, ayah: 1, word: 1 },
                errorClass: "madd_short",
                severity: "tajweed",
                confidence: 0.9,
              },
            ];
          }
          input.onEvaluatedSite?.("madd-1");
          return [];
        });
      const { createTajweedFormerTrackerEngine: createEngine } =
        await import("./tajweedformer-adapter");
      const words = [
        DEFAULT_WORD_1,
        DEFAULT_WORD_2,
        [6, 32, 7, 34],
        [8, 33, 9, 35],
      ];
      const cycle = [...words[0], ...words[1], ...words[2]];
      const chunks = [1, 2, 3, 4].map((n) => {
        const ids = Array.from({ length: n }, () => cycle).flat();
        return {
          startMs: (n - 1) * 600,
          endMs: n * 600,
          decoded: {
            settled: ids.length,
            tokens: ids.map((id, i) => ({
              id,
              firstMs: i * 40,
              peakMs: i * 40 + 20,
              lastMs: i * 40 + 35,
            })),
          },
        };
      });
      const fake = createFakeSdk({
        chunks,
        words: async (surah, ayah) =>
          surah === 1 && ayah === 1
            ? words.map((units, index) => ({ index, units }))
            : [],
      });
      const callbacks = makeCallbacks();
      const engine = createEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => ({
          ...bounds,
          last: { surah: 1, ayah: 1, word: 4 },
        }),
      });
      engine.setStrictness?.("strict");
      const handle = await engine.start({ mode: "passage" }, callbacks);
      await vi.waitFor(() => expect(firstWordChecks).toBe(4));
      expect(
        callbacks.onChecker.mock.calls
          .map(([update]) => update)
          .filter((update) => update.errorClass === "madd_short")
          .map((update) => update.state),
      ).toEqual(["confirmed", "confirmed", "resolved"]);
      const wordOneCalls = evaluate.mock.calls
        .map(([input]) => input)
        .filter((input) => input.index === 0);
      expect(wordOneCalls[1].prevUnits).toBeUndefined();
      const lastWordBeforeRewind = evaluate.mock.calls
        .map(([input]) => input)
        .find((input) => input.index === 2);
      expect(lastWordBeforeRewind?.nextUnits).toBeUndefined();
      await handle.stop();
    } finally {
      vi.restoreAllMocks();
      vi.resetModules();
    }
  });

  it.each(["cons_sub", "cons_del"] as const)(
    "keeps a judge wrong_word through a decoded retry until the %s site passes",
    async (siteClass) => {
      try {
        vi.resetModules();
        const judge = await import("./tajweedformer-judge");
        let firstWordChecks = 0;
        vi.spyOn(judge, "evaluateCalibratedWord").mockImplementation(
          (input) => {
            if (input.index !== 0) return [];
            firstWordChecks++;
            if (firstWordChecks <= 2) {
              return [
                {
                  id: `tajweed:${input.sessionTag}:1:1:1:site-${siteClass}`,
                  location: "1:1:1",
                  ref: { surah: 1, ayah: 1, word: 1 },
                  errorClass: "wrong_word",
                  severity: "major",
                  confidence: 0.9,
                  detail: { ruleKey: siteClass, severity: "major" },
                },
              ];
            }
            input.onEvaluatedSite?.(`site-${siteClass}`);
            return [];
          },
        );
        const { createTajweedFormerTrackerEngine: createEngine } =
          await import("./tajweedformer-adapter");
        const words = [
          DEFAULT_WORD_1,
          DEFAULT_WORD_2,
          [6, 32, 7, 34],
          [8, 33, 9, 35],
        ];
        const cycle = [...words[0], ...words[1], ...words[2]];
        const chunks = [1, 2, 3].map((n) => {
          const ids = Array.from({ length: n }, () => cycle).flat();
          return {
            startMs: (n - 1) * 600,
            endMs: n * 600,
            decoded: {
              settled: ids.length,
              tokens: ids.map((id, i) => ({
                id,
                firstMs: i * 40,
                peakMs: i * 40 + 20,
                lastMs: i * 40 + 35,
              })),
            },
          };
        });
        const fake = createFakeSdk({
          chunks,
          words: async (surah, ayah) =>
            surah === 1 && ayah === 1
              ? words.map((units, index) => ({ index, units }))
              : [],
        });
        const callbacks = makeCallbacks();
        const engine = createEngine({
          key: "qlk_test",
          loadSdk: async () => fake.sdk,
          getActiveWordBounds: () => ({
            ...bounds,
            last: { surah: 1, ayah: 1, word: 4 },
          }),
          getActivePageWordBounds: () => ({
            ...bounds,
            last: { surah: 1, ayah: 1, word: 4 },
          }),
        });
        engine.setStrictness?.("strict");

        const handle = await engine.start({ mode: "passage" }, callbacks);
        await vi.waitFor(() => expect(firstWordChecks).toBe(3));
        expect(
          callbacks.onChecker.mock.calls
            .map(([update]) => update)
            .filter(
              (update) =>
                update.errorClass === "wrong_word" &&
                update.location.word === 1,
            )
            .map((update) => update.state),
        ).toEqual(["confirmed", "confirmed", "resolved"]);
        await handle.stop();
      } finally {
        vi.restoreAllMocks();
        vi.resetModules();
      }
    },
  );

  it.each([
    { observed: [21, 34, 27, 35, 27], exact: true },
    { observed: [21, 34, 27, 35, 28], exact: false },
  ])(
    "passes only an exact aligned waqf match to the word judge ($exact)",
    async ({ observed, exact }) => {
      try {
        vi.resetModules();
        const judge = await import("./tajweedformer-judge");
        const evaluate = vi
          .spyOn(judge, "evaluateCalibratedWord")
          .mockReturnValue([]);
        const aligner = await import("./tajweedformer-aligner");
        const align = vi.spyOn(aligner, "stepLockedWordAlignment");
        const { createTajweedFormerTrackerEngine: createDevEngine } =
          await import("./tajweedformer-adapter");
        const anchor = [2, 31, 3, 32];
        const waqf = [21, 34, 27, 35, 27];
        const wasl = [...waqf, 32];
        const next = [4, 31, 5, 33];
        const tokens = [...anchor, ...observed, ...next].map((id, i) => ({
          id,
          firstMs: i * 40,
          peakMs: i * 40 + 20,
          lastMs: i * 40 + 35,
        }));
        const fake = createFakeSdk({
          chunks: [
            {
              startMs: 0,
              endMs: 1000,
              speech: true,
              decoded: { settled: tokens.length, tokens },
            },
          ],
          words: async (surah, ayah) =>
            surah === 1 && ayah === 1
              ? [
                  { index: 0, units: anchor },
                  {
                    index: 1,
                    units: wasl,
                    forms: [{ start: "wasl", end: "waqf", units: waqf }],
                  },
                  { index: 2, units: next },
                ]
              : [],
        });
        const engine = createDevEngine({
          key: "qlk_test",
          loadSdk: async () => fake.sdk,
          getActiveWordBounds: () => ({
            ...bounds,
            last: { surah: 1, ayah: 1, word: 3 },
          }),
        });
        engine.setStrictness?.("strict");
        const callbacks = makeCallbacks();
        const handle = await engine.start({ mode: "passage" }, callbacks);
        await vi.waitFor(() =>
          expect(evaluate).toHaveBeenCalledWith(
            expect.objectContaining({
              surah: 1,
              ayah: 1,
              index: 1,
              matchedWaqfForm: exact,
              pausedAfter: false,
            }),
          ),
        );
        expect(
          align.mock.results.flatMap((result) => result.value.events),
        ).toContainEqual(
          expect.objectContaining({
            type: "match",
            aligned: expect.objectContaining({
              location: "1:1:2",
              matchedWaqfForm: true,
              similarity: exact ? 1 : 0.8,
            }),
          }),
        );
        await handle.stop();
        evaluate.mockRestore();
      } finally {
        vi.restoreAllMocks();
        vi.resetModules();
      }
    },
  );

  it("records chunk speech states and timestamps only in the development log", async () => {
    const devWindow: { __FQ_TF_LOG__?: Array<Record<string, unknown>> } = {};
    vi.stubEnv("NODE_ENV", "development");
    vi.stubGlobal("window", devWindow);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      vi.resetModules();
      const { createTajweedFormerTrackerEngine: createDevEngine } =
        await import("./tajweedformer-adapter");
      const tokens = [...DEFAULT_WORD_1, ...DEFAULT_WORD_2].map((id, i) => ({
        id,
        firstMs: i * 40,
        peakMs: i * 40 + 20,
        lastMs: i * 40 + 35,
      }));
      const decoded = { settled: tokens.length, tokens };
      const fake = createFakeSdk({
        chunks: [
          { startMs: 0, endMs: 320, speech: true, decoded },
          { startMs: 320, endMs: 640, speech: false, decoded },
          { startMs: 640, endMs: 960, decoded },
        ],
      });
      const engine = createDevEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => bounds,
      });
      engine.setStrictness?.("strict");
      const handle = await engine.start({ mode: "passage" }, makeCallbacks());
      await vi.waitFor(() =>
        expect(
          devWindow.__FQ_TF_LOG__?.filter(
            (entry) => entry.kind === "speech_chunk",
          ),
        ).toHaveLength(3),
      );
      expect(
        devWindow.__FQ_TF_LOG__?.filter(
          (entry) => entry.kind === "speech_chunk",
        ),
      ).toMatchObject([
        { startMs: 0, endMs: 320, speech: true },
        { startMs: 320, endMs: 640, speech: false },
        { startMs: 640, endMs: 960, speech: null },
      ]);
      const alignmentStep = devWindow.__FQ_TF_LOG__?.find(
        (entry) => entry.kind === "alignment_step",
      );
      expect(alignmentStep).toMatchObject({
        rawSettled: tokens.length,
        filteredSettled: tokens.length,
        raw: {
          total: tokens.length,
          startIndex: 0,
          endIndex: tokens.length,
          truncated: false,
        },
        filtered: {
          total: tokens.length,
          startIndex: 0,
          endIndex: tokens.length,
          truncated: false,
        },
        alignment: {
          stateBefore: { cursor: 0, consumedTokens: 0 },
          stateAfter: { cursor: 2, consumedTokens: tokens.length },
        },
      });
      expect(
        (
          alignmentStep?.raw as {
            tokens: Array<Record<string, unknown>>;
          }
        ).tokens[0],
      ).toMatchObject({
        id: DEFAULT_WORD_1[0],
        firstMs: 0,
        lastMs: 35,
      });
      expect(
        (
          alignmentStep?.alignment as {
            iterations: Array<Record<string, unknown>>;
          }
        ).iterations[0],
      ).toMatchObject({
        current: {
          location: "1:1:1",
          units: DEFAULT_WORD_1,
        },
        direct: {
          similarity: 1,
          startOffset: 0,
          endOffset: DEFAULT_WORD_1.length,
        },
        decisions: [
          {
            type: "match",
            location: "1:1:1",
            reason: "direct_match",
          },
        ],
      });
      await handle.stop();
      expect(devWindow.__FQ_TF_LOG__).toContainEqual(
        expect.objectContaining({
          kind: "judge",
          gapToNextMs: 5,
          gapSource: "matched",
          nextWordMs: [160, 315],
          pausedAfter: false,
          maybePausedAfter: false,
        }),
      );
    } finally {
      info.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("does not create TajweedFormer diagnostics in production", async () => {
    const prodWindow: { __FQ_TF_LOG__?: Array<Record<string, unknown>> } = {};
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("window", prodWindow);
    try {
      vi.resetModules();
      const { createTajweedFormerTrackerEngine: createProdEngine } =
        await import("./tajweedformer-adapter");
      const fake = createFakeSdk();
      const callbacks = makeCallbacks();
      const engine = createProdEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => bounds,
      });
      const handle = await engine.start({ mode: "passage" }, callbacks);
      await vi.waitFor(() => expect(callbacks.onPosition).toHaveBeenCalled());
      expect(prodWindow.__FQ_TF_LOG__).toBeUndefined();
      await handle.stop();
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("bounds the development log and per-entry token evidence", async () => {
    const devWindow: { __FQ_TF_LOG__?: Array<Record<string, unknown>> } = {};
    vi.stubEnv("NODE_ENV", "development");
    vi.stubGlobal("window", devWindow);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      vi.resetModules();
      const { createTajweedFormerTrackerEngine: createDevEngine } =
        await import("./tajweedformer-adapter");
      const timed = (ids: number[], startMs: number) =>
        ids.map((id, index) => ({
          id,
          firstMs: startMs + index * 10,
          peakMs: startMs + index * 10 + 5,
          lastMs: startMs + index * 10 + 9,
        }));
      const baseIds = [...DEFAULT_WORD_1, ...DEFAULT_WORD_2];
      const chunks = Array.from({ length: 211 }, (_, index) => {
        const startMs = index * 320;
        const ids = index === 0 ? baseIds : [...baseIds, ...Array(100).fill(0)];
        return {
          startMs,
          endMs: startMs + 320,
          speech: true,
          decoded: {
            settled: ids.length,
            tokens: timed(ids, startMs),
          },
        };
      });
      const fake = createFakeSdk({ chunks });
      const engine = createDevEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => bounds,
      });
      const handle = await engine.start({ mode: "passage" }, makeCallbacks());
      const finalEndMs = chunks[chunks.length - 1].endMs;
      await vi.waitFor(() =>
        expect(
          devWindow.__FQ_TF_LOG__?.some(
            (entry) =>
              entry.kind === "speech_chunk" && entry.endMs === finalEndMs,
          ),
        ).toBe(true),
      );

      expect(devWindow.__FQ_TF_LOG__).toHaveLength(400);
      const truncatedStep = devWindow.__FQ_TF_LOG__?.find((entry) => {
        if (entry.kind !== "alignment_step") return false;
        const raw = entry.raw as { truncated?: boolean } | undefined;
        return raw?.truncated === true;
      });
      expect(truncatedStep).toBeDefined();
      expect(truncatedStep?.raw).toMatchObject({
        total: 108,
        truncated: true,
      });
      expect(
        (
          truncatedStep?.raw as {
            tokens: unknown[];
          }
        ).tokens,
      ).toHaveLength(64);
      expect(truncatedStep?.filtered).toMatchObject({
        total: baseIds.length,
        truncated: false,
      });
      await handle.stop();
    } finally {
      info.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("does not load the SDK or model until explicit prewarm/start", async () => {
    const fake = createFakeSdk();
    const loadSdk = vi.fn(async () => fake.sdk);
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk,
    });
    expect(loadSdk).not.toHaveBeenCalled();
    expect(fake.client.model).not.toHaveBeenCalled();

    await engine.prewarm?.();
    expect(loadSdk).toHaveBeenCalledTimes(1);
    expect(fake.client.model).toHaveBeenCalledTimes(1);
  });

  it("streams real download progress via client.prefetch when model is not yet cached", async () => {
    const fake = createFakeSdk({ cachedBytes: 0, referenceDownloaded: true });
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => bounds,
    });
    const callbacks = makeCallbacks();
    const handle = await engine.start({ mode: "free" }, callbacks);

    expect(fake.prefetch).toHaveBeenCalledTimes(1);
    const statuses = callbacks.onStatus.mock.calls.map(
      (c) => c[0] as EngineStatus,
    );
    expect(statuses).toContain("downloading");
    expect(statuses.indexOf("downloading")).toBeLessThan(
      statuses.indexOf("warming-up"),
    );
    expect(statuses.indexOf("warming-up")).toBeLessThan(
      statuses.indexOf("listening"),
    );

    const progressFractions = callbacks.onProgress.mock.calls.map(
      (c) => (c[0] as DownloadProgress).fraction,
    );
    expect(progressFractions).toContain(0.5);
    expect(progressFractions).toContain(1);

    await handle.stop();
  });

  it("downloads the reference pack when undownloaded and reports sharing/model callbacks", async () => {
    const fake = createFakeSdk({ referenceDownloaded: false });
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => bounds,
    });
    const callbacks = makeCallbacks();
    const handle = await engine.start({ mode: "free" }, callbacks);
    await vi.waitFor(() => {
      expect(callbacks.onSharingAvailable).toHaveBeenCalledWith(fake.client);
    });
    expect(fake.fetch).toHaveBeenCalledTimes(1);
    expect(callbacks.onModelReady).toHaveBeenCalledWith({
      id: "test-model",
      version: "4.1.2",
      tier: "full",
      backend: "cpu",
    });
    expect(fake.listen).toHaveBeenCalledWith(
      expect.objectContaining({
        endOnSilenceMs: 0,
        heads: expect.arrayContaining([
          "log_probs",
          "inter1_log_probs",
          "timing_log_probs",
          "gem",
        ]),
      }),
    );
    await handle.stop();
    expect(callbacks.onSessionEnded).toHaveBeenCalledWith({ completed: true });
    expect(fake.finish).toHaveBeenCalledTimes(1);
  });

  it("emits mapped Furqan positions and keeps matched words error-free in easy mode", async () => {
    const fake = createFakeSdk();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => bounds,
    });
    const callbacks = makeCallbacks();
    const handle = await engine.start({ mode: "free" }, callbacks);
    await vi.waitFor(() => {
      expect(callbacks.onPosition).toHaveBeenCalled();
    });
    const updates = callbacks.onPosition.mock.calls.map(
      (call) => call[0] as RawPositionUpdate,
    );
    expect(
      updates.some(
        (u) =>
          u.state === "locked" && u.word?.surah === 1 && u.word?.word === 1,
      ),
    ).toBe(true);
    expect(
      updates.some(
        (u) =>
          u.state === "locked" && u.word?.surah === 1 && u.word?.word === 2,
      ),
    ).toBe(true);
    expect(callbacks.onChecker).not.toHaveBeenCalled();
    await handle.stop();
  });

  it("uses SDK cross-ayah forms to align both boundary words", async () => {
    const anchorUnits = Array.from({ length: 24 }, (_, i) => (i % 36) + 2);
    const previousWaslUnits = [...anchorUnits];
    previousWaslUnits[previousWaslUnits.length - 1] = 37;
    const nextWaslUnits = [34, 35, 36, 37];
    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 1_200,
          decoded: {
            settled: 29,
            tokens: [...previousWaslUnits, 1, ...nextWaslUnits].map(
              (id, i) => ({
                id,
                firstMs: i * 40,
                peakMs: i * 40 + 20,
                lastMs: i * 40 + 35,
              }),
            ),
          },
        },
      ],
      words: async (surah, ayah) =>
        surah === 69 && ayah === 2
          ? [
              { index: 0, units: anchorUnits, flags: [], madd: [], forms: [] },
              {
                index: 1,
                units: DEFAULT_WORD_2,
                flags: [],
                madd: [],
                forms: [],
              },
            ]
          : [],
      crossAyah: async (surah, ayah) =>
        surah === 69 && ayah === 2
          ? {
              previous: [
                {
                  start: "wasl",
                  end: "wasl",
                  mode: "plain",
                  crossAyah: true,
                  wajh: null,
                  units: previousWaslUnits,
                },
              ],
              next: [
                {
                  start: "wasl",
                  end: "wasl",
                  mode: "plain",
                  crossAyah: true,
                  wajh: null,
                  units: nextWaslUnits,
                },
              ],
            }
          : { previous: [], next: [] },
    });
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 69, ayah: 2, word: 1 },
        last: { surah: 69, ayah: 2, word: 2 },
      }),
    });
    const callbacks = makeCallbacks();
    const handle = await engine.start({ mode: "free" }, callbacks);

    await vi.waitFor(() => {
      const updates = callbacks.onPosition.mock.calls.map(
        (call) => call[0] as RawPositionUpdate,
      );
      expect(
        updates.some(
          (update) =>
            update.state === "locked" &&
            update.word?.surah === 69 &&
            update.word.ayah === 2 &&
            update.word.word === 1,
        ),
      ).toBe(true);
    });
    const updates = callbacks.onPosition.mock.calls.map(
      (call) => call[0] as RawPositionUpdate,
    );
    expect(
      updates.some(
        (update) =>
          update.state === "locked" &&
          update.word?.surah === 69 &&
          update.word.ayah === 2 &&
          update.word.word === 2,
      ),
    ).toBe(true);
    expect(fake.crossAyah).toHaveBeenCalledWith(69, 2);
    await handle.stop();
  });

  it.each([
    {
      speech: true,
      short: false,
      nextArrives: true,
      flagsBeforeNext: false,
      flagsAfterNext: false,
    },
    {
      speech: true,
      short: true,
      nextArrives: true,
      flagsBeforeNext: false,
      flagsAfterNext: true,
    },
    {
      speech: false,
      short: true,
      nextArrives: true,
      flagsBeforeNext: true,
      flagsAfterNext: true,
    },
    {
      speech: undefined,
      short: true,
      nextArrives: false,
      flagsBeforeNext: false,
      flagsAfterNext: false,
    },
  ])(
    "judges a short word after context is available (speech=$speech, short=$short)",
    async ({ speech, short, nextArrives, flagsBeforeNext, flagsAfterNext }) => {
      const anchor = Array.from({ length: 24 }, (_, i) => i + 2);
      const target = [26, 34];
      const next = [4, 31, 5, 34, 7, 33];
      const token = (id: number, firstMs: number) => ({
        id,
        firstMs,
        peakMs: firstMs + 20,
        lastMs: firstMs + 35,
      });
      const prefix = [
        ...anchor.map((id, i) => token(id, i * 40)),
        token(target[0], 1040),
        token(target[1], 1120),
      ];
      const nextTimes =
        speech === false
          ? [4480, 4520, 4560, 4600, 4640, 4680]
          : [1280, 1360, 1440, 1520, 4600, 4680];
      const tokens = [
        ...prefix,
        ...next.map((id, i) => token(id, nextTimes[i])),
      ];
      const evidence = new Map(
        (nextArrives ? tokens : prefix).map(({ id, firstMs }) => [firstMs, id]),
      );
      if (short) evidence.set(1120, 31);
      const chunk = (
        startMs: number,
        endMs: number,
        holdsSpeech: boolean | undefined,
        decoded: typeof tokens,
      ): TajweedFormerChunkLike => {
        const frames = (endMs - startMs) / 40;
        const classes = 38;
        const values = new Float32Array(frames * classes).fill(-12);
        for (let f = 0; f < frames; f++) {
          const ms = startMs + f * 40;
          const id = evidence.get(ms) ?? 0;
          values[f * classes + id] = -0.05;
          if (id !== 0) values[f * classes] = ms === nextTimes[1] ? -8 : -3;
          if (ms === 1120 && !short) values[f * classes + 31] = -2;
        }
        return {
          startMs,
          endMs,
          speech: holdsSpeech,
          decoded: { settled: decoded.length, tokens: decoded },
          heads: {
            get: (name) =>
              name === "log_probs" || name === "inter1_log_probs"
                ? { frameMs: 40, frames, classes, values }
                : null,
          },
        };
      };
      const callbacks = makeCallbacks();
      const targetRef = { surah: 69, ayah: 2, word: 2 };
      const targetFlagged = () =>
        callbacks.onChecker.mock.calls.some(
          ([update]) =>
            update.state === "confirmed" &&
            update.location.surah === targetRef.surah &&
            update.location.ayah === targetRef.ayah &&
            update.location.word === targetRef.word &&
            update.detail?.ruleKey === "long_to_short",
        );
      const whileWaiting = vi.fn();
      const afterNext = vi.fn();
      const fake = createFakeSdk({
        chunks: (async function* () {
          yield chunk(0, 1280, true, prefix);
          yield chunk(1280, 4480, speech, prefix);
          whileWaiting(
            callbacks.onPosition.mock.calls.some(
              ([update]) =>
                update.state === "locked" &&
                update.word?.surah === targetRef.surah &&
                update.word.ayah === targetRef.ayah &&
                update.word.word === targetRef.word,
            ),
            targetFlagged(),
          );
          if (nextArrives) yield chunk(4480, 4800, true, tokens);
          afterNext(targetFlagged());
        })(),
        words: async (surah, ayah) =>
          surah === 69 && ayah === 2
            ? [anchor, target, next].map((units, index) => ({ index, units }))
            : [],
      });
      const engine = createTajweedFormerTrackerEngine({
        key: "qlk_test",
        loadSdk: async () => fake.sdk,
        getActiveWordBounds: () => ({
          first: { ...targetRef, word: 1 },
          last: { ...targetRef, word: 3 },
        }),
      });
      engine.setStrictness?.("strict");
      const handle = await engine.start({ mode: "passage" }, callbacks);
      await vi.waitFor(() => expect(afterNext).toHaveBeenCalled());
      expect(whileWaiting).toHaveBeenCalledWith(true, flagsBeforeNext);
      expect(afterNext).toHaveBeenCalledWith(flagsAfterNext);
      expect(callbacks.onError).not.toHaveBeenCalled();
      await handle.stop();
      expect(targetFlagged()).toBe(short);
    },
  );

  it("rejects start with the mapped tracker error when client creation fails", async () => {
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => ({
        TajweedClient: {
          create: vi.fn(async () => {
            throw Object.assign(new Error("connect"), {
              code: "needs_connection",
              errorCause: { needs: "model" },
            });
          }),
        },
      }),
    });
    const callbacks = makeCallbacks();
    await expect(engine.start({}, callbacks)).rejects.toMatchObject({
      code: "needs-connection",
      needs: "model",
    });
  });

  it("clears the model cache via client.removeModels and exposes sharing", async () => {
    const fake = createFakeSdk();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
    });
    await expect(engine.getSharing?.()).resolves.toBe(fake.sharing);
    await engine.clearCache?.();
    expect(fake.removeModels).toHaveBeenCalledTimes(1);
  });

  it("allows partner-page midpoint and end-of-page restarts while rejecting prior page after crossing and preserving DOM cursor updates", async () => {
    const { getActiveMushafPageWordBounds } = await import(
      "@/app/contexts/MemorizationContext"
    );
    const { RevealGate } = await import("@/app/lib/recitation-tracker/gate");
    const { createMemorizationDomController } = await import(
      "@/app/lib/recitation-tracker/dom-controller"
    );

    const page53Words = [
      [10, 31, 11, 32, 12],
      [13, 31, 14, 32, 15],
    ];
    const page54Words = [
      [21, 31, 4, 31, 22, 31, 3, 31, 24, 31, 27, 34], // 3:37:1
      [11, 31, 3, 33, 27, 34], // 3:37:2
      [3, 32, 22, 31, 3, 36, 24, 32, 26], // 3:37:3
      [7, 31, 13, 31, 26, 32], // 3:37:4 (final word of simulated page 54)
    ];
    const page55Words = [
      [27, 33, 26, 34, 24, 32, 23, 31], // 3:38:1 (first word of page 55)
      [9, 31, 19, 34, 5, 31], // 3:38:2
    ];

    // Mock a real double-page spread (anchor = 53, visible partner = 54) plus mounted next panel (55-56).
    const makeWordEl = (loc: string) => {
      const classes = new Set<string>(["fq-qword"]);
      return {
        getAttribute: (name: string) => (name === "data-fq-word" ? loc : null),
        classList: {
          add: (...tokens: string[]) => tokens.forEach((t) => classes.add(t)),
          remove: (...tokens: string[]) =>
            tokens.forEach((t) => classes.delete(t)),
          contains: (token: string) => classes.has(token),
        },
        matches: (sel: string) => sel === ".fq-qword[data-fq-word]",
      };
    };
    const wordElements = new Map<string, ReturnType<typeof makeWordEl>>();
    for (const loc of [
      "3:29:1",
      "3:29:2",
      "3:37:1",
      "3:37:2",
      "3:37:3",
      "3:37:4",
      "3:38:1",
      "3:38:2",
    ]) {
      wordElements.set(loc, makeWordEl(loc));
    }

    const makeSpreadContainer = (
      locs: string[],
      partner: boolean,
    ) => ({
      classList: {
        contains: (token: string) => partner && token === "fq-safha-partner",
      },
      getClientRects: () => ({ length: 1 }),
      querySelectorAll: () => locs.map((loc) => wordElements.get(loc)!),
    });
    const nextPanel = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div"
          ? [makeSpreadContainer(["3:38:1", "3:38:2"], false)]
          : [],
    };
    const currentPanel = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div"
          ? [
              makeSpreadContainer(["3:29:1", "3:29:2"], false),
              makeSpreadContainer(
                ["3:37:1", "3:37:2", "3:37:3", "3:37:4"],
                true,
              ),
            ]
          : [],
    };
    const prevPanel = {
      querySelectorAll: () => [],
    };
    const pagerDom = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-reader-panel" ? [nextPanel, currentPanel, prevPanel] : [],
    };

    const domRoot = {
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      querySelectorAll: (selector: string) => {
        if (selector === ".fq-qword[data-fq-word]") {
          return Array.from(wordElements.values());
        }
        const matched: ReturnType<typeof makeWordEl>[] = [];
        for (const [loc, el] of Array.from(wordElements.entries())) {
          if (selector.includes(`"${loc}"`)) matched.push(el);
        }
        return matched;
      },
    };
    const domController = createMemorizationDomController({ root: domRoot });
    domController.activate();
    const gate = new RevealGate({
      wordMapper: (ref) => ref,
      getActiveWordBounds: () => ({
        first: { surah: 3, ayah: 29, word: 1 },
        last: { surah: 3, ayah: 38, word: 2 },
      }),
    });

    const timed = (ids: number[], startMs = 0) =>
      ids.map((id, i) => ({
        id,
        firstMs: startMs + i * 40,
        peakMs: startMs + i * 40 + 20,
        lastMs: startMs + i * 40 + 35,
        confidence: 0.99,
      }));

    // 1) Read all of page 54 (3:37:1..4) -> cursor now sits at expected 3:38:1 (page 55).
    const chunk1 = page54Words.flat();
    // 2) Restart from 3:37:1..2 while still on page 54 (DOM temporarily returns null on chunk 2 to test transition preservation!).
    const chunk2 = [...chunk1, ...page54Words[0], ...page54Words[1]];
    // 3) Finish 3:37:3..4 and genuinely cross onto 3:38:1 (page 55).
    const chunk3 = [
      ...chunk2,
      ...page54Words[2],
      ...page54Words[3],
      ...page55Words[0],
    ];
    // 4) Try reciting 3:37:1..2 (page 54) AFTER crossing to page 55 -> MUST be rejected!
    const chunk4 = [...chunk3, ...page54Words[0], ...page54Words[1]];

    let simulateUiTransition = false;
    const fake = createFakeSdk({
      chunks: (async function* () {
        yield {
          startMs: 0,
          endMs: 1500,
          speech: true,
          decoded: { settled: chunk1.length, tokens: timed(chunk1) },
        };
        simulateUiTransition = true;
        yield {
          startMs: 1500,
          endMs: 2600,
          speech: true,
          decoded: { settled: chunk2.length, tokens: timed(chunk2) },
        };
        simulateUiTransition = false;
        yield {
          startMs: 2600,
          endMs: 4000,
          speech: true,
          decoded: { settled: chunk3.length, tokens: timed(chunk3) },
        };
        yield {
          startMs: 4000,
          endMs: 5200,
          speech: true,
          decoded: { settled: chunk4.length, tokens: timed(chunk4) },
        };
      })(),
      words: async (surah, ayah) => {
        if (surah !== 3) return [];
        const list =
          ayah === 29
            ? page53Words
            : ayah === 37
              ? page54Words
              : ayah === 38
                ? page55Words
                : [];
        return list.map((units, index) => ({ index, units }));
      },
    });

    const cursorTrace: Array<string | null> = [];
    const callbacks = makeCallbacks();
    callbacks.onPosition.mockImplementation((update: RawPositionUpdate) => {
      for (const ev of gate.handlePosition(update)) {
        domController.applyEvent(ev);
      }
      cursorTrace.push(domController.getState().activeCurrentLocation);
    });
    callbacks.onChecker.mockImplementation((update) => {
      for (const ev of gate.handleChecker(update)) {
        domController.applyEvent(ev);
      }
    });

    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 3, ayah: 29, word: 1 },
        last: { surah: 3, ayah: 37, word: 4 },
      }),
      getActivePageWordBounds: (ref) =>
        simulateUiTransition ? null : getActiveMushafPageWordBounds(pagerDom, ref),
    });

    const handle = await engine.start({ mode: "passage" }, callbacks);
    await vi.waitFor(() => expect(cursorTrace).toContain("3:38:1"));

    // End-of-page restart on partner page 54 moved the actual DOM cursor back to 3:37:1 (even during UI transition).
    const firstEndIdx = cursorTrace.indexOf("3:37:4");
    const firstNextPageIdx = cursorTrace.indexOf("3:38:1");
    expect(firstEndIdx).toBeGreaterThanOrEqual(0);
    expect(firstNextPageIdx).toBeGreaterThan(firstEndIdx);
    expect(cursorTrace.slice(firstEndIdx + 1, firstNextPageIdx)).toContain(
      "3:37:1",
    );

    // After genuinely matching 3:38:1 on page 55, reciting 3:37:1..2 never rewinds back to page 54.
    expect(cursorTrace.slice(firstNextPageIdx + 1)).not.toContain("3:37:1");
    expect(domController.getState().activeCurrentLocation).toBe("3:38:1");
    expect(domController.getState().errorLocations).toEqual([]);
    expect(callbacks.onChecker).not.toHaveBeenCalled();

    await handle.stop();
    domController.dispose();
  });

  it("keeps unread partial-ayah words and hidden prior ayahs on the partner page ineligible", async () => {
    const { getActiveMushafPageWordBounds } = await import(
      "@/app/contexts/MemorizationContext"
    );
    const hiddenAyah = [
      [10, 31, 11, 32, 12],
      [13, 31, 14, 32, 15],
    ]; // 3:36:1..2 (same partner page 54, never read)
    const partialAyah = [
      [21, 31, 4, 31, 22, 31, 3, 31], // 3:37:1 (unread before mid-ayah lock)
      [11, 31, 3, 33, 27, 34], // 3:37:2 (unread before mid-ayah lock)
      [3, 32, 22, 31, 3, 36, 24, 32], // 3:37:3 (lock starts here)
      [7, 31, 13, 31, 26, 32], // 3:37:4
      [28, 31, 2, 31, 25, 3, 31, 4], // 3:37:5
    ];
    const makeWordNode = (loc: string) => ({
      getAttribute: (name: string) => (name === "data-fq-word" ? loc : null),
      classList: { contains: () => false },
    });
    const doubleSpreadRoot = {
      querySelectorAll: (sel: string) =>
        sel === ".fq-spread > div"
          ? [
              {
                classList: { contains: () => false },
                getClientRects: () => ({ length: 1 }),
                querySelectorAll: () => [
                  makeWordNode("3:29:1"),
                  makeWordNode("3:29:2"),
                ],
              },
              {
                classList: {
                  contains: (token: string) => token === "fq-safha-partner",
                },
                getClientRects: () => ({ length: 1 }),
                querySelectorAll: () => [
                  makeWordNode("3:36:1"),
                  makeWordNode("3:37:5"),
                ],
              },
            ]
          : [],
    };
    const timed = (ids: number[]) =>
      ids.map((id, i) => ({
        id,
        firstMs: i * 40,
        peakMs: i * 40 + 20,
        lastMs: i * 40 + 35,
        confidence: 0.99,
      }));
    const startIds = [...partialAyah[2], ...partialAyah[3], ...partialAyah[4]];
    const unreadAttemptIds = [
      ...startIds,
      ...partialAyah[0],
      ...partialAyah[1],
      ...hiddenAyah[0],
      ...hiddenAyah[1],
    ];
    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 1000,
          speech: true,
          decoded: { settled: startIds.length, tokens: timed(startIds) },
        },
        {
          startMs: 1000,
          endMs: 2200,
          speech: true,
          decoded: {
            settled: unreadAttemptIds.length,
            tokens: timed(unreadAttemptIds),
          },
        },
      ],
      words: async (surah, ayah) => {
        if (surah !== 3) return [];
        const src =
          ayah === 36 ? hiddenAyah : ayah === 37 ? partialAyah : [];
        return src.map((units, index) => ({ index, units }));
      },
    });
    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 3, ayah: 29, word: 1 },
        last: { surah: 3, ayah: 37, word: 5 },
      }),
      getActivePageWordBounds: (ref) =>
        getActiveMushafPageWordBounds(doubleSpreadRoot, ref),
    });

    const handle = await engine.start({ mode: "passage" }, callbacks);
    await vi.waitFor(() =>
      expect(callbacks.onPosition).toHaveBeenCalledWith(
        expect.objectContaining({ word: { surah: 3, ayah: 37, word: 5 } }),
      ),
    );
    const emittedLocs = callbacks.onPosition.mock.calls.map(
      ([u]) => `${u.word?.surah}:${u.word?.ayah}:${u.word?.word}`,
    );
    expect(emittedLocs).not.toContain("3:37:1");
    expect(emittedLocs).not.toContain("3:37:2");
    expect(emittedLocs).not.toContain("3:36:1");
    expect(emittedLocs).not.toContain("3:36:2");
    expect(callbacks.onChecker).not.toHaveBeenCalled();
    await handle.stop();
  });

  it("flushes a retried active-mistake word after 900ms of silence instead of waiting 3.2s", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    let word2Checks = 0;
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        if (input.index !== 1) return [];
        word2Checks++;
        if (word2Checks === 1) {
          return [
            {
              id: `tajweed:${input.sessionTag}:1:1:2:site-vowel_sub`,
              location: "1:1:2",
              ref: { surah: 1, ayah: 1, word: 2 },
              errorClass: "short_vowel",
              severity: "major",
              confidence: 0.9,
            },
          ];
        }
        input.onEvaluatedSite?.("site-vowel_sub");
        return [];
      });

    const { createTajweedFormerTrackerEngine: createEngine } =
      await import("./tajweedformer-adapter");

    const words = [
      DEFAULT_WORD_1,
      DEFAULT_WORD_2,
      [6, 32, 7, 34],
      [8, 33, 9, 35],
    ];
    const pass1 = [...words[0], ...words[1], ...words[2]];
    const timed = (ids: number[], startMs: number) =>
      ids.map((id, i) => ({
        id,
        firstMs: startMs + i * 40,
        peakMs: startMs + i * 40 + 20,
        lastMs: startMs + i * 40 + 35,
      }));
    const pass1Tokens = timed(pass1, 0);
    const retryTokens = [
      ...pass1Tokens,
      ...timed(words[1], 1200),
    ];
    const retryLastMs = retryTokens[retryTokens.length - 1].lastMs;

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 900,
          speech: true,
          decoded: { settled: pass1Tokens.length, tokens: pass1Tokens },
        },
        {
          startMs: 1200,
          endMs: retryLastMs + 80,
          speech: true,
          decoded: { settled: retryTokens.length, tokens: retryTokens },
        },
        // 1000ms of silence (< 3200ms standard timeout, >= 900ms active-mistake retry flush)
        {
          startMs: retryLastMs + 80,
          endMs: retryLastMs + 1020,
          speech: false,
          decoded: { settled: retryTokens.length, tokens: retryTokens },
        },
      ],
      words: async (surah, ayah) =>
        surah === 1 && ayah === 1
          ? words.map((units, index) => ({ index, units }))
          : [],
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 1, word: 4 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(callbacks.onChecker).toHaveBeenCalledWith(
        expect.objectContaining({
          state: "resolved",
          location: { surah: 1, ayah: 1, word: 2 },
        }),
      );
    });
    expect(word2Checks).toBe(2);
    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("keeps pausedAfter false across a >1050ms continuous-speech idgham bridge (3:46:5 wakahlan wamina) while preserving true silent pauses", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    const observedPauseByWordIndex = new Map<number, boolean>();
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        observedPauseByWordIndex.set(input.index, Boolean(input.pausedAfter));
        return [];
      });

    const { createTajweedFormerTrackerEngine: createEngine } =
      await import("./tajweedformer-adapter");

    const words = [
      DEFAULT_WORD_1,
      [28, 31, 23, 31, 27, 24, 31], // وَكَهْلًا (wasl idgham form)
      [28, 31, 25, 32, 26, 31], // وَمِنَ
      [15, 34, 24, 32, 7, 35, 26], // ٱلصَّالِحِينَ
    ];
    const timed = (ids: number[], startMs: number) =>
      ids.map((id, i) => ({
        id,
        firstMs: startMs + i * 40,
        peakMs: startMs + i * 40 + 20,
        lastMs: startMs + i * 40 + 35,
      }));
    const w0 = timed(words[0], 0);
    const w1 = timed(words[1], 400); // ends at 675ms
    const w2 = timed(words[2], 1955); // 1280ms later (continuous speech idgham ghunna!)
    const w3 = timed(words[3], 3500); // 1300ms later (actual silent pause!)

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 700,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        // Continuous active speech across the 1280ms idgham bridge (NO silence!)
        {
          startMs: 700,
          endMs: 1100,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        {
          startMs: 1100,
          endMs: 1500,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        {
          startMs: 1500,
          endMs: 2300,
          speech: true,
          decoded: {
            settled: w0.length + w1.length + w2.length,
            tokens: [...w0, ...w1, ...w2],
          },
        },
        // Genuine silent pause (>= 1050ms with speech: false) between w2 and w3
        {
          startMs: 2300,
          endMs: 3450,
          speech: false,
          decoded: {
            settled: w0.length + w1.length + w2.length,
            tokens: [...w0, ...w1, ...w2],
          },
        },
        {
          startMs: 3450,
          endMs: 4100,
          speech: true,
          decoded: {
            settled: w0.length + w1.length + w2.length + w3.length,
            tokens: [...w0, ...w1, ...w2, ...w3],
          },
        },
      ],
      words: async (surah, ayah) =>
        surah === 1 && ayah === 1
          ? words.map((units, index) => ({ index, units }))
          : [],
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 1, word: 4 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(observedPauseByWordIndex.has(1)).toBe(true);
      expect(observedPauseByWordIndex.has(2)).toBe(true);
    });
    // Word 1 (1280ms continuous-speech idgham bridge) stayed wasl (pausedAfter = false).
    expect(observedPauseByWordIndex.get(1)).toBe(false);
    // Word 2 (true silent pause with speech: false) stayed waqf (pausedAfter = true).
    expect(observedPauseByWordIndex.get(2)).toBe(true);

    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("keeps maybePausedAfter true on a 1000ms ayah-end breath pause containing a 320ms silent chunk (2:143:45 rahim)", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    let observedRahim: { pausedAfter: boolean; maybePausedAfter: boolean } | null =
      null;
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        if (input.surah === 2 && input.ayah === 143 && input.index === 1) {
          observedRahim = {
            pausedAfter: Boolean(input.pausedAfter),
            maybePausedAfter: Boolean(input.maybePausedAfter),
          };
        }
        return [];
      });

    const { createTajweedFormerTrackerEngine: createEngine } =
      await import("./tajweedformer-adapter");

    const wordsAyah143 = [
      DEFAULT_WORD_1,
      [11, 31, 7, 35, 25], // رَّحِيمٌ (waqf)
    ];
    const wordsAyah144 = [
      [22, 31, 9, 26, 31, 11, 34], // قَدْ نَرَىٰ
      [4, 31, 22, 31, 24, 33, 3, 31],
    ];
    const timed = (ids: number[], startMs: number) =>
      ids.map((id, i) => ({
        id,
        firstMs: startMs + i * 40,
        peakMs: startMs + i * 40 + 20,
        lastMs: startMs + i * 40 + 35,
      }));
    const w0 = timed(wordsAyah143[0], 70000);
    const w1 = timed(wordsAyah143[1], 71120); // lastMs = 71315
    const w2 = timed(wordsAyah144[0], 72315); // 1000ms gap!

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 70000,
          endMs: 71360,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        // Breath tail (speech: true), 320ms silence (speech: false), onset breath (speech: true)
        {
          startMs: 71360,
          endMs: 71680,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        {
          startMs: 71680,
          endMs: 72000,
          speech: false,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        {
          startMs: 72000,
          endMs: 72320,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        {
          startMs: 72320,
          endMs: 72960,
          speech: true,
          decoded: {
            settled: w0.length + w1.length + w2.length,
            tokens: [...w0, ...w1, ...w2],
          },
        },
      ],
      words: async (surah, ayah) => {
        if (surah === 2 && ayah === 143) {
          return wordsAyah143.map((units, index) => ({ index, units }));
        }
        if (surah === 2 && ayah === 144) {
          return wordsAyah144.map((units, index) => ({ index, units }));
        }
        return [];
      },
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 143, word: 1 },
        last: { surah: 2, ayah: 144, word: 2 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(observedRahim).not.toBeNull();
    });
    expect(observedRahim).toEqual({
      pausedAfter: false,
      maybePausedAfter: true,
    });

    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("maps grouped muqatta'ah letters (`stoppableAfter: false`) to one QDC word and preserves full madd lazim tail window", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    const { createTajweedFormerTrackerEngine: createEngine } = await import(
      "./tajweedformer-adapter"
    );
    const observedCalls: Array<{
      index: number;
      furqanWord: number | undefined;
      mistakeIdSubTag: string | undefined;
      pausedAfter: boolean | undefined;
      timingEndMs: number | null;
    }> = [];
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        if (input.surah === 2 && input.ayah === 1) {
          observedCalls.push({
            index: input.index,
            furqanWord: input.furqanRef?.word,
            mistakeIdSubTag: input.mistakeIdSubTag,
            pausedAfter: input.pausedAfter,
            timingEndMs: input.timingLogProbs
              ? input.timingLogProbs.startMs +
                input.timingLogProbs.frames * input.timingLogProbs.frameMs
              : null,
          });
        }
        return [];
      });

    const alif = [2, 31, 24, 32, 21];
    const lam = [24, 34];
    const mim = [25, 35, 25];
    const dhalika = [10, 34, 24, 32, 23, 31];
    const toks = [
      ...alif.map((id, i) => ({
        id,
        firstMs: 3200 + i * 100,
        lastMs: 3240 + i * 100,
        confidence: 0.99,
      })),
      { id: 24, firstMs: 4040, lastMs: 4080, confidence: 0.99 },
      { id: 34, firstMs: 4120, lastMs: 5720, confidence: 0.99 },
      { id: 25, firstMs: 8280, lastMs: 8320, confidence: 0.99 },
      { id: 35, firstMs: 8360, lastMs: 8400, confidence: 0.99 },
      { id: 25, firstMs: 11080, lastMs: 11120, confidence: 0.99 },
      ...dhalika.map((id, i) => ({
        id,
        firstMs: 13480 + i * 100,
        lastMs: 13520 + i * 100,
        confidence: 0.99,
      })),
    ];

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 3200,
          endMs: 14400,
          speech: true,
          decoded: { settled: toks.length, tokens: toks, isFinal: true },
          heads: {
            get: (name: string) =>
              name === "timing_log_probs"
                ? {
                    frames: 560,
                    classes: 37,
                    values: new Float32Array(560 * 37),
                    frameMs: 20,
                  }
                : null,
          },
        },
      ],
      words: async (surah, ayah) => {
        if (surah === 2 && ayah === 1) {
          return [
            { index: 0, units: alif, stoppableAfter: false },
            {
              index: 1,
              units: lam,
              stoppableAfter: false,
              madd: [{ unit: 1, maddClass: "lazim", allowed: [6], canonical: 6 }],
            },
            { index: 2, units: mim, stoppableAfter: true },
          ];
        }
        if (surah === 2 && ayah === 2) {
          return [{ index: 0, units: dhalika, stoppableAfter: true }];
        }
        return [];
      },
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 1, word: 1 },
        last: { surah: 2, ayah: 2, word: 1 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(observedCalls.length).toBe(3);
    });
    // All three phonetic sub-words of `الٓمٓ` map to Furqan QDC word 1 with distinct sub-tags
    expect(observedCalls.map((c) => c.furqanWord)).toEqual([1, 1, 1]);
    expect(observedCalls.map((c) => c.mistakeIdSubTag)).toEqual(["p0", "p1", "p2"]);
    // `لام` (`index: 1`, `stoppableAfter: false`) is NOT marked pausedAfter and spans up to `ميم` (8240ms)
    expect(observedCalls[1]?.pausedAfter).toBe(false);
    expect(observedCalls[1]?.timingEndMs).toBeGreaterThanOrEqual(8200);

    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("backfills confirmed log_probs streaming blank-dropouts from inter1_log_probs without false omissions or CTC poisoning", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    const observedJudgeCalls: Array<{
      location: string;
      logProbsDropout: boolean;
      hasPrevUnits: boolean;
    }> = [];
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        observedJudgeCalls.push({
          location: `${input.surah}:${input.ayah}:${input.furqanRef?.word ?? input.index + 1}`,
          logProbsDropout: Boolean(input.logProbsDropout),
          hasPrevUnits: Boolean(input.prevUnits?.length),
        });
        return [];
      });

    const {
      createTajweedFormerTrackerEngine: createEngine,
      decodeInter1FallbackTokens,
    } = await import("./tajweedformer-adapter");

    // Helper: build a 40ms inter1_log_probs head tensor encoding `seq`
    const classes = 38;
    const makeInter1 = (seq: number[]) => {
      const values = new Float32Array(seq.length * classes).fill(-12);
      seq.forEach((id, f) => {
        values[f * classes + id] = -0.05;
      });
      return {
        frames: seq.length,
        classes,
        values,
        frameMs: 40,
      };
    };

    // Unit check on pure decoder helper
    const decodedUnit = decodeInter1FallbackTokens({
      startMs: 1000,
      ...makeInter1([0, 29, 29, 33, 1, 8, 34, 0]),
    });
    expect(decodedUnit.map((t) => t.id)).toEqual([29, 33, 8, 34]);

    // End-to-end streaming dropout simulation (modeled on Al-Husary 2:8->2:9):
    // 2:8 ends at 1200ms, 1.6s silence (1200..2800ms), then 2:9:1 (`يُخَٰدِعُونَ`)
    // is spoken during 2800..4400ms while `log_probs` emits ZERO tokens, and
    // `log_probs` wakes up on 2:9:2 (`ٱللَّهَ`) at 4600ms.
    const w8Last = [25, 33, 2, 25, 32, 26, 35, 26]; // بِمُؤۡمِنِينَ stem
    const w9_1 = [29, 33, 8, 34, 9, 32, 19, 36, 26, 31]; // يُخَٰدِعُونَ
    const w9_2 = [24, 34, 27, 31]; // ٱللَّهَ
    const w9_3 = [28, 31, 24, 31, 10, 35, 26, 31]; // وَٱلَّذِينَ

    const w8Toks = w8Last.map((id, i) => ({
      id,
      firstMs: 200 + i * 100,
      lastMs: 240 + i * 100,
      confidence: 0.99,
    }));
    const w9WakeToks = [
      ...w8Toks,
      ...w9_2.map((id, i) => ({
        id,
        firstMs: 4600 + i * 120,
        lastMs: 4640 + i * 120,
        confidence: 0.99,
      })),
      ...w9_3.map((id, i) => ({
        id,
        firstMs: 5300 + i * 100,
        lastMs: 5340 + i * 100,
        confidence: 0.99,
      })),
    ];

    const i1Chunk1 = makeInter1([29, 0, 33, 0, 8, 0, 34, 0]); // 2800..3120
    const i1Chunk2 = makeInter1([9, 0, 32, 0, 19, 0, 36, 0]); // 3120..3440
    const i1Chunk3 = makeInter1([26, 0, 31, 0, 0, 0, 0, 0]); // 3440..3760

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 1200,
          speech: true,
          decoded: { settled: w8Toks.length, tokens: w8Toks },
        },
        {
          startMs: 1200,
          endMs: 2800,
          speech: false,
          decoded: { settled: w8Toks.length, tokens: w8Toks },
        },
        {
          startMs: 2800,
          endMs: 3120,
          speech: true,
          decoded: { settled: w8Toks.length, tokens: w8Toks },
          heads: { get: (n: string) => (n === "inter1_log_probs" ? i1Chunk1 : null) },
        },
        {
          startMs: 3120,
          endMs: 3440,
          speech: true,
          decoded: { settled: w8Toks.length, tokens: w8Toks },
          heads: { get: (n: string) => (n === "inter1_log_probs" ? i1Chunk2 : null) },
        },
        {
          startMs: 3440,
          endMs: 3760,
          speech: true,
          decoded: { settled: w8Toks.length, tokens: w8Toks },
          heads: { get: (n: string) => (n === "inter1_log_probs" ? i1Chunk3 : null) },
        },
        {
          startMs: 3760,
          endMs: 4200,
          speech: true,
          decoded: { settled: w8Toks.length, tokens: w8Toks },
        },
        {
          startMs: 4200,
          endMs: 6500,
          speech: true,
          decoded: {
            settled: w9WakeToks.length,
            tokens: w9WakeToks,
            isFinal: true,
          },
        },
      ],
      words: async (surah, ayah) => {
        if (surah === 2 && ayah === 8) {
          return [{ index: 0, units: w8Last }];
        }
        if (surah === 2 && ayah === 9) {
          return [
            { index: 0, units: w9_1 },
            { index: 1, units: w9_2 },
            { index: 2, units: w9_3 },
          ];
        }
        return [];
      },
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 8, word: 1 },
        last: { surah: 2, ayah: 9, word: 3 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(observedJudgeCalls.some((c) => c.location === "2:9:1")).toBe(true);
      expect(observedJudgeCalls.some((c) => c.location === "2:9:2")).toBe(true);
    });

    // Zero omitted_word errors on 2:9:1 despite complete `log_probs` blank-dropout
    expect(callbacks.onChecker).not.toHaveBeenCalledWith(
      expect.objectContaining({ errorClass: "omitted_word" }),
    );
    const call9_1 = observedJudgeCalls.find((c) => c.location === "2:9:1");
    const call9_2 = observedJudgeCalls.find((c) => c.location === "2:9:2");
    expect(call9_1?.logProbsDropout).toBe(true);
    expect(call9_2?.logProbsDropout).toBe(false);
    // Neighbor 2:9:2 must not pull blank `log_probs` from dropout neighbor 2:9:1 as prevUnits
    expect(call9_2?.hasPrevUnits).toBe(false);

    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("keeps wasl/waqf competition open (pausedAfter=false, maybePausedAfter=true) across 1050-1800ms connected bridges with <1050ms silence (2:23:10 bisuratin min)", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    const observed = new Map<
      number,
      { pausedAfter: boolean; maybePausedAfter: boolean }
    >();
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        observed.set(input.index, {
          pausedAfter: Boolean(input.pausedAfter),
          maybePausedAfter: Boolean(input.maybePausedAfter),
        });
        return [];
      });

    const { createTajweedFormerTrackerEngine: createEngine } =
      await import("./tajweedformer-adapter");

    const words = [
      DEFAULT_WORD_1,
      [3, 32, 13, 36, 11, 31, 4, 32], // بِسُورَةٖ (wasl)
      [25, 32], // مِّن (wasl idgham)
      [25, 32, 5, 24, 32, 27, 35], // مِّثۡلِهِۦ
    ];
    const timed = (ids: number[], startMs: number) =>
      ids.map((id, i) => ({
        id,
        firstMs: startMs + i * 40,
        peakMs: startMs + i * 40 + 20,
        lastMs: startMs + i * 40 + 35,
      }));
    const w0 = timed(words[0], 0);
    const w1 = timed(words[1], 400); // lastMs = 715ms
    // 1120ms gap containing 640ms of SDK silence (<1050ms) and <1800ms total gap
    const w2 = timed(words[2], 1835); // ends at 1910ms
    // 2000ms gap (>=1800ms hard waqf pause) before w3
    const w3 = timed(words[3], 3910);

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 760,
          speech: true,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        // 640ms silence + 480ms active nasal hum across the 1120ms idgham bridge
        {
          startMs: 760,
          endMs: 1400,
          speech: false,
          decoded: { settled: w0.length + w1.length, tokens: [...w0, ...w1] },
        },
        {
          startMs: 1400,
          endMs: 2000,
          speech: true,
          decoded: {
            settled: w0.length + w1.length + w2.length,
            tokens: [...w0, ...w1, ...w2],
          },
        },
        {
          startMs: 2000,
          endMs: 3900,
          speech: false,
          decoded: {
            settled: w0.length + w1.length + w2.length,
            tokens: [...w0, ...w1, ...w2],
          },
        },
        {
          startMs: 3900,
          endMs: 4500,
          speech: true,
          decoded: {
            settled: w0.length + w1.length + w2.length + w3.length,
            tokens: [...w0, ...w1, ...w2, ...w3],
            isFinal: true,
          },
        },
      ],
      words: async (surah, ayah) =>
        surah === 2 && ayah === 23
          ? words.map((units, index) => ({ index, units }))
          : [],
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 23, word: 1 },
        last: { surah: 2, ayah: 23, word: 4 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(observed.has(1)).toBe(true);
      expect(observed.has(2)).toBe(true);
    });
    // Word 1 (1120ms bridge with only 640ms silence): wasl stays eligible alongside waqf
    expect(observed.get(1)).toEqual({
      pausedAfter: false,
      maybePausedAfter: true,
    });
    // Word 2 (2000ms genuine pause): hard waqf pause enforced
    expect(observed.get(2)?.pausedAfter).toBe(true);

    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("defaults attr_ghunna frameMs to 20ms and returns null from sliceHeadWindow on segment gaps or eviction", async () => {
    const { recordChunkHeads, sliceHeadWindow } = await import(
      "./tajweedformer-adapter"
    );
    const store = new Map();
    const makeChunk = (startMs: number) => ({
      startMs,
      endMs: startMs + 320,
      heads: {
        get: (name: string) =>
          name === "attr_ghunna"
            ? {
                frames: 16,
                classes: 5,
                values: new Float32Array(16 * 5).fill(0.2),
              }
            : null,
      },
    });

    // 1. Contiguous chunks -> attr_ghunna defaults to 20ms frameMs and slices cleanly
    recordChunkHeads(store, makeChunk(0));
    recordChunkHeads(store, makeChunk(320));
    const ok = sliceHeadWindow(store, "attr_ghunna", 0, 640);
    expect(ok).not.toBeNull();
    expect(ok?.frameMs).toBe(20);
    expect(ok?.frames).toBe(32);

    // 2. Gap between segments (640..1280 missing) -> returns null instead of concatenating
    recordChunkHeads(store, makeChunk(1280));
    const gapped = sliceHeadWindow(store, "attr_ghunna", 0, 1600);
    expect(gapped).toBeNull();

    // 3. Rolling eviction past 100 chunks -> requesting evicted startMs returns null
    const evictedStore = new Map();
    for (let i = 0; i < 105; i++) {
      recordChunkHeads(evictedStore, makeChunk(i * 320));
    }
    expect(sliceHeadWindow(evictedStore, "attr_ghunna", 320, 2000)).toBeNull();
    expect(
      sliceHeadWindow(evictedStore, "attr_ghunna", 2000, 2640),
    ).not.toBeNull();
  });

  it("enables waqf competition on brief ayah-end stops (>= 180ms) and adds a 2.0 margin on brief mid-ayah gaps (300-499ms)", async () => {
    vi.resetModules();
    const judgeModule = await import("./tajweedformer-judge");
    const observed = new Map<
      string,
      { maybePausedAfter?: boolean; waqfAcousticMargin?: number }
    >();
    const judgeSpy = vi
      .spyOn(judgeModule, "evaluateCalibratedWord")
      .mockImplementation((input) => {
        observed.set(`${input.surah}:${input.ayah}:${input.index + 1}`, {
          maybePausedAfter: input.maybePausedAfter,
          waqfAcousticMargin: input.waqfAcousticMargin,
        });
        return [];
      });

    const { createTajweedFormerTrackerEngine: createEngine } = await import(
      "./tajweedformer-adapter"
    );

    // Ayah 1: [w0, w1 (`أَحَدٌ`, ayah end)] -> 360ms brief stop -> Ayah 2: [w2, w3] with 360ms mid-ayah gap -> w4
    const w0Units = [22, 33, 24];
    const w1Units = [2, 31, 7, 31, 9, 33, 26];
    const w2Units = [24, 34, 27, 33];
    const w3Units = [15, 31, 25, 31, 9, 33];
    const mkToks = (units: number[], startMs: number) =>
      units.map((id, i) => ({
        id,
        firstMs: startMs + i * 40,
        lastMs: startMs + (i + 1) * 40,
        confidence: 0.99,
      }));
    const t0 = mkToks(w0Units, 200); // 200..320
    const t1 = mkToks(w1Units, 400); // 400..680
    // 360ms brief stop at ayah end (680 -> 1040)
    const t2 = mkToks(w2Units, 1040); // 1040..1200
    // 360ms brief mid-ayah gap (1200 -> 1560)
    const t3 = mkToks(w3Units, 1560); // 1560..1800

    const fake = createFakeSdk({
      chunks: [
        {
          startMs: 0,
          endMs: 1960,
          speech: true,
          decoded: {
            settled: t0.length + t1.length + t2.length + t3.length,
            tokens: [...t0, ...t1, ...t2, ...t3],
            isFinal: true,
          },
        },
      ],
      words: async (surah, ayah) => {
        if (surah === 112 && ayah === 1) {
          return [
            { index: 0, units: w0Units },
            {
              index: 1,
              units: w1Units,
              forms: [
                { start: "wasl", end: "wasl", units: w1Units, crossAyah: true },
                { start: "wasl", end: "waqf", units: [2, 31, 7, 31, 9] },
              ],
            },
          ];
        }
        if (surah === 112 && ayah === 2) {
          return [
            { index: 0, units: w2Units },
            { index: 1, units: w3Units },
          ];
        }
        return [];
      },
    });

    const callbacks = makeCallbacks();
    const engine = createEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 112, ayah: 1, word: 1 },
        last: { surah: 112, ayah: 2, word: 2 },
      }),
    });
    engine.setStrictness?.("strict");
    const handle = await engine.start({ mode: "passage" }, callbacks);

    await vi.waitFor(() => {
      expect(observed.has("112:1:2")).toBe(true);
      expect(observed.has("112:2:1")).toBe(true);
    });
    // Ayah end (`112:1:2`, 360ms brief stop): waqf competes with no extra margin!
    expect(observed.get("112:1:2")).toEqual({
      maybePausedAfter: true,
      waqfAcousticMargin: undefined,
    });
    // Mid-ayah (`112:2:1`, 360ms gap): waqf competes ONLY with 2.0-nat acoustic margin!
    expect(observed.get("112:2:1")).toEqual({
      maybePausedAfter: true,
      waqfAcousticMargin: 2,
    });

    judgeSpy.mockRestore();
    await handle.stop();
  });

  it("drains the final chunk emitted during session.finish() before closing stop()", async () => {
    const queue: TajweedFormerChunkLike[] = [];
    let ended = false;
    let pending: ((v: IteratorResult<TajweedFormerChunkLike>) => void) | null =
      null;
    const pushChunk = (chunk: TajweedFormerChunkLike) => {
      if (pending) {
        const res = pending;
        pending = null;
        res({ value: chunk, done: false });
      } else {
        queue.push(chunk);
      }
    };
    const closeStream = () => {
      ended = true;
      if (pending) {
        const res = pending;
        pending = null;
        res({ value: undefined, done: true });
      }
    };
    const chunks: AsyncIterable<TajweedFormerChunkLike> = {
      [Symbol.asyncIterator]: () => ({
        next: () => {
          const nextItem = queue.shift();
          if (nextItem !== undefined) {
            return Promise.resolve({ value: nextItem, done: false });
          }
          if (ended) return Promise.resolve({ value: undefined, done: true });
          return new Promise<IteratorResult<TajweedFormerChunkLike>>(
            (resolve) => {
              pending = resolve;
            },
          );
        },
      }),
    };

    const w0Units = [2, 31, 3, 32];
    const w1Units = [4, 31, 5, 33];
    const fake = createFakeSdk({
      words: async (surah, ayah) =>
        surah === 1 && ayah === 1
          ? [
              { index: 0, units: w0Units },
              { index: 1, units: w1Units },
            ]
          : [],
    });
    const fakeClient = await fake.sdk.TajweedClient.create({ key: "qlk_test" });
    const fakeModel = await fakeClient.model();
    fakeModel.listen = vi.fn(async () => ({
      chunks,
      finish: vi.fn(async () => {
        pushChunk({
          startMs: 0,
          endMs: 640,
          speech: true,
          decoded: {
            tokens: [...w0Units, ...w1Units].map((id, i) => ({
              id,
              firstMs: i * 60,
              lastMs: (i + 1) * 60,
            })),
            settled: w0Units.length + w1Units.length,
            isFinal: true,
          },
        });
        closeStream();
        return {};
      }),
      cancel: vi.fn(async () => {
        closeStream();
      }),
    }));

    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 1, word: 2 },
      }),
    });
    const handle = await engine.start({ mode: "passage" }, callbacks);
    await handle.stop();

    const posCalls = callbacks.onPosition.mock.calls as Array<
      [RawPositionUpdate]
    >;
    expect(posCalls.some(([u]) => u.state === "locked")).toBe(true);
    expect(callbacks.onSessionEnded).toHaveBeenCalledWith({ completed: true });
  });

  it("notifies idle and session ended when SDK stream closes unexpectedly", async () => {
    let closeStream!: () => void;
    const chunks: AsyncIterable<TajweedFormerChunkLike> = {
      [Symbol.asyncIterator]: () => ({
        next: () =>
          new Promise<IteratorResult<TajweedFormerChunkLike>>((resolve) => {
            closeStream = () => resolve({ value: undefined, done: true });
          }),
      }),
    };
    const fake = createFakeSdk();
    const fakeClient = await fake.sdk.TajweedClient.create({ key: "qlk_test" });
    const fakeModel = await fakeClient.model();
    fakeModel.listen = vi.fn(async () => ({
      chunks,
      finish: vi.fn(async () => ({})),
      cancel: vi.fn(async () => {}),
    }));

    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
    });
    await engine.start({ mode: "passage" }, callbacks);
    closeStream();

    await vi.waitFor(() => {
      expect(callbacks.onSessionEnded).toHaveBeenCalledWith({
        completed: false,
      });
    });
    expect(callbacks.onStatus).toHaveBeenLastCalledWith("idle");
  });

  it("loads intervening surahs for multi-surah pageBounds (e.g. 112-114 on page 604)", async () => {
    const requestedSurahs = new Set<number>();
    const fake = createFakeSdk({
      words: async (surah, ayah) => {
        requestedSurahs.add(surah);
        return [{ index: 0, units: [2, 31, 3], text: `${surah}:${ayah}` }];
      },
    });
    const fakeClient = await fake.sdk.TajweedClient.create({ key: "qlk_test" });
    const fakeModel = await fakeClient.model();
    let emitted = false;
    fakeModel.listen = vi.fn(async () => ({
      chunks: {
        async *[Symbol.asyncIterator]() {
          if (!emitted) {
            emitted = true;
            yield {
              startMs: 0,
              endMs: 320,
              speech: true,
              decoded: {
                tokens: [
                  { id: 2, firstMs: 0, lastMs: 80 },
                  { id: 31, firstMs: 80, lastMs: 160 },
                  { id: 3, firstMs: 160, lastMs: 240 },
                ],
                settled: 3,
                isFinal: false,
              },
            };
          }
        },
      },
      finish: vi.fn(async () => ({})),
      cancel: vi.fn(async () => {}),
    }));

    const callbacks = makeCallbacks();
    const engine = createTajweedFormerTrackerEngine({
      key: "qlk_test",
      loadSdk: async () => fake.sdk,
    });
    const handle = await engine.start(
      {
        mode: "passage",
        pageBounds: {
          first: { surah: 112, ayah: 1, word: 1 },
          last: { surah: 114, ayah: 6, word: 5 },
        },
      },
      callbacks,
    );

    await vi.waitFor(() => {
      expect(requestedSurahs.has(113)).toBe(true);
    });
    expect(requestedSurahs.has(112)).toBe(true);
    expect(requestedSurahs.has(114)).toBe(true);
    await handle.stop();
  });
});
