import { describe, expect, it } from "vitest";
import {
  alignWordsForVerse,
  editDistance,
  lockTajweedFormerPosition,
  normalizedSimilarity,
  scoreVerseAlignment,
  scoreVerseMatch,
  stepLockedWordAlignment,
  verseTokens,
  type ExpectedStreamWord,
  type StreamAlignerState,
  type StreamAlignmentEvent,
  type TajweedFormerDecodedToken,
  type TajweedFormerReferenceVerse,
} from "./tajweedformer-aligner";
import { buildTajweedFormerTrigramIndex } from "./tajweedformer-index";

const fatiha1: TajweedFormerReferenceVerse = {
  surah: 1,
  ayah: 1,
  words: [
    { index: 0, units: [1, 2, 3, 4] },
    { index: 1, units: [5, 6, 7, 8] },
    { index: 2, units: [9, 10, 11] },
  ],
};

const ahzab51: TajweedFormerReferenceVerse = {
  surah: 33,
  ayah: 51,
  words: [
    { index: 0, units: [40, 41, 42, 43] },
    { index: 1, units: [44, 45, 46, 47] },
  ],
};

function tok(ids: number[], startMs = 0): TajweedFormerDecodedToken[] {
  return ids.map((id, i) => ({
    id,
    firstMs: startMs + i * 40,
    peakMs: startMs + i * 40 + 20,
    lastMs: startMs + i * 40 + 35,
  }));
}

function makeStreamWords(): ExpectedStreamWord[] {
  return [
    {
      surah: 1,
      ayah: 1,
      wordIndex: 0,
      ref: { surah: 1, ayah: 1, word: 1 },
      location: "1:1:1",
      units: [1, 2, 3, 4],
    },
    {
      surah: 1,
      ayah: 1,
      wordIndex: 1,
      ref: { surah: 1, ayah: 1, word: 2 },
      location: "1:1:2",
      units: [5, 6, 7, 8],
    },
    {
      surah: 1,
      ayah: 1,
      wordIndex: 2,
      ref: { surah: 1, ayah: 1, word: 3 },
      location: "1:1:3",
      units: [9, 10, 11, 12],
    },
    {
      surah: 1,
      ayah: 2,
      wordIndex: 0,
      ref: { surah: 1, ayah: 2, word: 1 },
      location: "1:2:1",
      units: [13, 14, 15, 16],
    },
    {
      surah: 1,
      ayah: 2,
      wordIndex: 1,
      ref: { surah: 1, ayah: 2, word: 2 },
      location: "1:2:2",
      units: [17, 18, 19, 20],
    },
    {
      surah: 1,
      ayah: 2,
      wordIndex: 2,
      ref: { surah: 1, ayah: 2, word: 3 },
      location: "1:2:3",
      units: [21, 22, 23, 24],
    },
  ];
}

const falseOmissionReplayWords: ExpectedStreamWord[] = [
  ...Array.from({ length: 36 }, (_, index): ExpectedStreamWord => ({
    surah: 3,
    ayah: 33,
    wordIndex: index,
    ref: { surah: 3, ayah: 33, word: index + 1 },
    location: `3:33:${index + 1}`,
    units: [100 + index * 2, 101 + index * 2],
  })),
  {
    surah: 3,
    ayah: 34,
    wordIndex: 0,
    ref: { surah: 3, ayah: 34, word: 1 },
    location: "3:34:1",
    units: [10, 33, 11, 32, 29, 31, 4, 31, 25],
    forms: [
      {
        start: "ibtida",
        end: "wasl",
        units: [10, 33, 11, 32, 29, 31, 4, 31, 25],
      },
      { start: "ibtida", end: "waqf", units: [10, 33, 11, 32, 29, 31, 27] },
    ],
  },
  {
    surah: 3,
    ayah: 34,
    wordIndex: 1,
    ref: { surah: 3, ayah: 34, word: 2 },
    location: "3:34:2",
    units: [3, 31, 19, 16, 33, 27, 34],
  },
  {
    surah: 3,
    ayah: 34,
    wordIndex: 2,
    ref: { surah: 3, ayah: 34, word: 3 },
    location: "3:34:3",
    units: [25, 32, 25],
  },
  {
    surah: 3,
    ayah: 34,
    wordIndex: 3,
    ref: { surah: 3, ayah: 34, word: 4 },
    location: "3:34:4",
    units: [3, 31, 19, 16, 32],
    forms: [
      { start: "wasl", end: "wasl", units: [3, 31, 19, 16, 32] },
      { start: "wasl", end: "waqf", units: [3, 31, 19, 16] },
    ],
  },
  {
    surah: 3,
    ayah: 34,
    wordIndex: 4,
    ref: { surah: 3, ayah: 34, word: 5 },
    location: "3:34:5",
    units: [80, 81, 82, 83],
  },
];

const falseOmissionReplayPrefix: TajweedFormerDecodedToken[] = Array.from(
  { length: 169 },
  (_, index) => ({ id: 90, firstMs: index * 40, lastMs: index * 40 + 35 }),
);

const falseOmissionReplayTail: TajweedFormerDecodedToken[] = [
  {
    id: 10,
    name: "ذ",
    firstMs: 35240,
    peakMs: 35240,
    lastMs: 35240,
    confidence: 0.9938661979643377,
  },
  {
    id: 25,
    name: "م",
    firstMs: 36960,
    peakMs: 36960,
    lastMs: 36960,
    confidence: 0.9980634505393604,
  },
  {
    id: 3,
    name: "ب",
    firstMs: 37120,
    peakMs: 37120,
    lastMs: 37160,
    confidence: 0.9996128729886109,
  },
  {
    id: 31,
    name: "a",
    firstMs: 37200,
    peakMs: 37200,
    lastMs: 37200,
    confidence: 0.9994676780347047,
  },
  {
    id: 19,
    name: "ع",
    firstMs: 37320,
    peakMs: 37320,
    lastMs: 37320,
    confidence: 0.9996056922396608,
  },
  {
    id: 16,
    name: "ض",
    firstMs: 37520,
    peakMs: 37520,
    lastMs: 37520,
    confidence: 0.9957623092472996,
  },
  {
    id: 33,
    name: "u",
    firstMs: 37560,
    peakMs: 37600,
    lastMs: 37600,
    confidence: 0.9967763352306683,
  },
  {
    id: 27,
    name: "ه",
    firstMs: 37760,
    peakMs: 37760,
    lastMs: 37760,
    confidence: 0.9994725367704816,
  },
  {
    id: 34,
    name: "aa",
    firstMs: 37840,
    peakMs: 37880,
    lastMs: 37880,
    confidence: 0.9997930771146161,
  },
];

const stalledHistoryOccurrenceIds = [
  28, 31, 24, 34, 27, 33, 11, 31, 2, 36, 21, 33, 25, 3, 32, 24, 19, 32, 3, 34,
  9,
];

const stalledReplayPrefix: TajweedFormerDecodedToken[] = Array.from(
  { length: 184 },
  (_, index) => ({
    id: 90,
    firstMs: index * 40,
    peakMs: index * 40 + 20,
    lastMs: index * 40 + 35,
  }),
);

function makeStalledReplayWords(): ExpectedStreamWord[] {
  const priorContext = Array.from(
    { length: 72 },
    (_, index): ExpectedStreamWord => ({
      surah: 3,
      ayah: 29,
      wordIndex: index,
      ref: { surah: 3, ayah: 29, word: index + 1 },
      location: `3:29:${index + 1}`,
      units: [1000 + index * 2, 1001 + index * 2],
    }),
  );
  const word = (
    ayah: number,
    position: number,
    units: number[],
  ): ExpectedStreamWord => ({
    surah: 3,
    ayah,
    wordIndex: position - 1,
    ref: { surah: 3, ayah, word: position },
    location: `3:${ayah}:${position}`,
    units,
  });
  return [
    ...priorContext,
    word(30, 24, [28, 31, 24, 34, 27, 33]),
    word(30, 25, [11, 31, 2, 36, 21, 33, 25]),
    word(30, 26, [3, 32, 24, 19, 32, 3, 34, 9]),
    word(31, 1, [22, 33, 24]),
    word(31, 2, [2, 32, 30]),
    word(31, 3, [23, 33, 30, 4, 33, 25]),
    word(31, 4, [4, 33, 7, 32, 3, 36, 26, 31]),
    word(31, 5, [24, 34, 27, 31]),
    word(31, 6, [21, 31, 4, 31, 3, 32, 19, 36, 26, 35]),
    word(31, 7, [29, 33, 7, 3, 32, 3, 23, 33, 25, 33]),
    word(31, 8, [24, 34, 27, 33]),
    word(31, 9, [28, 31, 29, 31, 20, 21, 32, 11]),
    word(31, 10, [24, 31, 23, 33, 25]),
  ];
}

describe("TajweedFormer aligner", () => {
  it("computes Levenshtein edit distance and normalized similarity", () => {
    expect(editDistance([1, 2, 3], [1, 2, 3])).toBe(0);
    expect(editDistance([1, 2, 3], [1, 9, 3])).toBe(1);
    expect(normalizedSimilarity([1, 2, 3, 4], [1, 2, 3, 4])).toBe(1);
    expect(normalizedSimilarity([1, 2, 3, 4], [9, 8, 7, 6])).toBe(0);
  });

  it("flattens verse tokens and aligns reference word indexes to Furqan refs", () => {
    expect(verseTokens(fatiha1)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const aligned = alignWordsForVerse(fatiha1, 0.85);
    expect(aligned.map((w) => w.location)).toEqual(["1:1:1", "1:1:2", "1:1:3"]);
    expect(aligned.map((w) => w.ref.word)).toEqual([1, 2, 3]);
    expect(aligned.map((w) => [w.firstTokenIndex, w.lastTokenIndex])).toEqual([
      [0, 3],
      [4, 7],
      [8, 10],
    ]);
    expect(aligned[0].similarity).toBe(0.85);
    expect(
      scoreVerseMatch([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }], fatiha1),
    ).toBeGreaterThan(0);
  });

  it("rejects short or unrelated utterances instead of false-locking onto the open page", () => {
    const tooShort = lockTajweedFormerPosition({
      tokens: [40, 41],
      visibleVerses: [ahzab51],
      scope: "free",
    });
    expect(tooShort.state).toBe("acquiring");
    expect(tooShort.surah).toBeNull();

    // Reciting Fatiha while page 425 (Ahzab) is open must NOT false-lock on Ahzab.
    const wrongPage = lockTajweedFormerPosition({
      tokens: [1, 2, 3, 4, 5, 6, 7, 8],
      visibleVerses: [ahzab51],
      scope: "free",
    });
    expect(wrongPage.state).toBe("acquiring");
    expect(wrongPage.surah).toBeNull();
  });

  it("locks onto the visible page first when >= 10 tokens match unambiguously", () => {
    const lock = lockTajweedFormerPosition({
      tokens: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      visibleVerses: [fatiha1],
      scope: "free",
      bounds: {
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 1, word: 3 },
      },
    });
    expect(lock.state).toBe("locked");
    expect(lock.surah).toBe(1);
    expect(lock.ayah).toBe(1);
    expect(lock.startWordIndex).toBe(0);
    expect(
      scoreVerseAlignment([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], fatiha1).similarity,
    ).toBeGreaterThanOrEqual(0.95);
  });

  it("waits for enough evidence before full-Quran locking, jumps in free scope, and stays bounded in page scope", () => {
    const index = buildTajweedFormerTrigramIndex([
      {
        surah: 33,
        ayah: 51,
        tokens: [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53],
      },
      {
        surah: 2,
        ayah: 255,
        tokens: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      },
    ]);

    // Too few tokens (< 13) must stay acquiring instead of prematurely jumping
    const tooEarly = lockTajweedFormerPosition({
      tokens: [10, 11, 12, 13, 14, 15, 16, 17],
      visibleVerses: [ahzab51],
      scope: "free",
      index,
    });
    expect(tooEarly.state).toBe("acquiring");

    const fullTokens = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
    const pageLock = lockTajweedFormerPosition({
      tokens: fullTokens,
      visibleVerses: [ahzab51],
      scope: "page",
      index,
    });
    expect(pageLock.state).toBe("acquiring");

    const freeLock = lockTajweedFormerPosition({
      tokens: fullTokens,
      visibleVerses: [ahzab51],
      scope: "free",
      index,
    });
    expect(freeLock.state).toBe("locked");
    expect(freeLock.surah).toBe(2);
    expect(freeLock.ayah).toBe(255);
  });

  it("reports ambiguous candidates when two verses tie on the full index", () => {
    const shared = [50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63];
    const index = buildTajweedFormerTrigramIndex([
      { surah: 2, ayah: 1, tokens: shared },
      { surah: 3, ayah: 1, tokens: shared },
    ]);
    const lock = lockTajweedFormerPosition({
      tokens: shared,
      visibleVerses: [ahzab51],
      scope: "free",
      index,
    });
    expect(lock.state).toBe("ambiguous");
    expect(lock.surah).toBeNull();
    expect(lock.alternatives.map((a) => `${a.surah}:${a.ayah}`)).toEqual([
      "2:1",
      "3:1",
    ]);
  });

  it("waits on mutashabihat across the full Quran even when one verse is on the open page", () => {
    const sharedOpening = [
      20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35,
    ];
    const baqarah80: TajweedFormerReferenceVerse = {
      surah: 2,
      ayah: 80,
      words: [
        { index: 0, units: [18, 19, ...sharedOpening] },
        { index: 1, units: [70, 71, 72, 73, 74, 75] }, // مَعْدُودَةً
      ],
    };
    const index = buildTajweedFormerTrigramIndex([
      {
        surah: 2,
        ayah: 80,
        tokens: [18, 19, ...sharedOpening, 70, 71, 72, 73, 74, 75],
      },
      {
        surah: 3,
        ayah: 24,
        tokens: [80, 81, 82, 83, ...sharedOpening, 90, 91, 92, 93, 94, 95],
      },
    ]);

    // While reciting only the shared phrase (`وَقَالُواْ لَن تَمَسَّنَا...`) with
    // page 12 (`2:80`) open, the engine MUST wait (`ambiguous`) instead of locking
    // immediately onto `2:80`!
    const midMutashabih = lockTajweedFormerPosition({
      tokens: [18, 19, ...sharedOpening],
      visibleVerses: [baqarah80],
      scope: "free",
      index,
    });
    expect(midMutashabih.state).toBe("ambiguous");
    expect(midMutashabih.surah).toBeNull();

    // Once the distinguishing Aal-Imran ending (`مَعْدُودَاتٍ`) is spoken, lock onto `3:24`!
    const aalImranEnding = lockTajweedFormerPosition({
      tokens: [...sharedOpening, 90, 91, 92, 93, 94, 95],
      visibleVerses: [baqarah80],
      scope: "free",
      index,
    });
    expect(aalImranEnding.state).toBe("locked");
    expect(aalImranEnding.surah).toBe(3);
    expect(aalImranEnding.ayah).toBe(24);
  });

  it("advances sequentially across ayahs and holds without advancing on wrong/unrelated speech", () => {
    const words = makeStreamWords();
    let state: StreamAlignerState = {
      cursor: 0,
      consumedTokens: 0,
      heldLocation: null,
    };

    const tokens1 = tok([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
    ]);
    const res1 = stepLockedWordAlignment(state, words, tokens1, "medium");
    state = res1.nextState;
    expect(res1.events.map((e) => e.type)).toEqual([
      "match",
      "match",
      "match",
      "match",
    ]);
    expect(
      res1.events.map((e) => (e.type === "match" ? e.word.location : "")),
    ).toEqual(["1:1:1", "1:1:2", "1:1:3", "1:2:1"]);
    expect(state.cursor).toBe(4);

    // Speak completely unrelated garbage: must emit ONE wrong hold event and NOT advance cursor!
    const tokens2 = [
      ...tokens1,
      ...tok([90, 91, 92, 93, 94, 95, 96, 97, 98], 700),
    ];
    const res2 = stepLockedWordAlignment(
      state,
      words,
      tokens2,
      "medium",
      tokens2.length,
    );
    state = res2.nextState;
    expect(res2.events).toHaveLength(1);
    expect(res2.events[0]).toMatchObject({
      type: "wrong",
      hold: true,
      word: { location: "1:2:2" },
    });
    expect(state.cursor).toBe(4);
    expect(state.heldLocation).toBe("1:2:2");

    // Unsettled tokens must NOT prematurely trigger wrong_word or omitted_word
    const unsettledRes = stepLockedWordAlignment(
      { cursor: 4, consumedTokens: tokens1.length, heldLocation: null },
      words,
      tokens2,
      "medium",
      tokens1.length + 2,
    );
    expect(unsettledRes.events).toEqual([]);

    // More unrelated speech on the same cursor must NOT spam duplicate wrong errors
    const tokens3 = [...tokens2, ...tok([80, 81, 82, 83, 84, 85], 1200)];
    const res3 = stepLockedWordAlignment(state, words, tokens3, "medium");
    state = res3.nextState;
    expect(res3.events).toEqual([]);
    expect(state.cursor).toBe(4);

    // When the reciter finally says the expected word 1:2:2, it matches and resumes advancing!
    const tokens4 = [...tokens3, ...tok([17, 18, 19, 20], 1600)];
    const res4 = stepLockedWordAlignment(state, words, tokens4, "medium");
    state = res4.nextState;
    expect(res4.events).toHaveLength(1);
    expect(res4.events[0]).toMatchObject({
      type: "match",
      word: { location: "1:2:2" },
    });
    expect(state.cursor).toBe(5);
    expect(state.heldLocation).toBeNull();
  });

  it("detects omitted words (1-2 word skip) and skipped passages (3+ word skip)", () => {
    const words = makeStreamWords();

    const unconfirmedOmission = stepLockedWordAlignment(
      { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
      words,
      tok([5, 6, 7, 8]),
      "medium",
    );
    expect(unconfirmedOmission.events).toEqual([]);

    // Skip word 0 (1:1:1) and recite word 1 (1:1:2) + word 2 (1:1:3) once a word
    // has already matched in this lock.
    const omitRes = stepLockedWordAlignment(
      { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
      words,
      tok([5, 6, 7, 8, 9, 10, 11, 12]),
      "medium",
    );
    expect(omitRes.events.map((e) => e.type)).toEqual([
      "omitted",
      "match",
      "match",
    ]);
    expect(omitRes.events[0]).toMatchObject({
      type: "omitted",
      word: { location: "1:1:1" },
    });

    // Right after a lock nothing has matched yet, so opening words that never
    // decoded are not reported as omitted.
    const openingRes = stepLockedWordAlignment(
      { cursor: 0, consumedTokens: 0, heldLocation: null },
      words,
      tok([5, 6, 7, 8, 9, 10, 11, 12]),
      "medium",
    );
    expect(openingRes.events.map((e) => e.type)).toEqual(["match", "match"]);
    expect(openingRes.nextState.hasMatched).toBe(true);

    const unconfirmedSkip = stepLockedWordAlignment(
      { cursor: 0, consumedTokens: 0, heldLocation: null },
      words,
      tok([13, 14, 15, 16]),
      "medium",
    );
    expect(unconfirmedSkip.events).toEqual([]);

    // Skip 3 words (1:1:1..1:1:3) and jump straight to 1:2:1 + 1:2:2:
    // must emit skipped_passage and hold at 1:1:1 without revealing skipped words.
    const skipRes = stepLockedWordAlignment(
      { cursor: 0, consumedTokens: 0, heldLocation: null },
      words,
      tok([13, 14, 15, 16, 17, 18, 19, 20]),
      "medium",
    );
    expect(skipRes.events[0]).toMatchObject({
      type: "skipped_passage",
      word: { location: "1:1:1" },
    });
    expect(skipRes.nextState.cursor).toBe(0);
    expect(skipRes.nextState.heldLocation).toBe("1:1:1");
  });

  it("replays the bounded 3:34:1 stream without false skip or omission", () => {
    const initialState: StreamAlignerState = {
      cursor: 36,
      consumedTokens: 169,
      heldLocation: null,
      hasMatched: true,
    };
    const firstChunk = [
      ...falseOmissionReplayPrefix,
      ...falseOmissionReplayTail.slice(0, 7),
    ];
    const first = stepLockedWordAlignment(
      initialState,
      falseOmissionReplayWords,
      firstChunk,
      "medium",
      176,
      true,
    );
    expect(first.events).toEqual([]);
    expect(first.nextState).toEqual(initialState);
    expect(first.diagnostic?.iterations[0].lookahead).toContainEqual(
      expect.objectContaining({
        distance: 3,
        status: "awaiting_confirmation",
      }),
    );

    const secondChunk = [
      ...falseOmissionReplayPrefix,
      ...falseOmissionReplayTail,
    ];
    const second = stepLockedWordAlignment(
      first.nextState,
      falseOmissionReplayWords,
      secondChunk,
      "medium",
      178,
      true,
    );
    expect(second.events).toEqual([]);
    expect(second.nextState).toEqual(initialState);
    expect(second.diagnostic?.iterations[0].lookahead).toContainEqual(
      expect.objectContaining({
        distance: 1,
        status: "awaiting_confirmation",
      }),
    );

    const confirmedContinuation = [...secondChunk, ...tok([25, 32, 25], 38000)];
    const resolved = stepLockedWordAlignment(
      second.nextState,
      falseOmissionReplayWords,
      confirmedContinuation,
      "medium",
      confirmedContinuation.length,
      true,
    );
    expect(
      resolved.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["match:3:34:2", "match:3:34:3"]);
    expect(resolved.diagnostic?.iterations[0].decisions).toContainEqual({
      type: "hold",
      location: "3:34:1",
      reason: "current_word_prefix_preserved_as_uncertain",
    });
  });

  const openingVerseWords: ExpectedStreamWord[] = [
    { units: [2, 32, 26, 31], stop: [2, 32, 26] },
    {
      units: [24, 34, 27, 31],
      stop: [24, 34, 27],
      start: [2, 31, 24, 34, 27, 31],
    },
    { units: [15, 17, 31, 21, 34], start: [2, 32, 15, 17, 31, 21, 34] },
    { units: [2, 34, 9, 31, 25, 31], stop: [2, 34, 9, 31, 25] },
    { units: [28, 31, 26, 36, 7, 31], stop: [28, 31, 26, 36, 7, 34] },
    { units: [28, 31, 2, 34, 24, 31], stop: [28, 31, 2, 34, 24] },
    { units: [2, 32, 3, 11, 34, 27, 35, 25, 31] },
    { units: [28, 31, 2, 34, 24, 31], stop: [28, 31, 2, 34, 24] },
  ].map(({ units, stop, start }, index) => ({
    surah: 3,
    ayah: 33,
    wordIndex: index,
    ref: { surah: 3, ayah: 33, word: index + 1 },
    location: `3:33:${index + 1}`,
    units,
    forms: [
      ...(stop
        ? [{ start: "wasl" as const, end: "waqf" as const, units: stop }]
        : []),
      ...(start
        ? [{ start: "ibtida" as const, end: "wasl" as const, units: start }]
        : []),
    ],
  }));

  it("does not send the captured 3:33 fragments to pronunciation scoring under the opening word locations", () => {
    // Window from the live log, rebased to filtered token 298. The late
    // [2, 32, 3, 11, 34, 27] belongs to the start of Ibrahim.
    const captured = tok([
      26, 31, 31, 17, 21, 2, 9, 31, 25, 31, 28, 31, 26, 36, 7, 31, 28, 31, 2,
      34, 24, 31, 2, 32, 3, 11, 34, 27, 35, 25, 31,
    ]);
    let state: StreamAlignerState = {
      cursor: 0,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    for (const length of [
      2, 3, 4, 5, 6, 8, 12, 14, 16, 18, 20, 24, 26, 28, 31,
    ]) {
      const step = stepLockedWordAlignment(
        state,
        openingVerseWords,
        captured.slice(0, length),
        "strict",
        length,
        false,
        new Set(),
      );
      expect(
        step.events.filter(
          (event) => event.type === "match" || event.type === "retry",
        ),
      ).toEqual([]);
      state = step.nextState;
    }
    const corrected = tok(
      openingVerseWords.slice(0, 3).flatMap((word) => word.units),
      9000,
    );
    const recovered = stepLockedWordAlignment(
      state,
      openingVerseWords,
      [...captured, ...corrected],
      "strict",
    );
    expect(
      recovered.events.map(({ type, word }) => [type, word.location]),
    ).toEqual([
      ["match", "3:33:1"],
      ["match", "3:33:2"],
      ["match", "3:33:3"],
    ]);
  });

  it("releases the captured 3:33:3 lookahead when settled speech contradicts it", () => {
    // Window from filtered token 326, after the two false matches. A real
    // later word fits, but the word that should confirm that path is absent.
    const captured = tok([
      35, 25, 31, 28, 31, 2, 34, 24, 31, 19, 32, 25, 11, 34, 26, 31, 19, 31, 24,
      31, 24, 19, 34, 24, 31, 25, 35, 26,
    ]);
    const initial = {
      cursor: 2,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const eligible = new Set(["3:33:1", "3:33:2"]);
    const pending = stepLockedWordAlignment(
      initial,
      openingVerseWords,
      captured.slice(0, 8),
      "strict",
      8,
      false,
      eligible,
    );
    expect(pending.events).toEqual([]);
    expect(pending.nextState.consumedTokens).toBe(0);
    let state = pending.nextState;
    for (const length of [12, 15, 19, 23, 28]) {
      state = stepLockedWordAlignment(
        state,
        openingVerseWords,
        captured.slice(0, length),
        "strict",
        length,
        false,
        eligible,
      ).nextState;
    }
    expect(state.consumedTokens).toBeGreaterThan(0);
    const corrected = tok(
      openingVerseWords.slice(0, 4).flatMap((word) => word.units),
      9000,
    );
    const recovered = stepLockedWordAlignment(
      state,
      openingVerseWords,
      [...captured, ...corrected],
      "strict",
      captured.length + corrected.length,
      false,
      eligible,
    );
    expect(
      recovered.events
        .filter(({ type }) => type === "retry" || type === "match")
        .map(({ word }) => word.location),
    ).toEqual(["3:33:1", "3:33:2", "3:33:3", "3:33:4"]);
  });

  it("resumes the new 3:33 replay after a decoder dropout without blaming the unverified word", () => {
    // Filtered units 300–321 from the live report. The last unit of Istafa
    // and the first two units of Adam did not decode. Noah and the next
    // word provide clear boundaries later in the same take.
    const tokens = tok([
      31, 15, 17, 31, 21, 9, 31, 25, 31, 28, 31, 26, 36, 7, 31, 28, 31, 2, 34,
      24, 31, 2,
    ]);
    let state: StreamAlignerState = {
      cursor: 1,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const eligible = new Set(["3:33:1"]);
    const decisions = [];
    for (const length of [2, 4, 5, 7, 11, 13, 15, 17, 19, 22]) {
      const result = stepLockedWordAlignment(
        state,
        openingVerseWords,
        tokens.slice(0, length),
        "strict",
        length,
        false,
        eligible,
      );
      state = result.nextState;
      decisions.push(...result.events);
    }
    expect(decisions.map(({ type, word }) => [type, word.location])).toEqual([
      ["match", "3:33:3"],
      ["match", "3:33:4"],
      ["match", "3:33:5"],
      ["match", "3:33:6"],
    ]);
    expect(decisions[0]).toMatchObject({
      unverifiedBefore: { location: "3:33:2" },
      aligned: {
        observedTokens: tokens.slice(1, 5),
        acousticEvidence: "uncertain",
      },
    });
    expect(decisions[1]).toMatchObject({
      aligned: {
        observedTokens: tokens.slice(5, 9),
        acousticEvidence: "uncertain",
      },
    });
    expect(state.cursor).toBe(6);
    expect(state.heldLocation).toBeNull();
  });

  it("accepts a weakly decoded word once its consecutive word supports the same boundary", () => {
    const words = makeStreamWords();
    const state = {
      cursor: 0,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const weak = tok([1, 2, 3, 99]);
    expect(
      stepLockedWordAlignment(state, words, weak, "strict").events,
    ).toEqual([]);

    const confirmed = stepLockedWordAlignment(
      state,
      words,
      tok([1, 2, 3, 99, 5, 6, 7, 8]),
      "strict",
    );
    expect(confirmed.events).toMatchObject([
      {
        type: "match",
        word: { location: "1:1:1" },
        aligned: { similarity: 0.75 },
      },
      {
        type: "match",
        word: { location: "1:1:2" },
        aligned: { similarity: 1 },
      },
    ]);
  });

  it("recovers a distinct forward phrase only when it is on the current physical page", () => {
    const words = makeStreamWords();
    const state = {
      cursor: 1,
      consumedTokens: 0,
      heldLocation: words[1].location,
      hasMatched: true,
    };
    const tokens = tok([
      ...words[3].units,
      ...words[4].units,
      ...words[5].units,
    ]);
    const eligible = new Set<string>();
    const page = { first: words[0].ref, last: words[5].ref };
    const recovered = stepLockedWordAlignment(
      state,
      words,
      tokens,
      "strict",
      tokens.length,
      false,
      eligible,
      undefined,
      page,
    );
    expect(
      recovered.events
        .filter((event) => event.type === "match")
        .map((event) => event.word.location),
    ).toEqual([words[3].location, words[4].location, words[5].location]);
    const otherPage = { first: words[0].ref, last: words[2].ref };
    const denied = stepLockedWordAlignment(
      state,
      words,
      tokens,
      "strict",
      tokens.length,
      true,
      eligible,
      undefined,
      otherPage,
    );
    expect(
      denied.diagnostic?.iterations
        .flatMap((iteration) => iteration.decisions)
        .some((decision) => decision.reason === "same_page_forward_recovery"),
    ).toBe(false);
  });

  it("replays repeated 3:37 speech without first jumping back to the similar 3:35 word", () => {
    const words = makeStreamWords();
    words[0].units = [21, 31, 4, 31, 22, 31, 3, 31, 24];
    words[1].units = [25, 32, 26, 35];
    words[3].units = [...words[0].units, 31, 27, 34];
    words[4].units = [11, 31, 3, 33, 27, 34];
    words[5].units = [3, 32, 22, 31, 3, 36, 24, 32];
    const eligible = new Set([words[0].location, words[1].location]);
    const page = { first: words[0].ref, last: words[5].ref };
    const ids = [
      34,
      ...words[3].units,
      ...words[3].units,
      ...words[4].units,
      ...words[5].units,
    ];
    let state: StreamAlignerState = {
      cursor: 1,
      consumedTokens: 0,
      heldLocation: words[1].location,
      hasMatched: true,
    };
    const events = [];
    for (const length of [10, 13, 16, 19, 22, 25, 28, 31, 35, 39]) {
      const result = stepLockedWordAlignment(
        state,
        words,
        tok(ids.slice(0, length)),
        "strict",
        length,
        false,
        eligible,
        undefined,
        page,
      );
      events.push(...result.events);
      state = result.nextState;
    }
    expect(
      events.filter(
        (event) =>
          event.type === "wrong" ||
          event.type === "retry" ||
          event.type === "omitted",
      ),
    ).toEqual([]);
    expect(
      events
        .filter((event) => event.type === "match")
        .map((event) => event.word.location),
    ).toEqual([words[3].location, words[4].location, words[5].location]);
  });

  it("prioritizes a longer current word over the prefix of a prior word", () => {
    const words = makeStreamWords();
    words[1].units = [28, 31, 4, 31, 22, 31, 3, 31, 24];
    words[2].units = [...words[1].units, 31, 27, 34];
    words[3].units = [11, 31, 3, 33, 27, 34];
    const state = {
      cursor: 2,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const eligible = new Set([words[1].location]);
    const prefix = tok(words[1].units);
    expect(
      stepLockedWordAlignment(
        state,
        words,
        prefix,
        "strict",
        prefix.length,
        false,
        eligible,
      ).events,
    ).toEqual([]);
    const full = tok([...words[2].units, ...words[3].units]);
    expect(
      stepLockedWordAlignment(
        state,
        words,
        full,
        "strict",
        full.length,
        false,
        eligible,
      ).events[0],
    ).toMatchObject({ type: "match", word: { location: words[2].location } });
  });

  it("recovers a unique forward phrase inside the active page after the cursor falls behind", () => {
    const words = makeStreamWords();
    words[0].units = [28, 31, 4, 31, 22, 31, 3, 31, 24];
    words[1].units = [25, 32, 26, 35];
    words[3].units = [...words[0].units, 31, 27, 34];
    words[4].units = [11, 31, 3, 33, 27, 34];
    words[5].units = [3, 32, 22, 31, 3, 36, 24, 32];
    const state = {
      cursor: 1,
      consumedTokens: 0,
      heldLocation: words[1].location,
      hasMatched: true,
    };
    const eligible = new Set([words[0].location, words[1].location]);
    const page = { first: words[0].ref, last: words[5].ref };
    const prefix = tok(words[3].units.slice(0, 9));
    expect(
      stepLockedWordAlignment(
        state,
        words,
        prefix,
        "strict",
        prefix.length,
        false,
        eligible,
        undefined,
        page,
      ).events,
    ).toEqual([]);
    const full = tok([...words[3].units, ...words[4].units, ...words[5].units]);
    const result = stepLockedWordAlignment(
      state,
      words,
      full,
      "strict",
      full.length,
      false,
      eligible,
      undefined,
      page,
    );
    expect(
      result.events.filter(
        (event) =>
          event.type === "wrong" ||
          event.type === "omitted" ||
          event.type === "skipped_passage",
      ),
    ).toEqual([]);
    expect(
      result.events
        .filter((event) => event.type === "match")
        .map((event) => event.word.location),
    ).toEqual([words[3].location, words[4].location, words[5].location]);
  });

  it("captures decision diagnostics without changing alignment outcomes", () => {
    const words = makeStreamWords();
    const state: StreamAlignerState = {
      cursor: 0,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const tokens = tok([5, 6, 7, 8, 9, 10, 11, 12]);
    const baseline = stepLockedWordAlignment(
      state,
      words,
      tokens,
      "medium",
      tokens.length,
    );
    const instrumented = stepLockedWordAlignment(
      state,
      words,
      tokens,
      "medium",
      tokens.length,
      true,
    );

    expect(instrumented.nextState).toEqual(baseline.nextState);
    expect(instrumented.events).toEqual(baseline.events);
    expect(instrumented.diagnostic).toMatchObject({
      tokenCount: tokens.length,
      settledLimit: tokens.length,
      stateBefore: state,
      stateAfter: baseline.nextState,
      events: [
        { type: "omitted", location: "1:1:1" },
        { type: "match", location: "1:1:2" },
        { type: "match", location: "1:1:3" },
      ],
    });
    expect(instrumented.diagnostic?.iterations[0]).toMatchObject({
      current: {
        location: "1:1:1",
        units: [1, 2, 3, 4],
      },
      lookahead: [
        {
          distance: 1,
          expected: { location: "1:1:2", units: [5, 6, 7, 8] },
          candidate: {
            similarity: 1,
            startOffset: 0,
            endOffset: 4,
            firstMs: 0,
            lastMs: 155,
          },
          status: "anchor",
        },
      ],
      decisions: [
        {
          type: "omitted",
          location: "1:1:1",
          reason: "lookahead_anchor_after_prior_match_without_spoken_prefix",
        },
        {
          type: "match",
          location: "1:1:2",
          reason: "lookahead_anchor",
        },
      ],
    });

    const skipped = stepLockedWordAlignment(
      { cursor: 0, consumedTokens: 0, heldLocation: null },
      words,
      tok([13, 14, 15, 16, 17, 18, 19, 20]),
      "medium",
      undefined,
      true,
    );
    expect(skipped.diagnostic?.iterations[0].decisions).toContainEqual({
      type: "skipped_passage",
      location: "1:1:1",
      reason: "lookahead_anchor_three_or_more_words_ahead",
    });
  });

  it("rewinds cursor cleanly when the reciter restarts from several words back after a mistake", () => {
    const words = makeStreamWords();
    // Reciter reached cursor = 4 (1:2:2) and is held on wrong speech
    const heldState: StreamAlignerState = {
      cursor: 4,
      consumedTokens: 0,
      heldLocation: "1:2:2",
    };
    // Reciter rewinds 4 words back to the beginning of the verse (1:1:1 + 1:1:2) and continues to 1:1:3
    const rewindTokens = tok([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const res = stepLockedWordAlignment(
      heldState,
      words,
      rewindTokens,
      "medium",
      rewindTokens.length,
    );
    expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
      "retry:1:1:1",
      "retry:1:1:2",
      "match:1:1:3",
    ]);
    expect(res.nextState.cursor).toBe(3);
    expect(res.nextState.heldLocation).toBeNull();
  });

  it("recognizes an earlier phrase before an offset match of the expected word", () => {
    const words = makeStreamWords();
    words[2].units = [3, 4, 5, 6];
    const tokens = tok([1, 2, 3, 4, 5, 6, 7, 8]);
    const result = stepLockedWordAlignment(
      { cursor: 2, consumedTokens: 0, heldLocation: null, hasMatched: true },
      words,
      tokens,
      "medium",
      tokens.length,
    );
    expect(
      result.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["retry:1:1:1", "match:1:1:2"]);
    expect(result.nextState.cursor).toBe(2);
  });

  it("can rewind to the start of a long current ayah", () => {
    const words = Array.from(
      { length: 28 },
      (_, index): ExpectedStreamWord => ({
        surah: 2,
        ayah: 282,
        wordIndex: index,
        ref: { surah: 2, ayah: 282, word: index + 1 },
        location: `2:282:${index + 1}`,
        units: [index * 4 + 2, index * 4 + 3, index * 4 + 4, index * 4 + 5],
      }),
    );
    const tokens = tok([...words[0].units, ...words[1].units]);
    const result = stepLockedWordAlignment(
      { cursor: 25, consumedTokens: 0, heldLocation: null, hasMatched: true },
      words,
      tokens,
      "medium",
      tokens.length,
    );
    expect(
      result.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["retry:2:282:1", "retry:2:282:2"]);
  });

  it("prefers an earlier complete rewind phrase to a later near-word match", () => {
    const words = makeStreamWords();
    words[3].units = [3, 4, 5, 6];
    const tokens = tok([...words[0].units, ...words[1].units]);
    const result = stepLockedWordAlignment(
      { cursor: 4, consumedTokens: 0, heldLocation: null, hasMatched: true },
      words,
      tokens,
      "medium",
      tokens.length,
    );
    expect(
      result.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["retry:1:1:1", "retry:1:1:2"]);
  });

  it("waits instead of falsely marking a partially repeated earlier phrase", () => {
    const words = makeStreamWords();
    words[0].units = [40, 41, 42, 43, 44, 45, 46, 47, 48];
    const tokens = tok(words[0].units);
    const result = stepLockedWordAlignment(
      { cursor: 4, consumedTokens: 0, heldLocation: null, hasMatched: true },
      words,
      tokens,
      "medium",
      tokens.length,
    );
    expect(result.events).toEqual([]);
    expect(result.nextState.consumedTokens).toBe(0);
  });

  it("keeps the locked sequential passage moving when a prior phrase starts identically", () => {
    const words = makeStreamWords();
    words[3].units = [...words[0].units];
    const state = {
      cursor: 3,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const ambiguous = tok(words[0].units);
    expect(
      stepLockedWordAlignment(
        state,
        words,
        ambiguous,
        "medium",
        ambiguous.length,
      ).events,
    ).toMatchObject([{ type: "match", word: { location: "1:2:1" } }]);
    const repeated = tok([...words[0].units, ...words[1].units]);
    expect(
      stepLockedWordAlignment(state, words, repeated, "medium", repeated.length)
        .events[0],
    ).toMatchObject({ type: "retry", word: { location: "1:1:1" } });
    const forward = tok([...words[3].units, ...words[4].units]);
    expect(
      stepLockedWordAlignment(state, words, forward, "medium", forward.length)
        .events[0],
    ).toMatchObject({ type: "match", word: { location: "1:2:1" } });
  });

  it("prefers the locked forward path on a repeated-phrase tie but rewinds when earlier evidence becomes stronger", () => {
    const words = makeStreamWords();
    words[3].units = [...words[0].units];
    words[4].units = [...words[1].units];
    const state = {
      cursor: 3,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const shared = tok([...words[0].units, ...words[1].units]);
    expect(
      stepLockedWordAlignment(
        state,
        words,
        shared,
        "medium",
        shared.length,
      ).events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["match:1:2:1", "match:1:2:2"]);
    const repeated = tok([
      ...words[0].units,
      ...words[1].units,
      ...words[2].units,
    ]);
    expect(
      stepLockedWordAlignment(state, words, repeated, "medium", repeated.length)
        .events[0],
    ).toMatchObject({ type: "retry", word: { location: "1:1:1" } });
  });

  it("rewinds only through eligible read history and silently ignores hidden or prior-page matches", () => {
    const words = makeStreamWords();
    const state: StreamAlignerState = {
      cursor: 4,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };
    const priorPhrase = tok([...words[0].units, ...words[1].units]);

    const hidden = stepLockedWordAlignment(
      state,
      words,
      priorPhrase,
      "medium",
      priorPhrase.length,
      false,
      new Set(),
    );
    expect(hidden.events).toEqual([]);
    expect(hidden.nextState).toMatchObject({
      cursor: 4,
      consumedTokens: 0,
      heldLocation: null,
    });

    const revealed = stepLockedWordAlignment(
      state,
      words,
      priorPhrase,
      "medium",
      priorPhrase.length,
      false,
      new Set(["1:1:1", "1:1:2"]),
    );
    expect(
      revealed.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["retry:1:1:1", "retry:1:1:2"]);
  });

  it("replays the captured 3:31 stall and recovers after silently discarding ineligible history", () => {
    const words = makeStalledReplayWords();
    const state: StreamAlignerState = {
      cursor: 81,
      consumedTokens: 184,
      heldLocation: null,
      hasMatched: true,
    };
    const eligibleHistory = new Set([
      "3:30:26",
      "3:31:1",
      "3:31:2",
      "3:31:3",
      "3:31:4",
      "3:31:5",
      "3:31:6",
    ]);
    const incompleteHistory = [
      ...stalledReplayPrefix,
      ...tok(stalledHistoryOccurrenceIds.slice(0, 13), 36_920),
    ];

    const waiting = stepLockedWordAlignment(
      state,
      words,
      incompleteHistory,
      "medium",
      incompleteHistory.length,
      true,
      eligibleHistory,
    );
    expect(waiting.events).toEqual([]);
    expect(waiting.nextState).toEqual(state);
    expect(waiting.diagnostic?.iterations[0].decisions).toContainEqual({
      type: "hold",
      location: "3:30:24",
      reason: "ineligible_history_awaiting_boundary",
    });

    const unchangedSilence = stepLockedWordAlignment(
      waiting.nextState,
      words,
      incompleteHistory,
      "medium",
      incompleteHistory.length,
      true,
      eligibleHistory,
    );
    expect(unchangedSilence.events).toEqual([]);
    expect(unchangedSilence.nextState).toEqual(state);

    const completeHistory = [
      ...stalledReplayPrefix,
      ...tok(stalledHistoryOccurrenceIds, 36_920),
    ];
    const discarded = stepLockedWordAlignment(
      unchangedSilence.nextState,
      words,
      completeHistory,
      "medium",
      completeHistory.length,
      true,
      eligibleHistory,
    );
    expect(discarded.events).toEqual([]);
    expect(discarded.nextState).toMatchObject({
      cursor: 81,
      consumedTokens: 205,
      heldLocation: null,
    });
    expect(discarded.diagnostic?.iterations[0].decisions).toContainEqual({
      type: "hold",
      location: "3:30:24",
      reason: "ineligible_history_discarded",
    });

    const forwardRecoveryIds = [
      ...stalledHistoryOccurrenceIds,
      ...words[81].units,
      ...words[82].units,
    ];
    const recoveredTokens = [
      ...completeHistory,
      ...tok(forwardRecoveryIds, 45_760),
    ];
    const recovered = stepLockedWordAlignment(
      discarded.nextState,
      words,
      recoveredTokens,
      "medium",
      recoveredTokens.length,
      true,
      eligibleHistory,
    );
    expect(
      recovered.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["match:3:31:7", "match:3:31:8"]);
    expect(recovered.nextState).toMatchObject({
      cursor: 83,
      consumedTokens: recoveredTokens.length,
      heldLocation: null,
    });
    expect(
      recovered.diagnostic?.iterations.flatMap(
        (iteration) => iteration.decisions,
      ),
    ).toContainEqual({
      type: "hold",
      location: "3:30:24",
      reason: "ineligible_history_discarded",
    });
  });

  it("defers a forward wrong event while a partial rewind word is still plausible", () => {
    const words = makeStreamWords();
    words[0].units = [30, 31, 32, 33, 34, 35, 36, 37, 38];
    words[4].units = [70, 71];
    const state: StreamAlignerState = {
      cursor: 4,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };

    const partial = tok(words[0].units.slice(0, 8), 50_000);
    const pending = stepLockedWordAlignment(
      state,
      words,
      partial,
      "medium",
      partial.length,
    );
    expect(pending.events).toEqual([]);
    expect(pending.nextState).toMatchObject({
      cursor: 4,
      consumedTokens: 0,
      heldLocation: null,
    });

    const repeated = tok([...words[0].units, ...words[1].units], 50_000);
    const resolved = stepLockedWordAlignment(
      state,
      words,
      repeated,
      "medium",
      repeated.length,
    );
    expect(
      resolved.events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["retry:1:1:1", "retry:1:1:2"]);
    expect(resolved.events[0]).toMatchObject({
      type: "retry",
      aligned: {
        firstMs: 50_000,
        lastMs: 50_355,
      },
    });
  });

  it("rewinds across two prior ayahs but not beyond the bounded window", () => {
    const words: ExpectedStreamWord[] = [];
    for (let ayah = 1; ayah <= 4; ayah++) {
      for (let wordIndex = 0; wordIndex < 2; wordIndex++) {
        const base = ayah * 20 + wordIndex * 4;
        words.push({
          surah: 1,
          ayah,
          wordIndex,
          ref: { surah: 1, ayah, word: wordIndex + 1 },
          location: `1:${ayah}:${wordIndex + 1}`,
          units: [base + 2, base + 3, base + 4, base + 5],
        });
      }
    }
    const state: StreamAlignerState = {
      cursor: 6,
      consumedTokens: 0,
      heldLocation: null,
      hasMatched: true,
    };

    const twoAyahsBack = tok([...words[2].units, ...words[3].units]);
    expect(
      stepLockedWordAlignment(
        state,
        words,
        twoAyahsBack,
        "medium",
        twoAyahsBack.length,
      ).events.map((event) => `${event.type}:${event.word.location}`),
    ).toEqual(["retry:1:2:1", "retry:1:2:2"]);

    const threeAyahsBack = tok([...words[0].units, ...words[1].units, 98, 99]);
    expect(
      stepLockedWordAlignment(
        state,
        words,
        threeAyahsBack,
        "medium",
        threeAyahsBack.length,
      ).events,
    ).toMatchObject([
      {
        type: "wrong",
        word: { location: "1:4:1" },
      },
    ]);
  });

  it("still reports genuinely wrong speech after a rewind-like prefix diverges", () => {
    const words = makeStreamWords();
    words[0].units = [30, 31, 32, 33, 34, 35, 36, 37, 38];
    words[4].units = [70, 71];
    const divergent = tok([30, 31, 32, 90, 91, 92, 93, 94]);
    const result = stepLockedWordAlignment(
      {
        cursor: 4,
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      },
      words,
      divergent,
      "medium",
      divergent.length,
    );
    expect(result.events).toMatchObject([
      {
        type: "wrong",
        word: { location: "1:2:2" },
      },
    ]);
  });

  describe("captured 3:37 replay and bounded ineligible-history regressions", () => {
    const timedTuples = (
      tuples: ReadonlyArray<readonly [number, number, number, number]>,
    ): TajweedFormerDecodedToken[] =>
      tuples.map(([id, firstMs, lastMs, confidence]) => ({
        id,
        firstMs,
        peakMs: Math.round((firstMs + lastMs) / 2),
        lastMs,
        confidence,
      }));

    // Sanitized exact token tuples from the 3:37 replay (tokens 738..795, 796..817, 938..969)
    const replay337MidpointTokens = timedTuples([
      [30, 131360, 131400, 0.999],
      [21, 131520, 131560, 0.997],
      [31, 131600, 131600, 0.998],
      [4, 131760, 131760, 0.993],
      [31, 131840, 131840, 0.999],
      [22, 132000, 132000, 0.998],
      [31, 132080, 132080, 0.999],
      [3, 132360, 132360, 0.999],
      [31, 132440, 132440, 1],
      [24, 132560, 132600, 0.998],
      [31, 132640, 132640, 0.999],
      [27, 132840, 132840, 1],
      [34, 132920, 132920, 1],
      [11, 133200, 133200, 0.999],
      [31, 133280, 133280, 0.998],
      [3, 133600, 133600, 0.998],
      [33, 133680, 133680, 0.999],
      [27, 133920, 133920, 1],
      [34, 134000, 134000, 1],
      [3, 134280, 134280, 1],
      [32, 134320, 134320, 1],
      [22, 134520, 134520, 0.999],
      [31, 134600, 134600, 1],
      [3, 134800, 134800, 1],
      [36, 134880, 134880, 1],
      [24, 135200, 135200, 0.999],
      [32, 135280, 135280, 0.998],
      [26, 135400, 135400, 0.999],
      [7, 135600, 135640, 1],
      [31, 135680, 135680, 1],
      [13, 135840, 135840, 0.999],
      [31, 135880, 135920, 0.999],
      [26, 136040, 136040, 1],
      [32, 136120, 136120, 1],
      [28, 136720, 136720, 1],
      [31, 136760, 136800, 1],
      [2, 136920, 136960, 1],
      [31, 137000, 137040, 1],
      [25, 137480, 137480, 0.999],
      [3, 137640, 137640, 0.999],
      [31, 137680, 137720, 1],
      [4, 137840, 137880, 0.999],
      [31, 137920, 137960, 1],
      [27, 138080, 138120, 1],
      [34, 138160, 138200, 0.999],
      [26, 138440, 138440, 0.999],
      [31, 138480, 138520, 0.999],
      [3, 138680, 138680, 0.998],
      [34, 138720, 138760, 0.999],
      [4, 139040, 139080, 0.998],
      [31, 139120, 139160, 0.999],
      [26, 139280, 139320, 0.999],
      [7, 139520, 139560, 1],
      [31, 139600, 139600, 1],
      [13, 139800, 139800, 0.998],
      [31, 139840, 139880, 1],
      [26, 140080, 140080, 0.999],
      [31, 140160, 140160, 0.999],
    ]);

    const replay337GapTokens = timedTuples([
      [28, 141120, 141120, 1],
      [31, 141160, 141200, 0.997],
      [23, 141320, 141320, 0.998],
      [31, 141400, 141400, 0.997],
      [34, 142120, 142120, 0.999],
      [31, 142440, 142440, 0.996],
      [23, 142600, 142600, 1],
      [31, 142640, 142640, 0.999],
      [23, 143600, 143600, 0.999],
      [33, 143680, 143680, 0.999],
      [24, 143920, 143960, 0.999],
      [31, 144000, 144000, 0.999],
      [25, 144160, 144160, 0.999],
      [34, 144240, 144240, 0.999],
      [9, 144480, 144480, 0.999],
      [31, 144560, 144560, 0.999],
      [8, 144720, 144720, 1],
      [31, 144760, 144800, 0.999],
      [24, 144920, 144920, 1],
      [31, 144960, 145000, 1],
      [19, 145080, 145080, 1],
      [31, 145160, 145160, 1],
    ]);

    const replay337EndRestartTokens = timedTuples([
      [21, 170520, 170520, 0.996],
      [31, 170560, 170600, 0.997],
      [4, 170720, 170760, 0.993],
      [31, 170800, 170800, 0.996],
      [22, 171000, 171000, 0.997],
      [31, 171040, 171080, 0.995],
      [3, 171320, 171360, 0.998],
      [31, 171400, 171400, 0.999],
      [24, 171560, 171560, 0.997],
      [31, 171600, 171640, 0.997],
      [27, 171800, 171800, 0.998],
      [34, 171880, 171880, 1],
      [11, 172120, 172120, 0.998],
      [31, 172200, 172200, 0.995],
      [3, 172480, 172480, 0.998],
      [33, 172520, 172520, 0.998],
      [27, 172760, 172760, 0.999],
      [34, 172840, 172840, 1],
      [3, 173080, 173120, 1],
      [32, 173160, 173160, 0.999],
      [22, 173360, 173360, 0.994],
      [31, 173440, 173440, 0.996],
      [3, 173680, 173680, 0.999],
      [36, 173760, 173760, 1],
      [24, 174080, 174120, 0.999],
      [32, 174160, 174160, 0.995],
      [26, 174320, 174320, 0.997],
      [7, 174520, 174560, 1],
      [31, 174600, 174600, 1],
      [13, 174800, 174800, 0.999],
      [31, 174840, 174880, 1],
      [26, 175000, 175040, 1],
    ]);

    const make337Words = (): ExpectedStreamWord[] => {
      const specs: Array<{
        surah: number;
        ayah: number;
        wordIndex: number;
        units: number[];
      }> = [
        {
          surah: 3,
          ayah: 37,
          wordIndex: 0,
          units: [21, 31, 4, 31, 22, 31, 3, 31, 24, 31, 27, 34],
        },
        { surah: 3, ayah: 37, wordIndex: 1, units: [11, 31, 3, 33, 27, 34] },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 2,
          units: [3, 32, 22, 31, 3, 36, 24, 32, 26],
        },
        { surah: 3, ayah: 37, wordIndex: 3, units: [7, 31, 13, 31, 26, 32] },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 4,
          units: [28, 31, 2, 31, 25, 3, 31, 4, 31, 27, 34],
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 5,
          units: [26, 31, 3, 34, 4, 31, 26],
        },
        { surah: 3, ayah: 37, wordIndex: 6, units: [7, 31, 13, 31, 26, 31] },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 7,
          units: [28, 31, 23, 31, 21, 31, 24, 31, 27, 34],
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 8,
          units: [12, 31, 23, 31, 11, 32, 29, 34],
        },
        { surah: 3, ayah: 37, wordIndex: 9, units: [23, 33, 24, 31, 25, 34] },
        { surah: 3, ayah: 37, wordIndex: 10, units: [9, 31, 8, 31, 24, 31] },
        { surah: 3, ayah: 37, wordIndex: 11, units: [19, 31, 24, 31, 29, 27] },
        {
          surah: 3,
          ayah: 38,
          wordIndex: 0,
          units: [27, 33, 26, 34, 24, 32, 23, 31],
        },
        { surah: 3, ayah: 38, wordIndex: 1, units: [9, 31, 19, 34] },
      ];
      return specs.map((spec) => ({
        ...spec,
        ref: { surah: spec.surah, ayah: spec.ayah, word: spec.wordIndex + 1 },
        location: `${spec.surah}:${spec.ayah}:${spec.wordIndex + 1}`,
      }));
    };

    it("rewinds cleanly on the captured 3:37 midpoint restart when same-page history is eligible", () => {
      const words = make337Words();
      const eligible = new Set(words.slice(0, 7).map((w) => w.location));
      let state: StreamAlignerState = {
        cursor: 7, // 3:37:8
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };

      // Partial restart with leading stray token (index 738) must wait for 3:37:2 without emitting wrong on 3:37:8.
      const partial = stepLockedWordAlignment(
        state,
        words,
        replay337MidpointTokens.slice(0, 16),
        "strict",
        16,
        true,
        eligible,
      );
      expect(partial.events).toEqual([]);

      const emitted: StreamAlignmentEvent[] = [];
      for (const settled of [
        21,
        28,
        34,
        45,
        52,
        replay337MidpointTokens.length,
      ]) {
        const res = stepLockedWordAlignment(
          state,
          words,
          replay337MidpointTokens.slice(0, settled),
          "strict",
          settled,
          true,
          eligible,
        );
        state = res.nextState;
        emitted.push(...res.events);
      }
      expect(emitted.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "retry:3:37:1",
        "retry:3:37:2",
        "match:3:37:3",
        "match:3:37:4",
        "match:3:37:5",
        "match:3:37:6",
        "match:3:37:7",
      ]);
      expect(state.cursor).toBe(7);
      expect(state.heldLocation).toBeNull();
    });

    it("preserves the entire ambiguous 3:37:8-9 gap as unverified before exact anchors 3:37:10-11", () => {
      const words = make337Words();
      const eligible = new Set(words.slice(0, 7).map((w) => w.location));
      let state: StreamAlignerState = {
        cursor: 7, // 3:37:8
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      const emitted: StreamAlignmentEvent[] = [];
      for (const settled of [3, 4, 5, 8, 9, 10, 14, 16, 18, 22]) {
        const res = stepLockedWordAlignment(
          state,
          words,
          replay337GapTokens.slice(0, settled),
          "strict",
          settled,
          true,
          eligible,
        );
        state = res.nextState;
        emitted.push(...res.events);
      }

      expect(emitted.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:3:37:10",
        "match:3:37:11",
      ]);
      expect(emitted[0]).toMatchObject({
        type: "match",
        word: { location: "3:37:10" },
        unverifiedBefore: { location: "3:37:8" },
        unverifiedBeforeWords: [{ location: "3:37:8" }, { location: "3:37:9" }],
      });
      expect(state.cursor).toBe(11);
    });

    it("keeps genuine 2-word omissions and 1-word close replacements detectable", () => {
      const words = make337Words();
      const state: StreamAlignerState = {
        cursor: 7, // 3:37:8
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };

      // Clean 2-word omission (zero spoken tokens before 3:37:10-11).
      const genuineTwoWordOmit = stepLockedWordAlignment(
        state,
        words,
        tok([...words[9].units, ...words[10].units]),
        "strict",
      );
      expect(
        genuineTwoWordOmit.events.map((e) => `${e.type}:${e.word.location}`),
      ).toEqual([
        "omitted:3:37:8",
        "omitted:3:37:9",
        "match:3:37:10",
        "match:3:37:11",
      ]);

      // Clean 1-word replacement (unrelated tokens with no canonical onset before 3:37:9-10).
      const genuineReplacement = stepLockedWordAlignment(
        state,
        words,
        tok([
          90,
          91,
          92,
          93,
          94,
          95,
          96,
          97,
          98,
          ...words[8].units,
          ...words[9].units,
        ]),
        "strict",
      );
      expect(
        genuineReplacement.events.map((e) => `${e.type}:${e.word.location}`),
      ).toEqual(["wrong:3:37:8", "match:3:37:9", "match:3:37:10"]);
    });

    it("replays the captured end-of-page 3:37 restart as eligible on page 54 and bounds wait/silence when ineligible", () => {
      const words = make337Words();
      const endOfPageState: StreamAlignerState = {
        cursor: 12, // 3:38:1 (expected next word after final word of page 54)
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };

      // When still on page 54 (3:37 words eligible), restarting from 3:37:1 rewinds cleanly.
      const eligibleOnPage54 = new Set(
        words.slice(0, 12).map((w) => w.location),
      );
      const eligibleRes = stepLockedWordAlignment(
        endOfPageState,
        words,
        replay337EndRestartTokens,
        "strict",
        replay337EndRestartTokens.length,
        true,
        eligibleOnPage54,
      );
      expect(
        eligibleRes.events.map((e) => `${e.type}:${e.word.location}`),
      ).toEqual(["retry:3:37:1", "retry:3:37:2", "match:3:37:3"]);

      // When 3:37 is genuinely ineligible (e.g. already crossed to page 55), wait stays bounded
      // during speech and exits cleanly under silence without emitting false errors.
      const ineligibleSet = new Set<string>();
      let state = endOfPageState;
      const inelEvents: StreamAlignmentEvent[] = [];
      for (const [settled, endMs] of [
        [12, 172160],
        [18, 173120],
        [27, 174400],
        [32, 175360],
      ] as const) {
        const res = stepLockedWordAlignment(
          state,
          words,
          replay337EndRestartTokens.slice(0, settled),
          "strict",
          settled,
          true,
          ineligibleSet,
          { nowMs: endMs, isSilence: false, silenceStartMs: null },
        );
        state = res.nextState;
        inelEvents.push(...res.events);
      }
      expect(inelEvents).toEqual([]);
      // Settled-progress bound already discarded completed earlier ineligible words (never stuck at 0).
      expect(state.consumedTokens).toBeGreaterThan(0);

      // Sustained silence with no newer decoded tokens exits the remaining wait cleanly.
      const silenceExit = stepLockedWordAlignment(
        state,
        words,
        replay337EndRestartTokens,
        "strict",
        replay337EndRestartTokens.length,
        true,
        ineligibleSet,
        { nowMs: 189760, isSilence: true, silenceStartMs: 182720 },
      );
      expect(silenceExit.events).toEqual([]);
      expect(silenceExit.nextState.consumedTokens).toBe(
        replay337EndRestartTokens.length,
      );
      expect(silenceExit.nextState.cursor).toBe(12);

      // Subsequent correct forward continuation (3:38:1) after the pause matches immediately.
      const continuation = [
        ...replay337EndRestartTokens,
        ...words[12].units.map((id, idx) => ({
          id,
          firstMs: 190200 + idx * 40,
          peakMs: 190220 + idx * 40,
          lastMs: 190235 + idx * 40,
          confidence: 0.99,
        })),
      ];
      const resumed = stepLockedWordAlignment(
        silenceExit.nextState,
        words,
        continuation,
        "strict",
        continuation.length,
        true,
        ineligibleSet,
        { nowMs: 190600, isSilence: false, silenceStartMs: null },
      );
      expect(resumed.events.map((e) => `${e.type}:${e.word.location}`)).toEqual(
        ["match:3:38:1"],
      );
    });

    it("discards only pre-pause ineligible history without consuming a post-pause eligible rewind", () => {
      const words = make337Words();
      // 3:37:1-2 are ineligible (e.g. unread before mid-ayah lock), 3:37:5-6 are eligible.
      const eligible = new Set(["3:37:5", "3:37:6", "3:37:7"]);
      const state: StreamAlignerState = {
        cursor: 7, // 3:37:8
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      // Ineligible 3:37:1 spoken at 1000..1500ms, then 1.5s pause, then eligible 3:37:5 + 3:37:6 at 3000ms.
      const tokens: TajweedFormerDecodedToken[] = [
        ...words[0].units.map((id, i) => ({
          id,
          firstMs: 1000 + i * 40,
          lastMs: 1035 + i * 40,
          confidence: 0.99,
        })),
        ...[...words[4].units, ...words[5].units].map((id, i) => ({
          id,
          firstMs: 3000 + i * 40,
          lastMs: 3035 + i * 40,
          confidence: 0.99,
        })),
      ];
      const res = stepLockedWordAlignment(
        state,
        words,
        tokens,
        "strict",
        tokens.length,
        true,
        eligible,
        { nowMs: 3900, isSilence: false, silenceStartMs: null },
      );
      expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "retry:3:37:5",
        "retry:3:37:6",
      ]);
      expect(res.nextState.cursor).toBe(6);
    });

    it("rejects prior-page rewind within the same chunk once a forward match crosses past activePageBounds.last", () => {
      const words = make337Words();
      const page54Bounds = {
        first: { surah: 3, ayah: 37, word: 1 },
        last: { surah: 3, ayah: 37, word: 12 },
      };
      const eligible = new Set(words.slice(0, 12).map((w) => w.location));
      const state: StreamAlignerState = {
        cursor: 12, // 3:38:1 (first word of page 55)
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      // Forward match onto 3:38:1 (page 55) immediately followed in the same chunk by 3:37:1 + 3:37:2 (page 54).
      const tokens = tok([
        ...words[12].units,
        ...words[0].units,
        ...words[1].units,
      ]);
      const res = stepLockedWordAlignment(
        state,
        words,
        tokens,
        "strict",
        tokens.length,
        true,
        eligible,
        { nowMs: 2000, isSilence: false, silenceStartMs: null },
        page54Bounds,
      );
      expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:3:38:1",
      ]);
      expect(res.nextState.cursor).toBe(13);
    });

    it("keeps suppressing ineligible history across progress-bound discards when the 3rd ineligible word is short (<6 units)", () => {
      // Simulate prior-page ineligible words where word 3 is short (4 units)
      // and word 4 is longer (10 units) while current cursor word is short (4 units, wrongTriggerLen=8).
      const words: ExpectedStreamWord[] = [
        {
          surah: 3,
          ayah: 37,
          wordIndex: 0,
          ref: { surah: 3, ayah: 37, word: 1 },
          location: "3:37:1",
          units: [21, 31, 4, 31, 22, 31, 3, 31], // 8 units
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 1,
          ref: { surah: 3, ayah: 37, word: 2 },
          location: "3:37:2",
          units: [11, 31, 3, 33, 27, 34], // 6 units
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 2,
          ref: { surah: 3, ayah: 37, word: 3 },
          location: "3:37:3",
          units: [21, 32, 29, 34], // 4 units (< 6!)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 3,
          ref: { surah: 3, ayah: 37, word: 4 },
          location: "3:37:4",
          units: [28, 31, 2, 31, 25, 3, 31, 4, 31, 27], // 10 units
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 4,
          ref: { surah: 3, ayah: 37, word: 5 },
          location: "3:37:5",
          units: [26, 31, 3, 34, 4, 31, 26], // 7 units
        },
        {
          surah: 3,
          ayah: 38,
          wordIndex: 0,
          ref: { surah: 3, ayah: 38, word: 1 },
          location: "3:38:1",
          units: [9, 31, 19, 34], // 4 units -> wrongTriggerLen = 8
        },
      ];
      const streamIds = [
        ...words[0].units,
        ...words[1].units,
        ...words[2].units,
        ...words[3].units,
        ...words[4].units,
      ];
      const streamTokens = tok(streamIds, 1000);
      let state: StreamAlignerState = {
        cursor: 5, // 3:38:1
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      const ineligible = new Set<string>();
      const emitted: StreamAlignmentEvent[] = [];

      // Stream chunks progressively through word 1..3 + partial word 4 (6 and 8 units) + word 4..5.
      for (const settled of [8, 14, 18, 24, 26, 28, streamTokens.length]) {
        const chunkTokens = streamTokens.slice(0, settled);
        const nowMs =
          (chunkTokens[chunkTokens.length - 1]?.lastMs ?? 1000) + 120;
        const res = stepLockedWordAlignment(
          state,
          words,
          chunkTokens,
          "strict",
          settled,
          true,
          ineligible,
          { nowMs, isSilence: false, silenceStartMs: null },
        );
        state = res.nextState;
        emitted.push(...res.events);
      }

      // Must never synthesize a false wrong_word on 3:38:1, and must keep consuming boundedly.
      expect(emitted).toEqual([]);
      expect(state.cursor).toBe(5);
      expect(state.heldLocation).toBeNull();
      expect(state.consumedTokens).toBeGreaterThanOrEqual(18);

      // Silence exits any remaining tail cleanly, and genuine forward continuation matches.
      const afterSilence = stepLockedWordAlignment(
        state,
        words,
        streamTokens,
        "strict",
        streamTokens.length,
        true,
        ineligible,
        { nowMs: 10_000, isSilence: true, silenceStartMs: 5_000 },
      );
      expect(afterSilence.events).toEqual([]);
      expect(afterSilence.nextState.consumedTokens).toBe(streamTokens.length);

      const withForward = [...streamTokens, ...tok(words[5].units, 10_500)];
      const forwardRes = stepLockedWordAlignment(
        afterSilence.nextState,
        words,
        withForward,
        "strict",
        withForward.length,
        true,
        ineligible,
        { nowMs: 11_000, isSilence: false, silenceStartMs: null },
      );
      expect(
        forwardRes.events.map((e) => `${e.type}:${e.word.location}`),
      ).toEqual(["match:3:38:1"]);
    });

    it("keeps suppressing ineligible history across progress-bound discards when the 3rd ineligible word is slightly noisy (0.78-0.89 similarity)", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 3,
          ayah: 37,
          wordIndex: 0,
          ref: { surah: 3, ayah: 37, word: 1 },
          location: "3:37:1",
          units: [21, 31, 4, 31, 22, 31, 3, 31], // 8 units
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 1,
          ref: { surah: 3, ayah: 37, word: 2 },
          location: "3:37:2",
          units: [11, 31, 3, 33, 27, 34], // 6 units
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 2,
          ref: { surah: 3, ayah: 37, word: 3 },
          location: "3:37:3",
          units: [3, 32, 22, 31, 3, 36, 24, 32], // 8 units
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 3,
          ref: { surah: 3, ayah: 37, word: 4 },
          location: "3:37:4",
          units: [28, 31, 2, 31, 25, 3, 31, 4, 31, 27], // 10 units
        },
        {
          surah: 3,
          ayah: 38,
          wordIndex: 0,
          ref: { surah: 3, ayah: 38, word: 1 },
          location: "3:38:1",
          units: [9, 31, 19, 34], // 4 units -> wrongTriggerLen = 8
        },
      ];
      // Word 3 has 1 substituted phoneme (7/8 = 0.875: passes >= 0.78 continuation, fails >= 0.90 entry).
      const noisyWord3 = [3, 32, 22, 31, 99, 36, 24, 32];
      const streamIds = [
        ...words[0].units,
        ...words[1].units,
        ...noisyWord3,
        ...words[3].units,
      ];
      const streamTokens = tok(streamIds, 1000);
      let state: StreamAlignerState = {
        cursor: 4, // 3:38:1
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      const ineligible = new Set<string>();
      const emitted: StreamAlignmentEvent[] = [];

      // Stream progressively through word 1..noisy word 3 + partial word 4 (5 and 8 units) + complete word 4.
      for (const settled of [8, 14, 22, 27, 30, streamTokens.length]) {
        const chunkTokens = streamTokens.slice(0, settled);
        const nowMs =
          (chunkTokens[chunkTokens.length - 1]?.lastMs ?? 1000) + 120;
        const res = stepLockedWordAlignment(
          state,
          words,
          chunkTokens,
          "strict",
          settled,
          true,
          ineligible,
          { nowMs, isSilence: false, silenceStartMs: null },
        );
        state = res.nextState;
        emitted.push(...res.events);
      }

      expect(emitted).toEqual([]);
      expect(state.cursor).toBe(4);
      expect(state.heldLocation).toBeNull();
      expect(state.consumedTokens).toBeGreaterThanOrEqual(22);

      // Genuine unrelated wrong speech after the ineligible stream still triggers wrong_word on 3:38:1.
      const unrelated = [
        ...streamTokens,
        ...tok([80, 81, 82, 83, 84, 85, 86, 87, 88], 6_000),
      ];
      const wrongRes = stepLockedWordAlignment(
        state,
        words,
        unrelated,
        "strict",
        unrelated.length,
        true,
        ineligible,
        { nowMs: 6_500, isSilence: false, silenceStartMs: null },
      );
      expect(wrongRes.events).toMatchObject([
        { type: "wrong", word: { location: "3:38:1" }, hold: true },
      ]);
    });

    it("hands off cleanly to an eligible same-page rewind after a progress-bound discard with a short ineligible word", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 3,
          ayah: 37,
          wordIndex: 0,
          ref: { surah: 3, ayah: 37, word: 1 },
          location: "3:37:1",
          units: [21, 31, 4, 31, 22, 31, 3, 31], // ineligible (8u)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 1,
          ref: { surah: 3, ayah: 37, word: 2 },
          location: "3:37:2",
          units: [11, 31, 3, 33, 27, 34], // ineligible (6u)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 2,
          ref: { surah: 3, ayah: 37, word: 3 },
          location: "3:37:3",
          units: [21, 32, 29, 34], // ineligible short (4u)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 3,
          ref: { surah: 3, ayah: 37, word: 4 },
          location: "3:37:4",
          units: [28, 31, 2, 31, 25, 3, 31, 4], // ineligible (8u)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 4,
          ref: { surah: 3, ayah: 37, word: 5 },
          location: "3:37:5",
          units: [26, 31, 3, 34, 4, 31, 26], // eligible (7u)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 5,
          ref: { surah: 3, ayah: 37, word: 6 },
          location: "3:37:6",
          units: [7, 31, 13, 31, 26, 31], // eligible (6u)
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 6,
          ref: { surah: 3, ayah: 37, word: 7 },
          location: "3:37:7",
          units: [9, 31, 19, 34], // cursor (4u)
        },
      ];
      // Mid-ayah lock started at 3:37:5; words 1..4 are unread/ineligible, 5..6 are eligible.
      const eligible = new Set(["3:37:5", "3:37:6"]);
      const streamTokens = tok(
        words.slice(0, 6).flatMap((word) => word.units),
        1000,
      );
      let state: StreamAlignerState = {
        cursor: 6, // 3:37:7
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      const emitted: StreamAlignmentEvent[] = [];

      for (const settled of [8, 14, 18, 22, 26, 30, streamTokens.length]) {
        const chunkTokens = streamTokens.slice(0, settled);
        const nowMs =
          (chunkTokens[chunkTokens.length - 1]?.lastMs ?? 1000) + 120;
        const res = stepLockedWordAlignment(
          state,
          words,
          chunkTokens,
          "strict",
          settled,
          true,
          eligible,
          { nowMs, isSilence: false, silenceStartMs: null },
        );
        state = res.nextState;
        emitted.push(...res.events);
      }

      // 3:37:5 is 2 words behind cursor=6 -> near rewind emits retry:3:37:5, then sequential match:3:37:6.
      expect(emitted.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "retry:3:37:5",
        "match:3:37:6",
      ]);
      expect(state.cursor).toBe(6);
      expect(state.heldLocation).toBeNull();
      expect(state.ineligibleHistoryIndex).toBeUndefined();
    });

    it("keeps enough settled tokens while held so 3-word same-page forward recovery succeeds across chunks", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 3,
          ayah: 35,
          wordIndex: 0,
          ref: { surah: 3, ayah: 35, word: 1 },
          location: "3:35:1",
          units: [20, 31, 4, 31, 21, 31, 3],
        },
        {
          surah: 3,
          ayah: 35,
          wordIndex: 1,
          ref: { surah: 3, ayah: 35, word: 2 },
          location: "3:35:2",
          units: [25, 32, 26, 35],
        },
        {
          surah: 3,
          ayah: 36,
          wordIndex: 0,
          ref: { surah: 3, ayah: 36, word: 1 },
          location: "3:36:1",
          units: [20, 31, 24, 31, 25, 34],
        },
        {
          surah: 3,
          ayah: 36,
          wordIndex: 1,
          ref: { surah: 3, ayah: 36, word: 2 },
          location: "3:36:2",
          units: [28, 31, 15, 31, 18, 31, 4],
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 0,
          ref: { surah: 3, ayah: 37, word: 1 },
          location: "3:37:1",
          units: [20, 31, 4, 31, 21, 31, 3, 31, 24, 31, 27, 34],
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 1,
          ref: { surah: 3, ayah: 37, word: 2 },
          location: "3:37:2",
          units: [10, 31, 3, 33, 27, 34],
        },
        {
          surah: 3,
          ayah: 37,
          wordIndex: 2,
          ref: { surah: 3, ayah: 37, word: 3 },
          location: "3:37:3",
          units: [3, 32, 21, 31, 3, 36, 24, 32, 26],
        },
      ];
      const pageBounds = {
        first: { surah: 3, ayah: 35, word: 1 },
        last: { surah: 3, ayah: 37, word: 3 },
      };
      const eligible = new Set(["3:35:1"]);

      // Stream starts with unrelated speech (triggering hold at 3:35:2), then
      // streams 3:37:1 (with 1 minor CTC glitch in a 12-unit word -> 11/12=0.916),
      // 3:37:2, and 3:37:3 incrementally chunk by chunk.
      const noise = [19, 32, 14, 33, 12, 31, 16, 32, 19, 31];
      const word37_1Glitch = [20, 31, 4, 31, 21, 31, 3, 32, 24, 31, 27, 34];
      const stream = tok(
        [...noise, ...word37_1Glitch, ...words[5].units, ...words[6].units],
        1000,
      );

      let state: StreamAlignerState = {
        cursor: 1,
        consumedTokens: 0,
        heldLocation: null,
        hasMatched: true,
      };
      const emitted: StreamAlignmentEvent[] = [];

      for (let settled = 10; settled <= stream.length; settled += 4) {
        const prefix = stream.slice(0, settled);
        const res = stepLockedWordAlignment(
          state,
          words,
          prefix,
          "strict",
          settled,
          false,
          eligible,
          { nowMs: 1000 + settled * 100, isSilence: false, silenceStartMs: null },
          pageBounds,
        );
        state = res.nextState;
        emitted.push(...res.events);
      }
      if (state.cursor < 7) {
        const res = stepLockedWordAlignment(
          state,
          words,
          stream,
          "strict",
          stream.length,
          false,
          eligible,
          { nowMs: 9000, isSilence: false, silenceStartMs: null },
          pageBounds,
        );
        state = res.nextState;
        emitted.push(...res.events);
      }

      const recoveryMatch = emitted.find(
        (ev) => ev.type === "match" && ev.word.location === "3:37:1",
      );
      expect(recoveryMatch).toBeDefined();
      expect(
        recoveryMatch?.type === "match" && recoveryMatch.forwardRecovery,
      ).toBe(true);
      expect(emitted.some((ev) => ev.type === "omitted")).toBe(false);
      expect(state.cursor).toBe(7);
      expect(state.heldLocation).toBeNull();
    });

    it("matches captured 3:39:11 biyahya when two soft glides drop after a leftover trailing vowel", () => {
      // Exact captured token stream from 2026-12-18 live Aal-Imran 3:39 session:
      // leftover `a` from 3:39:10 + 5-token `ب i a ح aa` (vs 7-unit canonical `بِيَحْيَىٰ`)
      // followed cleanly by `مُصَدِّقًا بِكَلِمَةٍ`.
      const words: ExpectedStreamWord[] = [
        {
          surah: 3,
          ayah: 39,
          wordIndex: 10,
          ref: { surah: 3, ayah: 39, word: 11 },
          location: "3:39:11",
          units: [3, 32, 29, 31, 7, 29, 34], // ب i ي a ح ي aa
        },
        {
          surah: 3,
          ayah: 39,
          wordIndex: 11,
          ref: { surah: 3, ayah: 39, word: 12 },
          location: "3:39:12",
          units: [25, 33, 15, 31, 9, 32, 22, 31, 25], // مُصَدِّقًا (iqlab -> م)
        },
        {
          surah: 3,
          ayah: 39,
          wordIndex: 12,
          ref: { surah: 3, ayah: 39, word: 13 },
          location: "3:39:13",
          units: [3, 32, 23, 31, 24, 32, 25, 31, 4, 32], // بِكَلِمَةٍ
        },
      ];
      const stream: TajweedFormerDecodedToken[] = [
        { id: 31, firstMs: 124000, lastMs: 124000, confidence: 0.99 }, // leftover a
        { id: 3, firstMs: 124120, lastMs: 124120, confidence: 0.99 },
        { id: 32, firstMs: 124160, lastMs: 124160, confidence: 0.99 },
        { id: 31, firstMs: 124320, lastMs: 124320, confidence: 0.99 },
        { id: 7, firstMs: 124440, lastMs: 124440, confidence: 0.99 },
        { id: 34, firstMs: 124640, lastMs: 124640, confidence: 0.99 },
        // مُصَدِّقًا
        { id: 25, firstMs: 124880, lastMs: 124880, confidence: 0.99 },
        { id: 33, firstMs: 124920, lastMs: 124960, confidence: 0.99 },
        { id: 15, firstMs: 125120, lastMs: 125120, confidence: 0.99 },
        { id: 31, firstMs: 125160, lastMs: 125160, confidence: 0.99 },
        { id: 9, firstMs: 125360, lastMs: 125360, confidence: 0.99 },
        { id: 32, firstMs: 125440, lastMs: 125440, confidence: 0.99 },
        { id: 22, firstMs: 125640, lastMs: 125640, confidence: 0.99 },
        { id: 31, firstMs: 125720, lastMs: 125720, confidence: 0.99 },
        { id: 25, firstMs: 126280, lastMs: 126280, confidence: 0.99 },
        // بِكَلِمَةٍ
        { id: 3, firstMs: 126400, lastMs: 126440, confidence: 0.99 },
        { id: 32, firstMs: 126480, lastMs: 126480, confidence: 0.99 },
        { id: 23, firstMs: 126640, lastMs: 126640, confidence: 0.99 },
        { id: 31, firstMs: 126680, lastMs: 126720, confidence: 0.99 },
        { id: 24, firstMs: 126760, lastMs: 126800, confidence: 0.99 },
        { id: 32, firstMs: 126840, lastMs: 126840, confidence: 0.99 },
        { id: 25, firstMs: 126960, lastMs: 126960, confidence: 0.99 },
        { id: 31, firstMs: 127000, lastMs: 127040, confidence: 0.99 },
        { id: 4, firstMs: 127160, lastMs: 127200, confidence: 0.99 },
        { id: 32, firstMs: 127240, lastMs: 127280, confidence: 0.99 },
      ];

      const res = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        stream,
        "strict",
        stream.length,
      );

      expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:3:39:11",
        "match:3:39:12",
        "match:3:39:13",
      ]);
      expect(res.events.some((e) => e.type === "wrong")).toBe(false);
    });

    it("never glues pre-pause abandoned speech onto a rewind word (3:42:1) while preserving madd aared and ghunna holds", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 3,
          ayah: 42,
          wordIndex: 0,
          ref: { surah: 3, ayah: 42, word: 1 },
          location: "3:42:1",
          units: [28, 31, 2, 32, 10], // وَإِذْ
        },
        {
          surah: 3,
          ayah: 42,
          wordIndex: 1,
          ref: { surah: 3, ayah: 42, word: 2 },
          location: "3:42:2",
          units: [22, 34, 24, 31, 4, 32, 24], // قَالَتِ ٱلْ
        },
        {
          surah: 3,
          ayah: 42,
          wordIndex: 2,
          ref: { surah: 3, ayah: 42, word: 3 },
          location: "3:42:3",
          units: [25, 31, 24, 34, 2, 32, 23, 31, 4, 33], // مَلَائِكَةُ
        },
        {
          surah: 3,
          ayah: 42,
          wordIndex: 3,
          ref: { surah: 3, ayah: 42, word: 4 },
          location: "3:42:4",
          units: [15, 34, 24, 32, 7, 35, 26], // ٱلصَّالِحِينَ (madd aared 1000ms ii->ن)
        },
        {
          surah: 3,
          ayah: 42,
          wordIndex: 4,
          ref: { surah: 3, ayah: 42, word: 5 },
          location: "3:42:5",
          units: [2, 32, 26, 31, 23, 31], // إِنَّكَ (ghunna 800ms i->ن)
        },
      ];
      // Exact captured 3:42 rewind across 880ms pause after `يُبَشِّرُكْ`
      const rewindStream: TajweedFormerDecodedToken[] = [
        { id: 23, firstMs: 175720, lastMs: 175760, confidence: 0.99 }, // ك (pre-pause)
        { id: 31, firstMs: 175800, lastMs: 175800, confidence: 0.99 }, // a (pre-pause)
        // 880ms silence gap before rewind!
        { id: 2, firstMs: 176680, lastMs: 176680, confidence: 0.99 }, // ء
        { id: 32, firstMs: 176760, lastMs: 176760, confidence: 0.99 }, // i
        { id: 10, firstMs: 176880, lastMs: 176880, confidence: 0.99 }, // ذ
        // قَالَتِ ٱلْ
        { id: 22, firstMs: 177080, lastMs: 177080, confidence: 0.99 },
        { id: 34, firstMs: 177160, lastMs: 177160, confidence: 0.99 },
        { id: 24, firstMs: 177400, lastMs: 177400, confidence: 0.99 },
        { id: 31, firstMs: 177480, lastMs: 177480, confidence: 0.99 },
        { id: 4, firstMs: 177640, lastMs: 177640, confidence: 0.99 },
        { id: 32, firstMs: 177680, lastMs: 177680, confidence: 0.99 },
        { id: 24, firstMs: 177760, lastMs: 177800, confidence: 0.99 },
        // مَلَائِكَةُ
        { id: 25, firstMs: 177920, lastMs: 177960, confidence: 0.99 },
        { id: 31, firstMs: 178000, lastMs: 178000, confidence: 0.99 },
        { id: 24, firstMs: 178160, lastMs: 178160, confidence: 0.99 },
        { id: 34, firstMs: 178240, lastMs: 178840, confidence: 0.99 },
        { id: 2, firstMs: 179160, lastMs: 179200, confidence: 0.99 },
        { id: 32, firstMs: 179240, lastMs: 179240, confidence: 0.99 },
        { id: 23, firstMs: 179360, lastMs: 179360, confidence: 0.99 },
        { id: 31, firstMs: 179400, lastMs: 179400, confidence: 0.99 },
        { id: 4, firstMs: 179520, lastMs: 179520, confidence: 0.99 },
        { id: 33, firstMs: 179560, lastMs: 179560, confidence: 0.99 },
      ];
      const eligible = new Set(["3:42:1", "3:42:2", "3:42:3", "3:42:4"]);
      const res = stepLockedWordAlignment(
        { cursor: 4, consumedTokens: 0, heldLocation: "3:42:5", hasMatched: true },
        words,
        rewindStream,
        "strict",
        rewindStream.length,
        false,
        eligible,
      );
      // Must NOT emit a cross-pause glued match for 3:42:1 starting at 175720ms.
      const gluedWaith = res.events.find(
        (e) =>
          (e.type === "retry" || e.type === "match") &&
          e.word.location === "3:42:1" &&
          e.aligned.firstMs < 176500,
      );
      expect(gluedWaith).toBeUndefined();
      expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "retry:3:42:2",
        "retry:3:42:3",
      ]);

      // Meanwhile, sustained madd aared (1000ms ii->ن) and ghunna (800ms i->ن) still match cleanly!
      const sustainedStream: TajweedFormerDecodedToken[] = [
        // ٱلصَّالِحِينَ with 1000ms madd aared hold between ii and ن
        { id: 15, firstMs: 240720, lastMs: 240800, confidence: 0.99 },
        { id: 34, firstMs: 240840, lastMs: 240960, confidence: 0.99 },
        { id: 24, firstMs: 241360, lastMs: 241360, confidence: 0.99 },
        { id: 32, firstMs: 241400, lastMs: 241440, confidence: 0.99 },
        { id: 7, firstMs: 241640, lastMs: 241680, confidence: 0.99 },
        { id: 35, firstMs: 241720, lastMs: 241760, confidence: 0.99 },
        { id: 26, firstMs: 242760, lastMs: 242800, confidence: 0.99 },
        // إِنَّكَ with 800ms ghunna hold between i and ن
        { id: 2, firstMs: 243120, lastMs: 243120, confidence: 0.99 },
        { id: 32, firstMs: 243160, lastMs: 243240, confidence: 0.99 },
        { id: 26, firstMs: 244040, lastMs: 244040, confidence: 0.99 },
        { id: 31, firstMs: 244080, lastMs: 244120, confidence: 0.99 },
        { id: 23, firstMs: 244240, lastMs: 244280, confidence: 0.99 },
        { id: 31, firstMs: 244320, lastMs: 244360, confidence: 0.99 },
      ];
      const sustainedRes = stepLockedWordAlignment(
        { cursor: 3, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        sustainedStream,
        "strict",
        sustainedStream.length,
      );
      expect(
        sustainedRes.events.map((e) => `${e.type}:${e.word.location}`),
      ).toEqual(["match:3:42:4", "match:3:42:5"]);
    });

    it("never jumps backward from 2:144:20 shatrahu to prefix 2:144:12 shatra or deep-rewinds on a single recurring word", () => {
      // Exact captured Al-Baqarah 2:144 tokens:
      // 2:143:33 `ٱلَّذِينَ`, 2:144:12 `شَطْرَ`, 2:144:13 `ٱلْمَسْجِدِ`, ...,
      // 2:144:20 `شَطْرَهُۥ`, 2:144:21 `وَإِنَّ`, 2:144:22 `ٱلَّذِينَ`.
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 143,
          wordIndex: 32,
          ref: { surah: 2, ayah: 143, word: 33 },
          location: "2:143:33",
          units: [24, 31, 10, 35, 26, 31], // ٱلَّذِينَ
        },
        {
          surah: 2,
          ayah: 143,
          wordIndex: 33,
          ref: { surah: 2, ayah: 143, word: 34 },
          location: "2:143:34",
          units: [29, 31, 4, 31, 3, 32, 19, 33], // يَتَّبِعُ
        },
        {
          surah: 2,
          ayah: 144,
          wordIndex: 11,
          ref: { surah: 2, ayah: 144, word: 12 },
          location: "2:144:12",
          units: [14, 31, 17, 11, 31], // شَطْرَ (5-unit prefix of شَطْرَهُۥ)
        },
        {
          surah: 2,
          ayah: 144,
          wordIndex: 12,
          ref: { surah: 2, ayah: 144, word: 13 },
          location: "2:144:13",
          units: [24, 25, 31, 13, 6, 32, 9, 32], // ٱلْمَسْجِدِ
        },
        {
          surah: 2,
          ayah: 144,
          wordIndex: 19,
          ref: { surah: 2, ayah: 144, word: 20 },
          location: "2:144:20",
          units: [14, 31, 17, 11, 31, 27, 36], // شَطْرَهُۥ
          forms: [
            { start: "wasl", end: "waqf", units: [14, 31, 17, 11, 31, 27] },
            { start: "wasl", end: "wasl", units: [14, 31, 17, 11, 31, 27, 36] },
          ],
        },
        {
          surah: 2,
          ayah: 144,
          wordIndex: 20,
          ref: { surah: 2, ayah: 144, word: 21 },
          location: "2:144:21",
          units: [28, 31, 2, 32, 26, 31], // وَإِنَّ
        },
        {
          surah: 2,
          ayah: 144,
          wordIndex: 21,
          ref: { surah: 2, ayah: 144, word: 22 },
          location: "2:144:22",
          units: [24, 31, 10, 35, 26, 31], // ٱلَّذِينَ
        },
      ];
      const eligible = new Set(["2:143:33", "2:143:34", "2:144:12", "2:144:13"]);
      const shatrahuChunk: TajweedFormerDecodedToken[] = [
        { id: 14, firstMs: 115360, lastMs: 115360, confidence: 0.99 },
        { id: 31, firstMs: 115400, lastMs: 115440, confidence: 0.99 },
        { id: 17, firstMs: 115640, lastMs: 115640, confidence: 0.99 },
        { id: 11, firstMs: 115840, lastMs: 115880, confidence: 0.99 },
        { id: 31, firstMs: 115920, lastMs: 115920, confidence: 0.99 },
        { id: 27, firstMs: 116040, lastMs: 116080, confidence: 0.99 },
      ];
      const res1 = stepLockedWordAlignment(
        { cursor: 4, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        shatrahuChunk,
        "strict",
        shatrahuChunk.length,
        false,
        eligible,
      );
      expect(res1.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:144:20",
      ]);
      expect(res1.nextState.cursor).toBe(5);

      // Even if held on 2:144:13, speaking a single recurring word (`ٱلَّذِينَ`)
      // without its following word (`يَتَّبِعُ`) must NOT deep-rewind back to 2:143:33.
      const singleAlladhina = tok([24, 31, 10, 35, 26, 31], 118000);
      const res2 = stepLockedWordAlignment(
        {
          cursor: 3,
          consumedTokens: 0,
          heldLocation: "2:144:13",
          hasMatched: true,
        },
        words,
        singleAlladhina,
        "strict",
        singleAlladhina.length,
        false,
        eligible,
      );
      expect(res2.events.some((e) => e.word.location === "2:143:33")).toBe(
        false,
      );
    });

    it("allows sustained internal madd leen holds (`رَيۡبَۛ`) without allowing word-boundary pre-pause gluing", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 2,
          wordIndex: 3,
          ref: { surah: 2, ayah: 2, word: 4 },
          location: "2:2:4",
          units: [11, 31, 29, 3, 31],
          forms: [{ start: "wasl", end: "waqf", units: [11, 31, 29, 3] }],
        },
      ];
      // Al-Husary's live pause at `رَيۡبَۛ` held madd leen 1240ms between `a` (31) and `ي` (29).
      const raybTokens: TajweedFormerDecodedToken[] = [
        { id: 11, firstMs: 15920, lastMs: 15960, confidence: 0.998 },
        { id: 31, firstMs: 16000, lastMs: 16080, confidence: 0.998 },
        { id: 29, firstMs: 17320, lastMs: 17360, confidence: 1 },
        { id: 3, firstMs: 17560, lastMs: 17600, confidence: 1 },
      ];
      const res = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        raybTokens,
        "strict",
        raybTokens.length,
        false,
      );
      expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:2:4",
      ]);
      expect(res.nextState.cursor).toBe(1);
    });

    it("holds mid-madd-aared (`ٱلۡمُفۡلِحُونَ`) during active speech until the final consonant arrives, and releases on silence", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 5,
          wordIndex: 7,
          ref: { surah: 2, ayah: 5, word: 8 },
          location: "2:5:8",
          units: [24, 25, 33, 21, 24, 32, 7, 36, 26, 31],
          forms: [
            {
              start: "wasl",
              end: "waqf",
              units: [24, 25, 33, 21, 24, 32, 7, 36, 26],
            },
          ],
        },
      ];
      // Leftover trailing `u` (33) from `هُمُ` + `ٱلۡمُفۡلِحُـ` up to `uu` (36) while Al-Husary holds madd aared.
      const midMaddTokens: TajweedFormerDecodedToken[] = [
        { id: 33, firstMs: 77160, lastMs: 77200, confidence: 0.999 },
        { id: 24, firstMs: 77440, lastMs: 77480, confidence: 1 },
        { id: 25, firstMs: 77680, lastMs: 77720, confidence: 0.999 },
        { id: 33, firstMs: 77760, lastMs: 77800, confidence: 0.999 },
        { id: 21, firstMs: 78000, lastMs: 78040, confidence: 0.999 },
        { id: 24, firstMs: 78240, lastMs: 78240, confidence: 1 },
        { id: 32, firstMs: 78280, lastMs: 78320, confidence: 1 },
        { id: 7, firstMs: 78560, lastMs: 78600, confidence: 1 },
        { id: 36, firstMs: 78640, lastMs: 78720, confidence: 1 },
      ];
      const held = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        midMaddTokens,
        "strict",
        midMaddTokens.length,
        true,
        undefined,
        { nowMs: 79360, isSilence: false, silenceStartMs: null },
      );
      expect(held.events).toHaveLength(0);
      expect(held.nextState.cursor).toBe(0);

      // Final `ن` (26) arrives 1.68s later -> matches cleanly with full `[77440, 80480]` span!
      const withFinalNoon: TajweedFormerDecodedToken[] = [
        ...midMaddTokens,
        { id: 26, firstMs: 80400, lastMs: 80480, confidence: 1 },
      ];
      const completed = stepLockedWordAlignment(
        held.nextState,
        words,
        withFinalNoon,
        "strict",
        withFinalNoon.length,
        false,
        undefined,
        { nowMs: 80640, isSilence: false, silenceStartMs: null },
      );
      expect(completed.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:5:8",
      ]);
      expect(completed.events[0]?.type === "match" && completed.events[0].aligned.lastMs).toBe(
        80480,
      );

      // If the reciter genuinely omitted `ن` and paused (`isSilence: true`), release without hanging.
      const pausedRelease = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        midMaddTokens,
        "strict",
        midMaddTokens.length,
        false,
        undefined,
        { nowMs: 79680, isSilence: true, silenceStartMs: 79040 },
      );
      expect(pausedRelease.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:5:8",
      ]);
    });

    it("allows <1200ms intra-word gaps during continuous speech (2:7:8 absarihim) while rejecting true silent pauses", () => {
      // `أَبۡصَٰرِهِمۡ` (`ء a ب ص aa ر i ه i م`): CTC dropped `aa` leaving a 600ms continuous-speech gap
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 7,
          wordIndex: 7,
          ref: { surah: 2, ayah: 7, word: 8 },
          location: "2:7:8",
          units: [2, 31, 3, 15, 34, 11, 32, 27, 32, 25],
        },
        {
          surah: 2,
          ayah: 7,
          wordIndex: 8,
          ref: { surah: 2, ayah: 7, word: 9 },
          location: "2:7:9",
          units: [20, 32, 14, 34, 28, 31, 4],
        },
      ];
      const tokens: TajweedFormerDecodedToken[] = [
        { id: 2, firstMs: 33320, lastMs: 33320, confidence: 0.999 },
        { id: 31, firstMs: 33400, lastMs: 33400, confidence: 0.999 },
        { id: 3, firstMs: 33600, lastMs: 33600, confidence: 1 },
        { id: 15, firstMs: 33960, lastMs: 33960, confidence: 1 },
        { id: 11, firstMs: 34560, lastMs: 34600, confidence: 0.999 },
        { id: 32, firstMs: 34640, lastMs: 34680, confidence: 0.999 },
        { id: 27, firstMs: 34880, lastMs: 34920, confidence: 0.999 },
        { id: 32, firstMs: 34960, lastMs: 35000, confidence: 0.998 },
        { id: 25, firstMs: 35200, lastMs: 35200, confidence: 0.998 },
        { id: 20, firstMs: 35520, lastMs: 35520, confidence: 1 },
      ];

      const continuousRes = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        tokens,
        "strict",
        tokens.length,
        false,
        undefined,
        {
          nowMs: 35840,
          isSilence: false,
          silenceStartMs: null,
          hasContinuousSpeech: () => true,
        },
      );
      expect(continuousRes.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:7:8",
      ]);

      // With actual silence across that 600ms gap, the word slice is still rejected.
      const silentGapRes = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        tokens,
        "strict",
        tokens.length,
        false,
        undefined,
        {
          nowMs: 35840,
          isSilence: false,
          silenceStartMs: null,
          hasContinuousSpeech: () => false,
        },
      );
      expect(silentGapRes.events.some((e) => e.type === "match" && e.word.location === "2:7:8")).toBe(
        false,
      );
    });

    it("tries len - 1 when avail === len so a 1-dropped-token long word (2:19:10 asabi'ahum) does not steal the opening of 2:19:11 fi", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 19,
          wordIndex: 9,
          ref: { surah: 2, ayah: 19, word: 10 },
          location: "2:19:10",
          units: [2, 31, 15, 34, 3, 32, 19, 31, 27, 33, 25], // أَصَٰبِعَهُمۡ (11 units)
        },
        {
          surah: 2,
          ayah: 19,
          wordIndex: 10,
          ref: { surah: 2, ayah: 19, word: 11 },
          location: "2:19:11",
          units: [21, 35], // فِيٓ
        },
      ];
      // 10 tokens of 2:19:10 (dropped `aa`) + `ف` (11th token = start of 2:19:11!)
      const chunk1Tokens: TajweedFormerDecodedToken[] = [
        { id: 2, firstMs: 61760, lastMs: 61800, confidence: 1 },
        { id: 31, firstMs: 61840, lastMs: 61880, confidence: 1 },
        { id: 15, firstMs: 62160, lastMs: 62200, confidence: 1 },
        { id: 3, firstMs: 62800, lastMs: 62840, confidence: 1 },
        { id: 32, firstMs: 62880, lastMs: 62920, confidence: 1 },
        { id: 19, firstMs: 63120, lastMs: 63160, confidence: 1 },
        { id: 31, firstMs: 63200, lastMs: 63240, confidence: 1 },
        { id: 27, firstMs: 63520, lastMs: 63560, confidence: 1 },
        { id: 33, firstMs: 63640, lastMs: 63680, confidence: 1 },
        { id: 25, firstMs: 63880, lastMs: 63920, confidence: 1 },
        { id: 21, firstMs: 64240, lastMs: 64280, confidence: 1 }, // `ف` of فِيٓ
      ];
      const step1 = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        chunk1Tokens,
        "strict",
        chunk1Tokens.length,
        false,
        undefined,
        {
          nowMs: 64320,
          isSilence: false,
          silenceStartMs: null,
          hasContinuousSpeech: () => true,
        },
      );
      expect(step1.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:19:10",
      ]);
      // Must consume only 10 tokens, leaving `ف` (index 10) for 2:19:11 فِيٓ!
      expect(step1.nextState.consumedTokens).toBe(10);

      const chunk2Tokens: TajweedFormerDecodedToken[] = [
        ...chunk1Tokens,
        { id: 35, firstMs: 64360, lastMs: 64400, confidence: 1 },
      ];
      const step2 = stepLockedWordAlignment(
        step1.nextState,
        words,
        chunk2Tokens,
        "strict",
        chunk2Tokens.length,
        false,
        undefined,
        { nowMs: 64640, isSilence: false, silenceStartMs: null },
      );
      expect(step2.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:19:11",
      ]);
    });

    it("holds briefly on a waqf frontier match before a trailing Iqlab nasal (2:19:18 muhitun)", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 19,
          wordIndex: 17,
          ref: { surah: 2, ayah: 19, word: 18 },
          location: "2:19:18",
          units: [25, 33, 7, 35, 17, 33, 25], // مُحِيطُۢ (wasl Iqlab `م`)
          forms: [
            { start: "wasl", end: "wasl", units: [25, 33, 7, 35, 17, 33, 25] },
            { start: "wasl", end: "waqf", units: [25, 33, 7, 35, 17, 33] },
          ],
        },
      ];
      const beforeMeem: TajweedFormerDecodedToken[] = [
        { id: 25, firstMs: 77440, lastMs: 77480, confidence: 1 },
        { id: 33, firstMs: 77480, lastMs: 77520, confidence: 1 },
        { id: 7, firstMs: 77760, lastMs: 77800, confidence: 1 },
        { id: 35, firstMs: 77880, lastMs: 77920, confidence: 1 },
        { id: 17, firstMs: 78440, lastMs: 78480, confidence: 1 },
        { id: 33, firstMs: 78520, lastMs: 78560, confidence: 1 },
      ];
      const held = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        beforeMeem,
        "strict",
        beforeMeem.length,
        false,
        undefined,
        { nowMs: 78720, isSilence: false, silenceStartMs: null },
      );
      expect(held.events).toHaveLength(0);

      const withMeem: TajweedFormerDecodedToken[] = [
        ...beforeMeem,
        { id: 25, firstMs: 79280, lastMs: 79320, confidence: 1 },
      ];
      const matched = stepLockedWordAlignment(
        held.nextState,
        words,
        withMeem,
        "strict",
        withMeem.length,
        false,
        undefined,
        { nowMs: 79360, isSilence: false, silenceStartMs: null },
      );
      expect(matched.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:19:18",
      ]);
      expect(matched.events[0]?.type === "match" && matched.events[0].aligned.lastMs).toBe(
        79320,
      );
    });

    it("defers a 2-unit nearRewind (2:23:11 min) when unconsumed is still a prefix of the next expected word (2:23:12 mithlihi)", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 23,
          wordIndex: 10,
          ref: { surah: 2, ayah: 23, word: 11 },
          location: "2:23:11",
          units: [25, 32], // مِّن (wasl idgham into مِّثۡلِهِۦ)
        },
        {
          surah: 2,
          ayah: 23,
          wordIndex: 11,
          ref: { surah: 2, ayah: 23, word: 12 },
          location: "2:23:12",
          units: [25, 32, 5, 24, 32, 27, 35], // مِّثۡلِهِۦ
        },
      ];
      const prefixTokens: TajweedFormerDecodedToken[] = [
        { id: 25, firstMs: 219320, lastMs: 219360, confidence: 1 },
        { id: 32, firstMs: 219400, lastMs: 219440, confidence: 1 },
      ];
      const held = stepLockedWordAlignment(
        { cursor: 1, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        prefixTokens,
        "strict",
        prefixTokens.length,
        true,
        new Set(["2:23:11"]),
        { nowMs: 219520, isSilence: false, silenceStartMs: null },
      );
      // Must NOT jump back to 2:23:11 while 2:23:12 is still arriving!
      expect(held.events).toHaveLength(0);
      expect(held.nextState.cursor).toBe(1);

      const fullWord: TajweedFormerDecodedToken[] = [
        ...prefixTokens,
        { id: 5, firstMs: 219640, lastMs: 219680, confidence: 1 },
        { id: 24, firstMs: 219960, lastMs: 220000, confidence: 1 },
        { id: 32, firstMs: 220000, lastMs: 220040, confidence: 1 },
        { id: 27, firstMs: 220360, lastMs: 220400, confidence: 1 },
        { id: 35, firstMs: 220480, lastMs: 220520, confidence: 1 },
      ];
      const matched = stepLockedWordAlignment(
        held.nextState,
        words,
        fullWord,
        "strict",
        fullWord.length,
        false,
        new Set(["2:23:11"]),
        { nowMs: 220800, isSilence: false, silenceStartMs: null },
      );
      expect(matched.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:23:12",
      ]);
    });

    it("does not let a non-nasal word (2:23:10 bisuratin) bridge a pause gap to swallow a following nasal word (2:23:11 min)", () => {
      const words: ExpectedStreamWord[] = [
        {
          surah: 2,
          ayah: 23,
          wordIndex: 9,
          ref: { surah: 2, ayah: 23, word: 10 },
          location: "2:23:10",
          units: [3, 32, 13, 36, 11, 31, 4, 32], // بِسُورَةٖ (no م/ن)
          forms: [
            { start: "wasl", end: "wasl", units: [3, 32, 13, 36, 11, 31, 4, 32] },
            { start: "wasl", end: "waqf", units: [3, 32, 13, 36, 11, 31, 27] },
          ],
        },
        {
          surah: 2,
          ayah: 23,
          wordIndex: 10,
          ref: { surah: 2, ayah: 23, word: 11 },
          location: "2:23:11",
          units: [25, 32], // مِّن
        },
        {
          surah: 2,
          ayah: 23,
          wordIndex: 11,
          ref: { surah: 2, ayah: 23, word: 12 },
          location: "2:23:12",
          units: [25, 32, 5, 24, 32, 27, 35], // مِّثۡلِهِۦ
        },
      ];
      // 6 decoded tokens of بِسُورَةٖ followed by a 1560ms gap then مِّن (`م i`) and مِّثۡلِهِۦ
      const tokens: TajweedFormerDecodedToken[] = [
        { id: 3, firstMs: 229440, lastMs: 229480, confidence: 1 },
        { id: 32, firstMs: 229520, lastMs: 229560, confidence: 1 },
        { id: 13, firstMs: 229840, lastMs: 229880, confidence: 1 },
        { id: 36, firstMs: 230080, lastMs: 230120, confidence: 0.99 },
        { id: 11, firstMs: 230280, lastMs: 230320, confidence: 0.99 },
        { id: 31, firstMs: 230520, lastMs: 230560, confidence: 1 },
        // 1560ms gap before `مِّن`!
        { id: 25, firstMs: 232080, lastMs: 232120, confidence: 1 },
        { id: 32, firstMs: 232160, lastMs: 232200, confidence: 1 },
        { id: 25, firstMs: 233120, lastMs: 233160, confidence: 1 },
        { id: 32, firstMs: 233200, lastMs: 233240, confidence: 1 },
        { id: 5, firstMs: 233440, lastMs: 233480, confidence: 1 },
        { id: 24, firstMs: 233720, lastMs: 233760, confidence: 1 },
        { id: 32, firstMs: 233760, lastMs: 233800, confidence: 1 },
        { id: 27, firstMs: 234120, lastMs: 234160, confidence: 1 },
        { id: 35, firstMs: 234200, lastMs: 234240, confidence: 1 },
      ];
      const res = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        tokens,
        "strict",
        tokens.length,
        false,
        undefined,
        { nowMs: 234560, isSilence: false, silenceStartMs: null },
      );
      expect(res.events.map((e) => `${e.type}:${e.word.location}`)).toEqual([
        "match:2:23:10",
        "match:2:23:11",
        "match:2:23:12",
      ]);
      // 2:23:10 ends at 230560ms, 2:23:11 gets 232080..232200ms, 2:23:12 gets 233120..234240ms
      const m10 = res.events[0];
      const m11 = res.events[1];
      const m12 = res.events[2];
      expect(m10?.type === "match" && m10.aligned.lastMs).toBe(230560);
      expect(m11?.type === "match" && m11.aligned.firstMs).toBe(232080);
      expect(m12?.type === "match" && m12.aligned.firstMs).toBe(233120);
    });

    it("does not bridge a long vowel across confirmed inter-ayah silence (78:17:5 miqata -> 78:18:1 yawma)", () => {
      const words: ExpectedStreamWord[] = [
        {
          location: "78:17:5",
          ref: { surah: 78, ayah: 17, word: 5 },
          surah: 78,
          ayah: 17,
          wordIndex: 4,
          units: [25, 35, 22, 34, 4, 31], // مِيقَٰتٗا
          forms: [
            { start: "wasl", end: "wasl", units: [25, 35, 22, 34, 4, 31] },
            { start: "wasl", end: "waqf", units: [25, 35, 22, 34, 4, 34] },
          ],
        },
        {
          location: "78:18:1",
          ref: { surah: 78, ayah: 18, word: 1 },
          surah: 78,
          ayah: 18,
          wordIndex: 0,
          units: [29, 31, 28, 25, 31], // يَوۡمَ
          forms: [{ start: "wasl", end: "wasl", units: [29, 31, 28, 25, 31] }],
        },
        {
          location: "78:18:2",
          ref: { surah: 78, ayah: 18, word: 2 },
          surah: 78,
          ayah: 18,
          wordIndex: 1,
          units: [29, 33, 30, 21, 31, 8, 33], // يُنفَخُ
          forms: [{ start: "wasl", end: "wasl", units: [29, 33, 30, 21, 31, 8, 33] }],
        },
      ];
      // Model dropped final `ت` of مِيقَٰتْ; 1160ms silence separates `aa` (5120ms) from `ي` (6280ms) of يَوۡمَ.
      const tokens = [
        { id: 25, firstMs: 4520, lastMs: 4560, confidence: 1 },
        { id: 35, firstMs: 4600, lastMs: 4640, confidence: 1 },
        { id: 22, firstMs: 4960, lastMs: 5000, confidence: 1 },
        { id: 34, firstMs: 5080, lastMs: 5120, confidence: 1 },
        // Silence between 5120ms and 6280ms, then 78:18:1 يَوۡمَ + 78:18:2 يُنفَخُ
        { id: 29, firstMs: 6280, lastMs: 6280, confidence: 1 },
        { id: 31, firstMs: 6360, lastMs: 6360, confidence: 1 },
        { id: 28, firstMs: 6440, lastMs: 6440, confidence: 1 },
        { id: 25, firstMs: 6520, lastMs: 6560, confidence: 1 },
        { id: 31, firstMs: 6600, lastMs: 6600, confidence: 1 },
        { id: 29, firstMs: 6720, lastMs: 6760, confidence: 1 },
        { id: 33, firstMs: 6840, lastMs: 6840, confidence: 1 },
        { id: 30, firstMs: 7520, lastMs: 7520, confidence: 1 },
        { id: 21, firstMs: 7680, lastMs: 7680, confidence: 1 },
        { id: 31, firstMs: 7760, lastMs: 7760, confidence: 1 },
        { id: 8, firstMs: 7920, lastMs: 7960, confidence: 1 },
        { id: 33, firstMs: 8000, lastMs: 8000, confidence: 1 },
      ];
      const res = stepLockedWordAlignment(
        { cursor: 0, consumedTokens: 0, heldLocation: null, hasMatched: true },
        words,
        tokens,
        "strict",
        tokens.length,
        false,
        undefined,
        {
          nowMs: 8320,
          isSilence: false,
          silenceStartMs: null,
          hasContinuousSpeech: (fromMs, toMs) => !(fromMs <= 5800 && toMs >= 6000),
        },
      );
      // 78:18:1 يَوۡمَ MUST be matched cleanly and never omitted due to 78:17:5 stealing `ي a`.
      expect(
        res.events.some(
          (e) =>
            (e.type === "omitted" || e.type === "wrong") &&
            e.word.location === "78:18:1",
        ),
      ).toBe(false);
      expect(res.events.some((e) => e.type === "match" && e.word.location === "78:18:1")).toBe(
        true,
      );
    });
  });
});
