import { describe, expect, it } from "vitest";
import { formatExpressiveMistakeReason } from "./mistake-copy";
import {
  classifyMaddCount,
  clipLlr,
  ctcLogLikelihood,
  evaluateCalibratedWord,
  foldWordBarIntoBlank,
  fuseLlr,
  judgeTajweedFormerTake,
  parseCalibrationConfig,
  viterbiTimingSpans,
  type CalibratedWordDiagnostic,
  type HeadTensorSlice,
  type TajweedFormerJudgeWord,
} from "./tajweedformer-judge";

function word(
  overrides: Partial<TajweedFormerJudgeWord> = {},
): TajweedFormerJudgeWord {
  return {
    surah: 2,
    ayah: 4,
    index: 0,
    refUnits: [10, 31, 20, 32],
    observedUnits: [10, 31, 20, 32],
    ...overrides,
  };
}

describe("TajweedFormer judge utilities", () => {
  it.each([
    {
      label: "ikhfa nasal at waqf",
      nasal: 30,
      end: "waqf",
      internalShortening: false,
      expected: undefined,
    },
    {
      label: "plain noon at waqf",
      nasal: 26,
      end: "waqf",
      internalShortening: false,
      expected: undefined,
    },
    {
      label: "internal shortening in the same waqf word",
      nasal: 30,
      end: "waqf",
      internalShortening: true,
      expected: "ii",
    },
    {
      label: "a selected wasl form",
      nasal: 30,
      end: "wasl",
      internalShortening: false,
      expected: "aa",
    },
    {
      label: "an ordinary word-final long vowel at waqf",
      nasal: null,
      end: "waqf",
      internalShortening: false,
      expected: "aa",
    },
  ] as const)(
    "judges vowel shortening for $label",
    ({ nasal, end, internalShortening, expected }) => {
      const prefix = [22, 31, 24, 35, 24];
      const heard = [22, 31, 24, internalShortening ? 32 : 35, 24, 31];
      const classes = 38;
      const values = new Float32Array(heard.length * classes).fill(-20);
      heard.forEach((unit, frame) => {
        values[frame * classes + unit] = -0.05;
      });
      values[5 * classes + 34] = -5;
      if (internalShortening) values[3 * classes + 35] = -4;
      const ctc = {
        startMs: 0,
        frameMs: 40,
        frames: heard.length,
        classes,
        values,
      };

      const mistakes = evaluateCalibratedWord({
        surah: 2,
        ayah: 79,
        index: 14,
        refUnits: [...prefix, ...(nasal === null ? [34, 26] : [31, nasal])],
        forms: [{ start: "wasl", end, units: [...prefix, 34] }],
        pausedAfter: end === "waqf",
        strictness: "strict",
        calibration: parseCalibrationConfig(null),
        logProbs: ctc,
        inter1LogProbs: ctc,
        timingLogProbs: null,
        gemHead: null,
        qalqalahHead: null,
        runningShortVowelSpans: [],
        tokenName: (id) => (id === 34 ? "aa" : id === 35 ? "ii" : null),
        sessionTag: "test",
      });

      if (expected === undefined) {
        expect(mistakes).toEqual([]);
      } else {
        expect(mistakes).toMatchObject([
          { detail: { ruleKey: "long_to_short", expectedUnit: expected } },
        ]);
      }
    },
  );

  it.each([
    {
      label: "a closing short vowel",
      ref: [5, 31, 20, 33],
      heard: [5, 31, 20],
      flagged: false,
    },
    {
      label: "an inner short vowel",
      ref: [5, 31, 20, 33],
      heard: [5, 20, 33],
      flagged: true,
    },
  ])("judges a dropped vowel for $label", ({ ref, heard, flagged }) => {
    const classes = 38;
    const frames = [0, ...heard, 0];
    const values = new Float32Array(frames.length * classes).fill(-10);
    frames.forEach((unit, frame) => {
      values[frame * classes + unit] = -0.05;
    });
    const ctc = {
      startMs: 0,
      frameMs: 40,
      frames: frames.length,
      classes,
      values,
    };
    const mistakes = evaluateCalibratedWord({
      surah: 69,
      ayah: 1,
      index: 0,
      refUnits: ref,
      strictness: "strict",
      calibration: parseCalibrationConfig(null),
      logProbs: ctc,
      inter1LogProbs: ctc,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      sessionTag: "final-vowel",
    });
    expect(mistakes.some((m) => m.detail?.ruleKey === "vowel_del")).toBe(
      flagged,
    );
  });

  it("clips and fuses LLR values", () => {
    expect(clipLlr(100)).toBe(30);
    expect(clipLlr(-100)).toBe(-30);
    expect(clipLlr(Number.NaN)).toBe(-30);
    expect(fuseLlr(10, -10, 0.75)).toBe(5);
    expect(fuseLlr(Number.NaN, 10, 0.5)).toBe(-30);
  });

  it("classifies madd ratios using Quran Lab calibrated strict cuts", () => {
    // fixed2 (natural 2-count madd like ٱلَّذِينَ / قُلُوبِهِمْ) has 2|4 = 11.555
    expect(classifyMaddCount(2.5, "fixed2")).toBe(2);
    expect(classifyMaddCount(8.0, "fixed2")).toBe(2);
    expect(classifyMaddCount(12.0, "fixed2")).toBe(4);
    expect(classifyMaddCount(2.5, "free")).toBe(2);
    expect(classifyMaddCount(5.0, "free")).toBe(4);
    expect(classifyMaddCount(22.0, "free")).toBe(6);
    expect(classifyMaddCount(3.0, "muttasil")).toBe(2);
    expect(classifyMaddCount(4.0, "muttasil")).toBe(4);
    expect(classifyMaddCount(22.0, "lazim")).toBe(6);
  });

  it("uses the cross-ayah boundary form and still detects a wrong connected letter", () => {
    const classes = 38;
    const calibration = parseCalibrationConfig(null);
    const forms = [
      { start: "wasl" as const, end: "waqf" as const, units: [5, 6, 7] },
      {
        start: "wasl" as const,
        end: "wasl" as const,
        crossAyah: true,
        units: [5, 20, 7],
      },
    ];
    const evaluate = (
      heard: number[],
      pausedAfter: boolean,
      maybePausedAfter = false,
    ) => {
      const values = new Float32Array(heard.length * classes).fill(-10);
      heard.forEach((unit, frame) => {
        values[frame * classes + unit] = -0.05;
      });
      const slice: HeadTensorSlice = {
        startMs: 0,
        frameMs: 40,
        frames: heard.length,
        classes,
        values,
      };
      const diagnostics: CalibratedWordDiagnostic[] = [];
      const mistakes = evaluateCalibratedWord({
        surah: 69,
        ayah: 1,
        index: 0,
        refUnits: [5, 6, 7],
        forms,
        pausedAfter,
        maybePausedAfter,
        strictness: "strict",
        calibration,
        logProbs: slice,
        inter1LogProbs: slice,
        timingLogProbs: null,
        gemHead: null,
        qalqalahHead: null,
        runningShortVowelSpans: [],
        tokenName: (id) => (id === 20 ? "ت" : id === 6 ? "ه" : null),
        sessionTag: "boundary",
        onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
      });
      return { mistakes, diagnostics };
    };

    const connected = evaluate([0, 5, 20, 7, 0], false);
    expect(connected.mistakes).toEqual([]);
    expect(connected.diagnostics[0].forms).toMatchObject([
      { end: "waqf", eligible: false, selected: false },
      { end: "wasl", eligible: true, selected: true },
    ]);
    expect(connected.diagnostics[0].forms![1].logLikelihood!).toBeGreaterThan(
      connected.diagnostics[0].forms![0].logLikelihood!,
    );
    expect(evaluate([0, 5, 6, 7, 0], true).mistakes).toEqual([]);
    expect(evaluate([0, 5, 6, 7, 0], false, true).mistakes).toEqual([]);
    expect(evaluate([0, 5, 20, 7, 0], false, true).mistakes).toEqual([]);
    expect(evaluate([0, 5, 6, 7, 0], false).mistakes).toMatchObject([
      {
        detail: {
          ruleKey: "cons_sub",
          expectedUnit: "ت",
          heardUnit: "ه",
        },
      },
    ]);
  });

  it("withholds only the uncertain stop-sensitive madd warning", () => {
    const refUnits = [21, 35, 27, 32];
    const waqfForm = {
      start: "wasl" as const,
      end: "waqf" as const,
      units: [21, 35, 27],
    };
    const evaluate = (options: {
      matchedWaqfForm: boolean;
      frames?: number;
      maddClass?: string;
      forms?: (typeof waqfForm)[];
    }) => {
      const sequence = [
        0,
        21,
        ...Array(options.frames ?? 56).fill(35),
        27,
        32,
        0,
      ];
      const classes = 38;
      const values = new Float32Array(sequence.length * classes).fill(-10);
      sequence.forEach((unit, frame) => {
        values[frame * classes + unit] = -0.05;
      });
      const diagnostics: CalibratedWordDiagnostic[] = [];
      const evaluatedSites: string[] = [];
      const mistakes = evaluateCalibratedWord({
        surah: 3,
        ayah: 25,
        index: 6,
        refUnits,
        forms: options.forms ?? [waqfForm],
        matchedWaqfForm: options.matchedWaqfForm,
        pausedAfter: false,
        strictness: "strict",
        calibration: parseCalibrationConfig({
          contexts: {
            c16_l64: {
              madd: {
                cuts: {
                  fixed2: { "2|4": 11.555, "4|6": 21.5 },
                  free: { "2|4": 4.5, "4|6": 21.5 },
                },
              },
            },
          },
        }),
        madd: [
          {
            unit: 1,
            maddClass: options.maddClass ?? "fixed2",
            allowed: [2],
            canonical: 2,
            maddLetter: true,
          },
        ],
        logProbs: null,
        inter1LogProbs: null,
        timingLogProbs: {
          startMs: 0,
          frameMs: 20,
          frames: sequence.length,
          classes,
          values,
        },
        gemHead: null,
        qalqalahHead: null,
        runningShortVowelSpans: [4, 4, 4],
        sessionTag: "uncertain-waqf",
        onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
        onEvaluatedSite: (site) => evaluatedSites.push(site),
      });
      return { mistakes, madd: diagnostics[0].madd?.[0], evaluatedSites };
    };

    expect(evaluate({ matchedWaqfForm: false }).mistakes).toMatchObject([
      { errorClass: "madd_long" },
    ]);
    expect(evaluate({ matchedWaqfForm: true })).toMatchObject({
      mistakes: [],
      madd: {
        cls: "fixed2",
        observedCount: 4,
        flagged: false,
        uncertainWaqf: true,
      },
      evaluatedSites: [],
    });
    expect(evaluate({ matchedWaqfForm: true, frames: 110 }).mistakes).toEqual(
      [],
    );
    expect(evaluate({ matchedWaqfForm: true, frames: 8 }).madd).toMatchObject({
      flagged: false,
    });
    expect(
      evaluate({ matchedWaqfForm: true, frames: 8 }).evaluatedSites,
    ).toContain("madd-1");
    expect(evaluate({ matchedWaqfForm: false }).evaluatedSites).toEqual([]);
    expect(
      evaluate({ matchedWaqfForm: true, forms: [] }).mistakes,
    ).toMatchObject([{ errorClass: "madd_long" }]);
    expect(
      evaluate({
        matchedWaqfForm: true,
        forms: [{ ...waqfForm, units: [21, 35, 6] }],
      }).mistakes,
    ).toMatchObject([{ errorClass: "madd_long" }]);
    expect(
      evaluate({
        matchedWaqfForm: true,
        maddClass: "muttasil",
      }).mistakes,
    ).toMatchObject([{ errorClass: "madd_long" }]);
  });

  it("flags a 4-count madd lazim only in strict mode", () => {
    const classes = 38;
    const evaluate = (
      longFrames: number,
      strictness: "medium" | "strict",
      lazimStatus: "off" | "validated",
    ) => {
      const calibration = parseCalibrationConfig({
        contexts: {
          c16_l64: {
            madd: {
              cuts: { lazim: { status: lazimStatus, "2|4": 4.7, "4|6": 23.6 } },
            },
          },
        },
      });
      const sequence = [
        0,
        5,
        ...Array.from({ length: 8 }, () => 31),
        6,
        ...Array.from({ length: longFrames }, () => 34),
        7,
        0,
      ];
      const values = new Float32Array(sequence.length * classes).fill(-10);
      sequence.forEach((unit, frame) => {
        values[frame * classes + unit] = -0.05;
      });
      const timingLogProbs: HeadTensorSlice = {
        startMs: 1000,
        frameMs: 20,
        frames: sequence.length,
        classes,
        values,
      };
      const diagnostics: CalibratedWordDiagnostic[] = [];
      const mistakes = evaluateCalibratedWord({
        surah: 69,
        ayah: 2,
        index: 1,
        refUnits: [5, 31, 6, 34, 7],
        madd: [
          {
            unit: 3,
            maddClass: "lazim",
            allowed: [6],
            accepted: [6],
            canonical: 6,
            maddLetter: true,
          },
        ],
        strictness,
        calibration,
        logProbs: null,
        inter1LogProbs: null,
        timingLogProbs,
        gemHead: null,
        qalqalahHead: null,
        runningShortVowelSpans: [8, 8, 8],
        tokenName: (id) => (id === 34 ? "aa" : id === 31 ? "a" : null),
        sessionTag: "lazim",
        onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
      });
      return { mistakes, diagnostics };
    };

    const fourCount = evaluate(48, "strict", "validated");
    expect(fourCount.diagnostics[0].madd).toMatchObject([
      { cls: "lazim", observedCount: 4, accepted: [6], flagged: true },
    ]);
    const maddDiagnostic = fourCount.diagnostics[0].madd![0];
    expect(maddDiagnostic.startMs).toBeGreaterThanOrEqual(1000);
    expect(maddDiagnostic.endMs - maddDiagnostic.startMs).toBe(
      maddDiagnostic.spanFrames * 20,
    );
    expect(fourCount.mistakes).toMatchObject([
      {
        errorClass: "madd_short",
        detail: { maddClass: "lazim", expectedCount: 6, observedCount: 4 },
      },
    ]);
    expect(evaluate(48, "medium", "validated").mistakes).toEqual([]);
    expect(evaluate(192, "strict", "validated").mistakes).toEqual([]);
    // Unvalidated lazim uses hold time: labelled takes measured 2 counts at
    // 30-48 frames, 4 counts at 82-94 and 6 counts at 140-150 (20 ms frames).
    for (const [frames, count] of [
      [40, 2],
      [90, 4],
    ] as const) {
      expect(evaluate(frames, "strict", "off").mistakes).toMatchObject([
        {
          errorClass: "madd_short",
          detail: { expectedCount: 6, observedCount: count },
        },
      ]);
    }
    expect(evaluate(90, "medium", "off").mistakes).toEqual([]);
    for (const longFrames of [140, 144, 150]) {
      const six = evaluate(longFrames, "strict", "off");
      expect(six.diagnostics[0].madd).toMatchObject([
        { cls: "lazim", observedCount: 6, flagged: false },
      ]);
      expect(six.mistakes).toEqual([]);
    }
  });

  it("judges madd length on the opening word using neighbouring short vowels", () => {
    const classes = 38;
    const evaluate = (withNext: boolean) => {
      const sequence = [
        0,
        5,
        ...Array.from({ length: 8 }, () => 31),
        6,
        ...Array.from({ length: 90 }, () => 34),
        7,
        ...(withNext
          ? [
              10,
              ...Array.from({ length: 8 }, () => 31),
              11,
              ...Array.from({ length: 8 }, () => 32),
            ]
          : []),
        0,
      ];
      const values = new Float32Array(sequence.length * classes).fill(-10);
      sequence.forEach((unit, frame) => {
        values[frame * classes + unit] = -0.05;
      });
      const diagnostics: CalibratedWordDiagnostic[] = [];
      const mistakes = evaluateCalibratedWord({
        surah: 69,
        ayah: 1,
        index: 0,
        refUnits: [5, 31, 6, 34, 7],
        nextUnits: withNext ? [10, 31, 11, 32] : undefined,
        madd: [
          {
            unit: 3,
            maddClass: "lazim",
            allowed: [6],
            accepted: [6],
            canonical: 6,
            maddLetter: true,
          },
        ],
        strictness: "strict",
        calibration: parseCalibrationConfig({
          contexts: {
            c16_l64: {
              madd: {
                min_short_vowels: 3,
                cuts: { lazim: { status: "off", "2|4": 4.7, "4|6": 23.6 } },
              },
            },
          },
        }),
        logProbs: null,
        inter1LogProbs: null,
        timingLogProbs: {
          startMs: 0,
          frameMs: 20,
          frames: sequence.length,
          classes,
          values,
        },
        gemHead: null,
        qalqalahHead: null,
        runningShortVowelSpans: [],
        sessionTag: "opening",
        onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
      });
      return { mistakes, diagnostics };
    };

    expect(evaluate(true).mistakes).toMatchObject([
      {
        errorClass: "madd_short",
        detail: { expectedCount: 6, observedCount: 4 },
      },
    ]);
    expect(evaluate(false).diagnostics[0].madd).toBeUndefined();
  });

  it("reports timing for a word-final long vowel without changing the judgment", () => {
    const classes = 38;
    const seq = [0, 2, 2, 31, 31, 3, 3, 32, 32, 34, 34, 34, 34, 34, 34, 0];
    const timingValues = new Float32Array(seq.length * classes).fill(-10);
    seq.forEach((tok, frame) => {
      timingValues[frame * classes + tok] = -0.05;
    });

    const diagnostics: CalibratedWordDiagnostic[] = [];
    const result = evaluateCalibratedWord({
      surah: 2,
      ayah: 79,
      index: 14,
      refUnits: [2, 31, 3, 32, 34],
      strictness: "strict",
      calibration: parseCalibrationConfig(null),
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: {
        startMs: 12000,
        frameMs: 20,
        frames: seq.length,
        classes,
        values: timingValues,
      },
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: null,
      runningShortVowelSpans: [2, 2, 2],
      tokenName: (id) => (id === 34 ? "aa" : null),
      sessionTag: "test",
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });

    expect(result).toEqual([]);
    expect(diagnostics[0].finalLongVowel).toEqual({
      unit: "aa",
      startFrame: 9,
      endFrame: 15,
      startMs: 12180,
      endMs: 12300,
      spanFrames: 6,
      ratioToMedianShort: 3,
    });
  });

  it("computes CTC forward log-likelihood, Viterbi timing spans, and calibrated word checks with zero false flags on fluent recitation", () => {
    const classes = 38;
    // Build clean timing_log_probs for [2, 31, 3, 34, 4] (1 short vowel = 2 frames, 1 long vowel = 8 frames => ratio 4.0)
    const seq = [
      0, 2, 2, 31, 31, 3, 3, 34, 34, 34, 34, 34, 34, 34, 34, 4, 4, 0,
    ];
    const timingValues = new Float32Array(seq.length * classes).fill(-10);
    seq.forEach((tok, f) => {
      timingValues[f * classes + tok] = -0.05;
    });
    const spans = viterbiTimingSpans(
      timingValues,
      seq.length,
      classes,
      [2, 31, 3, 34, 4],
    );
    expect(spans).not.toBeNull();
    expect(spans![1].endFrame - spans![1].startFrame).toBe(2);
    expect(spans![3].endFrame - spans![3].startFrame).toBe(8);

    const logValues = new Float32Array(seq.length * classes).fill(-10);
    seq.forEach((tok, f) => {
      logValues[f * classes + tok] = -0.05;
    });
    const llRef = ctcLogLikelihood(
      logValues,
      seq.length,
      classes,
      [2, 31, 3, 34, 4],
    );
    const llWrong = ctcLogLikelihood(
      logValues,
      seq.length,
      classes,
      [2, 32, 3, 34, 4],
    );
    expect(llRef).toBeGreaterThan(llWrong);

    const folded = foldWordBarIntoBlank(logValues, seq.length, classes);
    expect(folded[1]).toBeLessThan(-1e20);

    const cal = parseCalibrationConfig({
      contexts: {
        c16_l64: {
          madd: {
            cuts: {
              fixed2: { "2|4": 11.555, "4|6": 21.5 },
              muttasil: { "2|4": 3.505, "4|6": 21.5 },
            },
          },
        },
      },
    });
    const slice: HeadTensorSlice = {
      startMs: 0,
      frameMs: 20,
      frames: seq.length,
      classes,
      values: timingValues,
    };
    const logSlice: HeadTensorSlice = {
      startMs: 0,
      frameMs: 40,
      frames: seq.length,
      classes,
      values: logValues,
    };

    // Fluent fixed2 natural madd (ratio 4.0 < 11.555) must produce ZERO false flags!
    const cleanFixed2 = evaluateCalibratedWord({
      surah: 2,
      ayah: 6,
      index: 1,
      refUnits: [2, 31, 3, 34, 4],
      uthmaniText: "ٱلَّذِينَ",
      madd: [
        {
          unit: 3,
          maddClass: "fixed2",
          allowed: [2],
          accepted: [2],
          canonical: 2,
          maddLetter: true,
        },
      ],
      strictness: "strict",
      calibration: cal,
      logProbs: logSlice,
      inter1LogProbs: logSlice,
      timingLogProbs: slice,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(cleanFixed2).toEqual([]);

    // Deliberately skipped ghunna (attr_ghunna class 0 = 0.92, nasal = 0.08) must be caught in strict mode!
    const ghunnaVals = new Float32Array(seq.length * 5);
    for (let f = 0; f < seq.length; f++) {
      ghunnaVals[f * 5 + 0] = 0.92; // none
      ghunnaVals[f * 5 + 3] = 0.08; // ikhfa
    }
    const missedGhunna = evaluateCalibratedWord({
      surah: 2,
      ayah: 6,
      index: 5,
      refUnits: [2, 31, 3, 34, 4],
      uthmaniText: "ءَأَنذَرْتَهُمْ",
      flags: [undefined, undefined, { ghunna: 3 }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: logSlice,
      inter1LogProbs: logSlice,
      timingLogProbs: slice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 5,
        values: ghunnaVals,
      },
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(missedGhunna.map((m) => m.errorClass)).toContain("tajweed_ikhfa");

    // Deliberately cut madd muttasil (ratio 2.0 < 3.505 -> count 2 instead of 4) caught even when alt form used!
    const shortMaddSeq = [0, 2, 2, 31, 31, 3, 3, 34, 34, 34, 34, 4, 4, 0];
    const shortMaddVals = new Float32Array(shortMaddSeq.length * classes).fill(
      -10,
    );
    shortMaddSeq.forEach((tok, f) => {
      shortMaddVals[f * classes + tok] = -0.05;
    });
    const cutMuttasil = evaluateCalibratedWord({
      surah: 2,
      ayah: 6,
      index: 3,
      refUnits: [2, 31, 3, 34, 4],
      uthmaniText: "سَوَآءٌ",
      madd: [
        {
          unit: 3,
          maddClass: "muttasil",
          allowed: [4, 5],
          accepted: [4, 5],
          canonical: 4,
          maddLetter: true,
        },
      ],
      strictness: "strict",
      calibration: cal,
      logProbs: {
        startMs: 0,
        frameMs: 40,
        frames: shortMaddSeq.length,
        classes,
        values: shortMaddVals,
      },
      inter1LogProbs: {
        startMs: 0,
        frameMs: 40,
        frames: shortMaddSeq.length,
        classes,
        values: shortMaddVals,
      },
      timingLogProbs: {
        startMs: 0,
        frameMs: 20,
        frames: shortMaddSeq.length,
        classes,
        values: shortMaddVals,
      },
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(cutMuttasil.map((m) => m.errorClass)).toContain("madd_short");
  });

  it("handles cross-word idgham after waqf and inter-word ikhfa bridges accurately", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(null);
    const makeTensor = (seq: number[], frameMs: number): HeadTensorSlice => {
      const values = new Float32Array(seq.length * classes).fill(-10);
      seq.forEach((tok, f) => {
        values[f * classes + tok] = -0.05;
      });
      return { startMs: 0, frameMs, frames: seq.length, classes, values };
    };

    // 1. Word-initial cross-word idgham (`kind: 4` on refU=0, e.g. `شَهِيدًاۗ وَمَا`)
    //    must be skipped when resuming fresh after waqf (`prevUnits` absent),
    //    and flagged when connected in wasl (`prevUnits` present) with low nasal prob.
    const singleSeq = [0, 2, 2, 31, 31, 3, 3, 0];
    const lowGhunnaSingle = new Float32Array(singleSeq.length * 5);
    for (let f = 0; f < singleSeq.length; f++) {
      lowGhunnaSingle[f * 5 + 0] = 0.95;
      lowGhunnaSingle[f * 5 + 4] = 0.05;
    }
    const idghamAfterWaqf = evaluateCalibratedWord({
      surah: 2,
      ayah: 143,
      index: 12,
      refUnits: [2, 31, 3],
      uthmaniText: "وَمَا",
      flags: [{ ghunna: 4 }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: makeTensor(singleSeq, 40),
      inter1LogProbs: makeTensor(singleSeq, 40),
      timingLogProbs: makeTensor(singleSeq, 20),
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: singleSeq.length,
        classes: 5,
        values: lowGhunnaSingle,
      },
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(idghamAfterWaqf).toEqual([]);

    const waslSeq = [0, 5, 5, 31, 31, 2, 2, 31, 31, 3, 3, 0];
    const lowGhunnaWasl = new Float32Array(waslSeq.length * 5);
    for (let f = 0; f < waslSeq.length; f++) {
      lowGhunnaWasl[f * 5 + 0] = 0.95;
      lowGhunnaWasl[f * 5 + 4] = 0.05;
    }
    const idghamInWasl = evaluateCalibratedWord({
      surah: 2,
      ayah: 143,
      index: 3,
      refUnits: [2, 31, 3],
      prevUnits: [5, 31],
      uthmaniText: "وَسَطٗا",
      flags: [{ ghunna: 4 }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: makeTensor(waslSeq, 40),
      inter1LogProbs: makeTensor(waslSeq, 40),
      timingLogProbs: makeTensor(waslSeq, 20),
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: waslSeq.length,
        classes: 5,
        values: lowGhunnaWasl,
      },
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(idghamInWasl.map((m) => m.errorClass)).toContain("tajweed_idgham");

    // 2. Word-final cross-word ikhfa (`kind: 3` on last unit) is skipped on genuine waqf,
    //    and captures an inter-word nasal bridge when `nextUnits` is present.
    const ikhfaOnWaqf = evaluateCalibratedWord({
      surah: 2,
      ayah: 144,
      index: 7,
      refUnits: [2, 31, 3],
      uthmaniText: "قِبۡلَةٗ",
      flags: [undefined, undefined, { ghunna: 3 }],
      pausedAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: makeTensor(singleSeq, 40),
      inter1LogProbs: makeTensor(singleSeq, 40),
      timingLogProbs: makeTensor(singleSeq, 20),
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: singleSeq.length,
        classes: 5,
        values: lowGhunnaSingle,
      },
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(ikhfaOnWaqf).toEqual([]);

    // 3. Measured 2-count ikhfa bridge (20 frames of silence/nasalization between word end and next word start)
    const bridgeSeq = [
      0, 2, 2, 31, 31, 3, 3,
      // 18 frames of inter-word ikhfa transition before next word `[6, 31]`
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 6, 31, 31, 0,
    ];
    const bridgeGhunna = new Float32Array(bridgeSeq.length * 5);
    for (let f = 0; f < bridgeSeq.length; f++) {
      // Strong nasal probability sits in the second half of the inter-word gap (frames 17..23)
      const inBridge = f >= 17 && f <= 23;
      bridgeGhunna[f * 5 + 0] = inBridge ? 0.08 : 0.95;
      bridgeGhunna[f * 5 + 3] = inBridge ? 0.92 : 0.05;
    }
    const ikhfaWithBridge = evaluateCalibratedWord({
      surah: 2,
      ayah: 144,
      index: 7,
      refUnits: [2, 31, 3],
      nextUnits: [6, 31],
      uthmaniText: "قِبۡلَةٗ",
      flags: [undefined, undefined, { ghunna: 3 }],
      pausedAfter: false,
      strictness: "strict",
      calibration: cal,
      logProbs: makeTensor(bridgeSeq, 40),
      inter1LogProbs: makeTensor(bridgeSeq, 40),
      timingLogProbs: makeTensor(bridgeSeq, 20),
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: bridgeSeq.length,
        classes: 5,
        values: bridgeGhunna,
      },
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(ikhfaWithBridge).toEqual([]);
  });

  it("folds wordBar frames in logProbs and avoids false cons_del on homorganic uu+و boundary glides", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(null);
    const makeTensor = (seq: number[], frameMs: number): HeadTensorSlice => {
      const values = new Float32Array(seq.length * classes).fill(-10);
      seq.forEach((tok, f) => {
        values[f * classes + tok] = -0.05;
      });
      return { startMs: 0, frameMs, frames: seq.length, classes, values };
    };

    // 1. Word boundary `wordBar` (ID 1) frames right before unit 0 (`2`) must not cause false cons_del
    const seqWithWordBar = [0, 5, 5, 31, 1, 1, 2, 31, 3, 32, 1, 0];
    const withWordBar = evaluateCalibratedWord({
      surah: 2,
      ayah: 144,
      index: 9,
      refUnits: [2, 31, 3, 32],
      prevUnits: [5, 31],
      uthmaniText: "فَوَلِّ",
      strictness: "strict",
      calibration: cal,
      logProbs: makeTensor(seqWithWordBar, 40),
      inter1LogProbs: makeTensor(seqWithWordBar, 40),
      timingLogProbs: makeTensor(seqWithWordBar, 20),
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [2, 2, 2],
      sessionTag: "t",
    });
    expect(withWordBar).toEqual([]);

    // 2. Homorganic boundary glide (`prevUnits` ends in `uu` [36] -> `activePath[0]` is `و` [29]):
    //    even when CTC merges `uu` + `و` into continuous `uu`, initial `و` must not false-flag `cons_del`.
    const mergedGlideSeq = [0, 5, 36, 36, 36, 1, 33, 6, 36, 0];
    const tokenName = (id: number) =>
      id === 36
        ? "uu"
        : id === 29
          ? "و"
          : id === 33
            ? "u"
            : id === 6
              ? "ج"
              : "ف";
    const glideBoundary = evaluateCalibratedWord({
      surah: 2,
      ayah: 144,
      index: 18,
      refUnits: [29, 33, 6, 36],
      prevUnits: [5, 36],
      uthmaniText: "وُجُوهَكُمۡ",
      strictness: "strict",
      calibration: cal,
      logProbs: makeTensor(mergedGlideSeq, 40),
      inter1LogProbs: makeTensor(mergedGlideSeq, 40),
      timingLogProbs: makeTensor(mergedGlideSeq, 20),
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [2, 2, 2],
      tokenName,
      sessionTag: "t",
    });
    expect(glideBoundary).toEqual([]);
  });

  it("labels a connected final noon phoneme as tanwin rather than a written letter", () => {
    const classes = 38;
    const heard = [0, 19, 31, 24, 35, 0];
    const values = new Float32Array(heard.length * classes).fill(-20);
    heard.forEach((unit, frame) => {
      values[frame * classes + unit] = -0.05;
    });
    const slice: HeadTensorSlice = {
      startMs: 0,
      frameMs: 40,
      frames: heard.length,
      classes,
      values,
    };
    const mistakes = evaluateCalibratedWord({
      surah: 3,
      ayah: 34,
      index: 6,
      refUnits: [19, 31, 24, 35, 26],
      uthmaniText: "عَلِيمٌ",
      forms: [
        {
          start: "wasl",
          end: "wasl",
          units: [19, 31, 24, 35, 26],
        },
        {
          start: "wasl",
          end: "waqf",
          units: [19, 31, 24, 35],
        },
      ],
      pausedAfter: false,
      strictness: "strict",
      calibration: parseCalibrationConfig(null),
      logProbs: slice,
      inter1LogProbs: slice,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      tokenName: (id) =>
        ({ 19: "ع", 24: "ل", 26: "ن", 31: "a", 35: "ii" })[id] ?? null,
      sessionTag: "tanwin",
    });

    expect(mistakes).toContainEqual(
      expect.objectContaining({
        detail: expect.objectContaining({
          ruleKey: "cons_del",
          expectedUnit: "ن",
          expectedUnitRole: "tanwin",
        }),
      }),
    );
  });

  it("formats expressive localized mistake descriptions without leaking phonetic ASCII", () => {
    const vowelSubAr = formatExpressiveMistakeReason(
      {
        errorClass: "short_vowel",
        detail: {
          ruleKey: "vowel_sub",
          expectedUnit: "i",
          heardUnit: "a",
          anchorLetter: "ب",
        },
      },
      "ar",
      "fallback",
    );
    expect(vowelSubAr).toBe("نُطِقَت الفتحة بدلًا من الكسرة على حرف «ب».");
    expect(vowelSubAr).not.toMatch(/[a-z]/i);

    const maddShortAr = formatExpressiveMistakeReason(
      {
        errorClass: "madd_short",
        detail: {
          maddClass: "muttasil",
          expectedCount: 4,
          observedCount: 2,
        },
      },
      "ar",
      "fallback",
    );
    expect(maddShortAr).toBe("قُصِّر المد المتصل إلى حركتين، والمطلوب ٤ حركات.");

    const consSubEn = formatExpressiveMistakeReason(
      {
        errorClass: "consonant_sad_sin",
        detail: {
          ruleKey: "cons_sub",
          expectedUnit: "س",
          heardUnit: "ص",
        },
      },
      "en",
      "fallback",
    );
    expect(consSubEn).toBe("Pronounced «ص» instead of «س».");

    const tanwinDeletionAr = formatExpressiveMistakeReason(
      {
        errorClass: "wrong_word",
        detail: {
          ruleKey: "cons_del",
          expectedUnit: "ن",
          expectedUnitRole: "tanwin",
        },
      },
      "ar",
      "fallback",
    );
    expect(tanwinDeletionAr).toBe("لم يُسمَع صوت التنوين بوضوح عند الوصل.");
    expect(tanwinDeletionAr).not.toContain("حرف");

    const shortToLongAr = formatExpressiveMistakeReason(
      {
        errorClass: "short_vowel",
        detail: {
          ruleKey: "short_to_long",
          expectedUnit: "a",
          heardUnit: "aa",
          anchorLetter: "د",
        },
      },
      "ar",
      "fallback",
    );
    expect(shortToLongAr).toBe("نُطِق مد الألف بدلًا من الفتحة على حرف «د».");
  });
});

describe("judgeTajweedFormerTake", () => {
  it("easy mode reports wrong words but ignores pronunciation and Tajweed heads", () => {
    const wrong = judgeTajweedFormerTake({
      words: [word({ observedUnits: [99, 98, 97, 96] })],
      strictness: "easy",
    });
    expect(wrong[0]).toMatchObject({
      errorClass: "wrong_word",
      severity: "major",
      location: "2:4:1",
    });

    const forgiving = judgeTajweedFormerTake({
      words: [
        word({
          observedUnits: [10, 32, 20, 31],
          flags: [{ qalqalah: 1 }],
          qalqalahProbabilities: [0.1, 0.1],
        }),
      ],
      strictness: "easy",
    });
    expect(forgiving).toEqual([]);
  });

  it("medium mode flags major pronunciation swaps but not Tajweed rules", () => {
    const mistakes = judgeTajweedFormerTake({
      words: [
        word({
          observedUnits: [10, 32, 20, 31],
          flags: [{ qalqalah: 1 }],
          qalqalahProbabilities: [0.1, 0.1],
        }),
      ],
      strictness: "medium",
    });
    expect(mistakes.length).toBeGreaterThanOrEqual(1);
    expect(mistakes.every((m) => m.severity === "major")).toBe(true);
  });

  it("suppresses word-end Tajweed flags when a legal waqf form matches", () => {
    const mistakes = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 11, 12],
          observedUnits: [10, 11],
          pausedAfter: true,
          forms: [{ start: "wasl", end: "waqf", units: [10, 11] }],
          flags: [{ qalqalah: 1 }],
          qalqalahProbabilities: [0.2, 0.2],
        }),
      ],
      strictness: "strict",
    });
    expect(mistakes).toEqual([]);
  });

  it("strict mode flags qalqalah, ghunna/ikhfa/idgham, and shadda when attributes are weak", () => {
    const qalqalah = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 3],
          observedUnits: [10, 3],
          flags: [{ qalqalah: 1 }],
          qalqalahProbabilities: [0.1, 0.1],
        }),
      ],
      strictness: "strict",
    });
    expect(qalqalah.map((m) => m.errorClass)).toContain("tajweed_qalqalah");
    expect(qalqalah[0].severity).toBe("tajweed");

    const shadda = judgeTajweedFormerTake({
      words: [
        word({
          flags: [{ geminate: true }],
          heldProbability: 0.2,
        }),
      ],
      strictness: "strict",
    });
    expect(shadda.map((m) => m.errorClass)).toContain("missing_shadda");
  });

  it("checks madd timing counts only in strict mode and honors calibration thresholds", () => {
    const madd = {
      unit: 1,
      maddClass: "muttasil",
      allowed: [4, 6],
      canonical: 4,
      maddLetter: true,
    };
    const short = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 34, 11],
          observedUnits: [10, 34, 11],
          madd: [madd],
          maddCounts: [undefined, 2, undefined],
        }),
      ],
      strictness: "strict",
    });
    expect(short[0]).toMatchObject({
      errorClass: "madd_short",
      severity: "tajweed",
      detail: { expectedCount: 4, observedCount: 2 },
    });

    const valid = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 34, 11],
          observedUnits: [10, 34, 11],
          madd: [madd],
          maddCounts: [undefined, 4, undefined],
        }),
      ],
      strictness: "strict",
    });
    expect(valid).toEqual([]);

    const medium = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 34, 11],
          observedUnits: [10, 34, 11],
          madd: [madd],
          maddCounts: [undefined, 2, undefined],
        }),
      ],
      strictness: "medium",
    });
    expect(medium).toEqual([]);

    const blocked = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 3],
          observedUnits: [10, 3],
          flags: [{ qalqalah: 1 }],
          qalqalahProbabilities: [0.2, 0.2],
        }),
      ],
      strictness: "strict",
      calibration: {
        threshold: () => 20,
      },
    });
    expect(blocked).toEqual([]);
  });

  it("never leaks raw numeric or phonetic IDs into expected/observed and accepts legal wasl forms", () => {
    const wrong = judgeTajweedFormerTake({
      words: [word({ observedUnits: [99, 98, 97, 96] })],
      strictness: "medium",
    });
    expect(wrong[0].expected).toBeUndefined();
    expect(wrong[0].observed).toBeUndefined();

    const withUthmani = judgeTajweedFormerTake({
      words: [word({ observedUnits: [99, 98, 97, 96], uthmaniText: "بِسْمِ" })],
      strictness: "medium",
    });
    expect(withUthmani[0].expected).toBe("بِسْمِ");

    // Legal wasl form should never trigger consonant substitution in medium/strict
    const legalWasl = judgeTajweedFormerTake({
      words: [
        word({
          refUnits: [10, 31, 20, 32],
          observedUnits: [10, 31, 20],
          forms: [{ start: "wasl", end: "wasl", units: [10, 31, 20] }],
        }),
      ],
      strictness: "medium",
    });
    expect(legalWasl).toEqual([]);

    // Missing shadda is flagged in medium mode too (lahn jali)
    const shaddaMedium = judgeTajweedFormerTake({
      words: [
        word({
          flags: [{ geminate: true }],
          heldProbability: 0.15,
        }),
      ],
      strictness: "medium",
    });
    expect(shaddaMedium.map((m) => m.errorClass)).toContain("missing_shadda");
  });

  it("still reports clean evaluated CTC classes to onEvaluatedSite when a different CTC class flags", () => {
    const classes = 40;
    const refUnits = [3, 31, 4]; // ب a ت
    // Produce strong log_probs for [3, 32, 4] (vowel_sub: a -> i, while cons_sub is clean).
    const sequence = [0, 3, 3, 0, 32, 32, 0, 4, 4, 0];
    const values = new Float32Array(sequence.length * classes).fill(-12);
    for (let f = 0; f < sequence.length; f++) {
      values[f * classes + sequence[f]] = -0.05;
    }
    const head = {
      startMs: 0,
      frameMs: 40,
      frames: sequence.length,
      classes,
      values,
    };
    const evaluatedSites: string[] = [];
    const calibration = parseCalibrationConfig(undefined, "tarteel", "strict");
    const mistakes = evaluateCalibratedWord({
      surah: 3,
      ayah: 35,
      index: 0,
      refUnits,
      strictness: "strict",
      calibration,
      logProbs: head,
      inter1LogProbs: head,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      sessionTag: "partial-ctc",
      onEvaluatedSite: (site) => evaluatedSites.push(site),
    });

    expect(mistakes.some((m) => m.id.endsWith(":site-vowel_sub"))).toBe(true);
    expect(evaluatedSites).not.toContain("site-vowel_sub");
    expect(evaluatedSites).toContain("site-cons_sub");
  });

  it("suppresses waqf madd iwad long_to_short on idgham-tanwin words whose wasl form omits noon (3:46:5 wakahlan)", () => {
    const classes = 40;
    const waslUnits = [28, 31, 23, 31, 27, 24, 31]; // وَكَهۡلٗا (wasl before وَمِنَ)
    const waqfUnits = [28, 31, 23, 31, 27, 24, 34]; // وَكَهۡلَا (waqf madd iwad)
    // Audio sounds like short final `a` (31) at waqf.
    const sequence = [0, 28, 31, 23, 31, 27, 24, 31, 0];
    const values = new Float32Array(sequence.length * classes).fill(-12);
    for (let f = 0; f < sequence.length; f++) {
      values[f * classes + sequence[f]] = -0.05;
    }
    const head = {
      startMs: 0,
      frameMs: 40,
      frames: sequence.length,
      classes,
      values,
    };
    const calibration = parseCalibrationConfig(undefined, "tarteel", "strict");
    const mistakes = evaluateCalibratedWord({
      surah: 3,
      ayah: 46,
      index: 4,
      refUnits: waslUnits,
      uthmaniText: "وَكَهۡلٗا",
      forms: [
        { start: "wasl", end: "wasl", units: waslUnits },
        { start: "wasl", end: "waqf", units: waqfUnits },
      ],
      pausedAfter: true,
      strictness: "strict",
      calibration,
      logProbs: head,
      inter1LogProbs: head,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      sessionTag: "idgham-iwad",
    });

    expect(mistakes.some((m) => m.id.endsWith(":site-long_to_short"))).toBe(
      false,
    );
  });

  it("skips corrupted blank log_probs CTC site scoring when logProbsDropout is true while selecting activeForm from inter1LogProbs", () => {
    const classes = 38;
    const units = [29, 33, 8, 34, 9, 32, 19, 36, 26, 31]; // يُخَٰدِعُونَ
    const blankSeq = new Array(units.length + 2).fill(0);
    const healthySeq = [0, ...units, 0];
    const makeHead = (seq: number[]): HeadTensorSlice => {
      const values = new Float32Array(seq.length * classes).fill(-12);
      for (let f = 0; f < seq.length; f++) {
        values[f * classes + seq[f]] = -0.05;
      }
      return { startMs: 0, frameMs: 40, frames: seq.length, classes, values };
    };
    const calibration = parseCalibrationConfig(undefined, "c16_l64", "strict");
    let capturedDiag = null as { logProbsDropout?: boolean } | null;

    const mistakes = evaluateCalibratedWord({
      surah: 2,
      ayah: 9,
      index: 0,
      refUnits: units,
      uthmaniText: "يُخَٰدِعُونَ",
      logProbsDropout: true,
      strictness: "strict",
      calibration,
      logProbs: makeHead(blankSeq),
      inter1LogProbs: makeHead(healthySeq),
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      sessionTag: "dropout-test",
      onDiagnostic: (diag) => {
        capturedDiag = diag;
      },
    });

    expect(mistakes).toEqual([]);
    expect(capturedDiag?.logProbsDropout).toBe(true);
  });

  it("fails closed on null or context-mismatched calibration and honors live geminationStatus off", () => {
    const nullCal = parseCalibrationConfig(null);
    expect(nullCal.isFallback).toBe(true);
    expect(nullCal.maddStatus).toBe("off");
    expect(nullCal.lazimStatus).toBe("off");
    expect(nullCal.qalqalahStatus).toBe("off");
    expect(nullCal.geminationStatus).toBe("off");

    const mismatchCal = parseCalibrationConfig(
      {
        default_context: "c16_l64",
        contexts: {
          c16_l64: {
            qalqalah: { status: "experimental", tau: 0.2646 },
            gemination: { status: "off", tau: 0.5085 },
            madd: { cuts: { fixed2: { "2|4": 11.882, "4|6": 23.6 } } },
          },
        },
      },
      "c8_l32",
    );
    expect(mismatchCal.isFallback).toBe(true);
    expect(mismatchCal.qalqalahStatus).toBe("off");
    expect(mismatchCal.maddStatus).toBe("off");

    const liveCal = parseCalibrationConfig(
      {
        default_context: "c16_l64",
        contexts: {
          c16_l64: {
            qalqalah: { status: "experimental", tau: 0.2646 },
            gemination: { status: "off", tau: 0.5085 },
            madd: {
              cuts: {
                fixed2: { "2|4": 11.882, "4|6": 23.6 },
                lazim: { status: "off", "2|4": 4.7, "4|6": 23.6 },
              },
            },
          },
        },
      },
      "c16_l64",
    );
    expect(liveCal.isFallback).toBe(false);
    expect(liveCal.maddStatus).toBe("validated");
    expect(liveCal.qalqalahStatus).toBe("experimental");
    expect(liveCal.qalqalahTau).toBe(0.2646);
    expect(liveCal.geminationStatus).toBe("off");
  });

  it("scores Qalqalah strictly on [e+2, e+14) < tau without maxBurst/ctcHeardBounce vetoes, abstains when truncated, and adds waqf kubra", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(
      {
        contexts: {
          c16_l64: {
            qalqalah: { status: "experimental", tau: 0.2646 },
          },
        },
      },
      "c16_l64",
    );
    // Word with internal sakin `ج` (id 6) at unit 2: `[2, 31, 6, 9, 31]`
    // Span for unit 2 (`ج`): frames 5..6 (endFrame = 7), so `[e+2, e+14)` is `[9, 21)`.
    const seq = [
      0, 2, 2, 31, 31, 6, 6, 9, 9, 31, 31, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ];
    const timingVals = new Float32Array(seq.length * classes).fill(-10);
    seq.forEach((tok, f) => {
      timingVals[f * classes + tok] = -0.05;
    });
    const timingSlice: HeadTensorSlice = {
      startMs: 0,
      frameMs: 20,
      frames: seq.length,
      classes,
      values: timingVals,
    };

    // 1. Weak qalqalah with one noisy 20ms spike (`maxBurst = 0.60 > 1.6*tau`)
    //    must STILL be flagged (mean over 12 frames = 0.60 / 12 = 0.05 < 0.2646).
    const weakQalVals = new Float32Array(seq.length * 3);
    for (let f = 0; f < seq.length; f++) {
      weakQalVals[f * 3 + 0] = 1;
    }
    weakQalVals[10 * 3 + 0] = 0.4;
    weakQalVals[10 * 3 + 1] = 0.6;
    const weakDiag: CalibratedWordDiagnostic[] = [];
    const weakMistakes = evaluateCalibratedWord({
      surah: 54,
      ayah: 7,
      index: 4,
      refUnits: [2, 31, 6, 9, 31],
      flags: [undefined, undefined, { qalqalahSite: true }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: timingSlice,
      gemHead: null,
      qalqalahHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 3,
        values: weakQalVals,
      },
      runningShortVowelSpans: [],
      sessionTag: "qal-weak",
      onDiagnostic: (d) => weakDiag.push(d),
    });
    expect(weakMistakes.map((m) => m.errorClass)).toEqual(["tajweed_qalqalah"]);
    expect(weakDiag[0].qalqalah?.[0].pBurst).toBeCloseTo(0.05, 2);

    // 2. Real qalqalah whose closure frames [e, e+2) are 0 but [e+2, e+14) averages 0.30 >= 0.2646 passes!
    const goodQalVals = new Float32Array(seq.length * 3);
    for (let f = 0; f < seq.length; f++) {
      const inRelease = f >= 9 && f < 21;
      goodQalVals[f * 3 + 0] = inRelease ? 0.7 : 1;
      goodQalVals[f * 3 + 1] = inRelease ? 0.3 : 0;
    }
    const evaluatedGood: string[] = [];
    const goodMistakes = evaluateCalibratedWord({
      surah: 54,
      ayah: 7,
      index: 4,
      refUnits: [2, 31, 6, 9, 31],
      flags: [undefined, undefined, { qalqalahSite: true }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: timingSlice,
      gemHead: null,
      qalqalahHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 3,
        values: goodQalVals,
      },
      runningShortVowelSpans: [],
      sessionTag: "qal-good",
      onEvaluatedSite: (s) => evaluatedGood.push(s),
    });
    expect(goodMistakes).toEqual([]);
    expect(evaluatedGood).toContain("qalqalah-2");

    // 3. Truncated head (`frames < e + 14`) abstains: neither flags nor reports clean!
    const shortEvaluated: string[] = [];
    const shortDiags: CalibratedWordDiagnostic[] = [];
    const shortMistakes = evaluateCalibratedWord({
      surah: 54,
      ayah: 7,
      index: 4,
      refUnits: [2, 31, 6, 9, 31],
      flags: [undefined, undefined, { qalqalahSite: true }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: timingSlice,
      gemHead: null,
      qalqalahHead: {
        startMs: 0,
        frameMs: 20,
        frames: 15, // e+14 = 21 > 15 -> abstain
        classes: 3,
        values: weakQalVals.subarray(0, 15 * 3),
      },
      runningShortVowelSpans: [],
      sessionTag: "qal-short",
      onDiagnostic: (d) => shortDiags.push(d),
      onEvaluatedSite: (s) => shortEvaluated.push(s),
    });
    expect(shortMistakes).toEqual([]);
    expect(shortEvaluated).not.toContain("qalqalah-2");
    expect(shortDiags[0].qalqalah?.[0].abstained).toBe(true);

    // 4. Waqf-introduced final kubra site (e.g. `أَحَدٌ` -> waqf `[2, 31, 7, 31, 9]`)
    //    is checked even when canonical wasl `flags` had no `qalqalahSite`.
    const waqfSeq = [
      0, 2, 31, 7, 31, 9, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ];
    const waqfTimingVals = new Float32Array(waqfSeq.length * classes).fill(-10);
    waqfSeq.forEach((tok, f) => {
      waqfTimingVals[f * classes + tok] = -0.05;
    });
    const waqfQalVals = new Float32Array(waqfSeq.length * 3);
    for (let f = 0; f < waqfSeq.length; f++) waqfQalVals[f * 3 + 0] = 1;
    const waqfMistakes = evaluateCalibratedWord({
      surah: 112,
      ayah: 1,
      index: 3,
      refUnits: [2, 31, 7, 31, 9, 33, 26],
      forms: [
        { start: "wasl", end: "wasl", units: [2, 31, 7, 31, 9, 33, 26] },
        { start: "wasl", end: "waqf", units: [2, 31, 7, 31, 9] },
      ],
      flags: [undefined, undefined, undefined, undefined, undefined],
      pausedAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: {
        startMs: 0,
        frameMs: 20,
        frames: waqfSeq.length,
        classes,
        values: waqfTimingVals,
      },
      gemHead: null,
      qalqalahHead: {
        startMs: 0,
        frameMs: 20,
        frames: waqfSeq.length,
        classes: 3,
        values: waqfQalVals,
      },
      runningShortVowelSpans: [],
      sessionTag: "qal-waqf",
    });
    expect(waqfMistakes.map((m) => m.errorClass)).toEqual(["tajweed_qalqalah"]);
  });

  it("requires >= 5 contiguous Ghunna frames, logs pOblig diagnostics, removes zero-bypass, and uses nextWordOnsetMs or abstains on cross-word kind 3/4", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(
      {
        contexts: {
          c16_l64: {
            madd: { cuts: { fixed2: { "2|4": 11.882, "4|6": 23.6 } } },
          },
        },
      },
      "c16_l64",
    );
    // Word with internal kind=3 ikhfa at unit 2 (`[2, 31, 26, 3, 31]`), span for unit 2 is frames 5..11
    const seq = [0, 2, 2, 31, 31, 26, 26, 26, 26, 26, 26, 26, 3, 3, 31, 31, 0];
    const timingVals = new Float32Array(seq.length * classes).fill(-10);
    seq.forEach((tok, f) => {
      timingVals[f * classes + tok] = -0.05;
    });
    const timingSlice: HeadTensorSlice = {
      startMs: 0,
      frameMs: 20,
      frames: seq.length,
      classes,
      values: timingVals,
    };

    // 1. Scattered 4 frames (2 + gap + 2) => longestRun = 2 < 5 => FLAGGED!
    const rushedGhunna = new Float32Array(seq.length * 5);
    for (let f = 0; f < seq.length; f++) rushedGhunna[f * 5 + 0] = 1;
    for (const f of [6, 7, 9, 10]) {
      rushedGhunna[f * 5 + 0] = 0.2;
      rushedGhunna[f * 5 + 3] = 0.8;
    }
    const rushedDiags: CalibratedWordDiagnostic[] = [];
    const rushedMistakes = evaluateCalibratedWord({
      surah: 2,
      ayah: 4,
      index: 3,
      refUnits: [2, 31, 26, 3, 31],
      flags: [undefined, undefined, { ghunna: 3 }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: timingSlice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 5,
        values: rushedGhunna,
      },
      runningShortVowelSpans: [],
      sessionTag: "ghunna-rushed",
      onDiagnostic: (d) => rushedDiags.push(d),
    });
    expect(rushedMistakes.map((m) => m.errorClass)).toEqual(["tajweed_ikhfa"]);
    expect(rushedDiags[0].ghunna?.[0].longestRun).toBe(2);
    expect(rushedDiags[0].ghunna?.[0].pObligRun).toBe(2);

    // 2. Contiguous 6 frames of ikhfa => longestRun = 6 >= 5 => PASSES and logs pObligRun=6!
    const heldGhunna = new Float32Array(seq.length * 5);
    for (let f = 0; f < seq.length; f++) heldGhunna[f * 5 + 0] = 1;
    for (let f = 5; f < 11; f++) {
      heldGhunna[f * 5 + 0] = 0.1;
      heldGhunna[f * 5 + 3] = 0.85;
      heldGhunna[f * 5 + 1] = 0.05;
    }
    const heldDiags: CalibratedWordDiagnostic[] = [];
    const heldMistakes = evaluateCalibratedWord({
      surah: 2,
      ayah: 4,
      index: 3,
      refUnits: [2, 31, 26, 3, 31],
      flags: [undefined, undefined, { ghunna: 3 }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: timingSlice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 5,
        values: heldGhunna,
      },
      runningShortVowelSpans: [],
      sessionTag: "ghunna-held",
      onDiagnostic: (d) => heldDiags.push(d),
    });
    expect(heldMistakes).toEqual([]);
    expect(heldDiags[0].ghunna?.[0].longestRun).toBe(6);
    expect(heldDiags[0].ghunna?.[0].pObligRun).toBe(6);

    // 2b. Plain un-held nasal (class 1 `plain` = 0.90, `pOblig` = 0.05) across the whole
    //     span must STILL be caught (Izhar instead of obligatory Ikhfa -> `pObligRun = 0 < 5`)!
    const plainOnlyGhunna = new Float32Array(seq.length * 5);
    for (let f = 0; f < seq.length; f++) {
      plainOnlyGhunna[f * 5 + 0] = 0.05; // none
      plainOnlyGhunna[f * 5 + 1] = 0.9; // plain (NOT obligatory!)
      plainOnlyGhunna[f * 5 + 3] = 0.05; // ikhfa
    }
    const plainDiags: CalibratedWordDiagnostic[] = [];
    const plainMistakes = evaluateCalibratedWord({
      surah: 2,
      ayah: 4,
      index: 3,
      refUnits: [2, 31, 26, 3, 31],
      flags: [undefined, undefined, { ghunna: 3 }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: timingSlice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 5,
        values: plainOnlyGhunna,
      },
      runningShortVowelSpans: [],
      sessionTag: "ghunna-plain",
      onDiagnostic: (d) => plainDiags.push(d),
    });
    expect(plainMistakes.map((m) => m.errorClass)).toEqual(["tajweed_ikhfa"]);
    expect(plainDiags[0].ghunna?.[0].pObligRun).toBe(0);
    expect(plainDiags[0].ghunna?.[0].pPlainMean).toBeCloseTo(0.9, 1);

    // 3. Cross-word word-final kind=3 ikhfa (`54:10:4 مَغۡلُوبٞ`) with `nextUnits` omitted:
    //    - Without `nextWordOnsetMs`: abstains!
    //    - With `nextWordOnsetMs` and `ghunnaHead` spanning the bridge: passes when nasal is held across the gap,
    //      and flags even if `maxNasal === 0` (no zero-bypass!).
    const cwUnits = [25, 31, 20, 24, 36, 3, 33, 30];
    const cwSeq = [0, 25, 31, 20, 24, 36, 3, 33, 30, 30, 0];
    const cwTimingVals = new Float32Array(cwSeq.length * classes).fill(-10);
    cwSeq.forEach((tok, f) => {
      cwTimingVals[f * classes + tok] = -0.05;
    });
    const cwTimingSlice: HeadTensorSlice = {
      startMs: 1000,
      frameMs: 20,
      frames: cwSeq.length,
      classes,
      values: cwTimingVals,
    };
    const cwGhunnaFrames = 30; // covers 1000..1600ms (nextWordOnsetMs = 1500ms)
    const cwGhunnaHeld = new Float32Array(cwGhunnaFrames * 5);
    for (let f = 0; f < cwGhunnaFrames; f++) cwGhunnaHeld[f * 5 + 0] = 1;
    // Held ikhfa across frames 14..22 (1280..1440ms, past timingSlice end 1220ms!)
    for (let f = 14; f < 22; f++) {
      cwGhunnaHeld[f * 5 + 0] = 0.1;
      cwGhunnaHeld[f * 5 + 3] = 0.9;
    }
    const cwFlags = [
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { ghunna: 3 },
    ];

    const abstainDiags: CalibratedWordDiagnostic[] = [];
    const abstainMistakes = evaluateCalibratedWord({
      surah: 54,
      ayah: 10,
      index: 3,
      refUnits: cwUnits,
      flags: cwFlags,
      pausedAfter: false,
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: cwTimingSlice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 1000,
        frameMs: 20,
        frames: cwGhunnaFrames,
        classes: 5,
        values: cwGhunnaHeld,
      },
      runningShortVowelSpans: [],
      sessionTag: "cw-abstain",
      onDiagnostic: (d) => abstainDiags.push(d),
    });
    expect(abstainMistakes).toEqual([]);
    expect(abstainDiags[0].ghunna?.[0].abstained).toBe(true);

    const bridgedMistakes = evaluateCalibratedWord({
      surah: 54,
      ayah: 10,
      index: 3,
      refUnits: cwUnits,
      flags: cwFlags,
      pausedAfter: false,
      nextWordOnsetMs: 1500,
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: cwTimingSlice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 1000,
        frameMs: 20,
        frames: cwGhunnaFrames,
        classes: 5,
        values: cwGhunnaHeld,
      },
      runningShortVowelSpans: [],
      sessionTag: "cw-bridged",
    });
    expect(bridgedMistakes).toEqual([]);

    const zeroGhunna = new Float32Array(cwGhunnaFrames * 5);
    for (let f = 0; f < cwGhunnaFrames; f++) zeroGhunna[f * 5 + 0] = 1; // exact 0.000 nasal
    const zeroFlagged = evaluateCalibratedWord({
      surah: 54,
      ayah: 10,
      index: 3,
      refUnits: cwUnits,
      flags: cwFlags,
      pausedAfter: false,
      nextWordOnsetMs: 1500,
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: cwTimingSlice,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 1000,
        frameMs: 20,
        frames: cwGhunnaFrames,
        classes: 5,
        values: zeroGhunna,
      },
      runningShortVowelSpans: [],
      sessionTag: "cw-zero",
    });
    expect(zeroFlagged.map((m) => m.errorClass)).toEqual(["tajweed_ikhfa"]);
  });

  it("does not mark a second failing CTC class clean when bestFlag emits only the top class", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(null);
    // Ref: `[5, 31, 6, 32]` (تَ جِ). Audio has BOTH wrong consonant (`5 -> 16`) AND wrong vowel (`32 -> 33`).
    const heardSeq = [0, 16, 16, 31, 31, 6, 6, 33, 33, 0];
    const values = new Float32Array(heardSeq.length * classes).fill(-12);
    heardSeq.forEach((tok, f) => {
      values[f * classes + tok] = -0.05;
    });
    const head: HeadTensorSlice = {
      startMs: 0,
      frameMs: 40,
      frames: heardSeq.length,
      classes,
      values,
    };
    const evaluatedSites: string[] = [];
    const mistakes = evaluateCalibratedWord({
      surah: 2,
      ayah: 10,
      index: 0,
      refUnits: [5, 31, 6, 32],
      strictness: "strict",
      calibration: cal,
      logProbs: head,
      inter1LogProbs: head,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      sessionTag: "multi-ctc",
      onEvaluatedSite: (s) => evaluatedSites.push(s),
    });
    expect(mistakes.length).toBe(1);
    expect(evaluatedSites).not.toContain("site-cons_sub");
    expect(evaluatedSites).not.toContain("site-vowel_sub");
  });

  it("allows mid-ayah waqf form competition on maybePausedAfter and promotes madd + skips cross-word ghunna when waqf wins", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(
      {
        contexts: {
          c16_l64: {
            madd: {
              cuts: {
                fixed2: { "2|4": 11.555, "4|6": 21.5 },
                free: { "2|4": 4.5, "4|6": 21.5 },
              },
            },
          },
        },
      },
      "c16_l64",
    );
    // Mid-ayah word (NOT crossAyah): wasl `[2, 34, 5, 33, 26]` (e.g. `ءَايَةٌ` + tanwin),
    // waqf `[2, 34, 27]` (`ءَايَةْ` -> long vowel + final consonant `ه`).
    // Acoustic audio matches waqf `[2, 34x16, 27]` (ratio = 16 / 2 = 8 -> 2/4 counts -> free [2,4,6] accepts 4!).
    const waslUnits = [2, 34, 5, 33, 26];
    const waqfUnits = [2, 34, 27];
    const audioSeq = [
      0, 2, 2, ...Array.from({ length: 16 }, () => 34), 27, 27, 0,
    ];
    const vals = new Float32Array(audioSeq.length * classes).fill(-12);
    audioSeq.forEach((tok, f) => {
      vals[f * classes + tok] = -0.05;
    });
    const logHead: HeadTensorSlice = {
      startMs: 0,
      frameMs: 40,
      frames: audioSeq.length,
      classes,
      values: vals,
    };
    const timingHead: HeadTensorSlice = {
      startMs: 0,
      frameMs: 20,
      frames: audioSeq.length,
      classes,
      values: vals,
    };
    const emptyGhunna = new Float32Array(audioSeq.length * 5);
    for (let f = 0; f < audioSeq.length; f++) emptyGhunna[f * 5 + 0] = 1;

    const mistakes = evaluateCalibratedWord({
      surah: 3,
      ayah: 41,
      index: 4,
      refUnits: waslUnits,
      forms: [
        { start: "wasl", end: "wasl", units: waslUnits },
        { start: "wasl", end: "waqf", units: waqfUnits },
      ],
      madd: [
        {
          unit: 1,
          maddClass: "fixed2",
          allowed: [2],
          accepted: [2],
          canonical: 2,
          maddLetter: true,
        },
      ],
      flags: [undefined, undefined, undefined, undefined, { ghunna: 3 }],
      pausedAfter: false,
      maybePausedAfter: true,
      stoppableAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: logHead,
      inter1LogProbs: logHead,
      timingLogProbs: timingHead,
      gemHead: null,
      qalqalahHead: null,
      ghunnaHead: {
        startMs: 0,
        frameMs: 20,
        frames: audioSeq.length,
        classes: 5,
        values: emptyGhunna,
      },
      runningShortVowelSpans: [1, 1, 1],
      sessionTag: "mid-ayah-waqf",
    });
    // Waqf form won on acoustic likelihood -> madd promoted to free [2,4,6] AND cross-word kind=3 ikhfa skipped!
    expect(mistakes).toEqual([]);
  });

  it("enforces waqfAcousticMargin on brief mid-ayah gaps and scores truncated Qalqalah at confirmed end of take", () => {
    const classes = 38;
    const cal = parseCalibrationConfig(
      {
        contexts: {
          c16_l64: {
            qalqalah: { status: "experimental", tau: 0.2646 },
          },
        },
      },
      "c16_l64",
    );
    // Word with internal sakin `ج` (id 6) at unit 2: `[2, 31, 6, 9, 31]`, endFrame=7 -> fStart=9
    const seq = [0, 2, 2, 31, 31, 6, 6, 9, 9, 31, 31, 0, 0, 0, 0];
    const timingVals = new Float32Array(seq.length * classes).fill(-10);
    seq.forEach((tok, f) => {
      timingVals[f * classes + tok] = -0.05;
    });
    const weakQal = new Float32Array(seq.length * 3);
    for (let f = 0; f < seq.length; f++) weakQal[f * 3 + 0] = 1;

    // 15 frames total -> eFrame=7 -> [9..15) has 6 frames (>= 4): abstains mid-stream, flags at end of take!
    const midStream = evaluateCalibratedWord({
      surah: 54,
      ayah: 7,
      index: 4,
      refUnits: [2, 31, 6, 9, 31],
      flags: [undefined, undefined, { qalqalahSite: true }, undefined, undefined],
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes,
        values: timingVals,
      },
      gemHead: null,
      qalqalahHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 3,
        values: weakQal,
      },
      runningShortVowelSpans: [],
      sessionTag: "qal-eot-mid",
    });
    expect(midStream).toEqual([]);

    const endOfTake = evaluateCalibratedWord({
      surah: 54,
      ayah: 7,
      index: 4,
      refUnits: [2, 31, 6, 9, 31],
      flags: [undefined, undefined, { qalqalahSite: true }, undefined, undefined],
      isEndOfTake: true,
      strictness: "strict",
      calibration: cal,
      logProbs: null,
      inter1LogProbs: null,
      timingLogProbs: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes,
        values: timingVals,
      },
      gemHead: null,
      qalqalahHead: {
        startMs: 0,
        frameMs: 20,
        frames: seq.length,
        classes: 3,
        values: weakQal,
      },
      runningShortVowelSpans: [],
      sessionTag: "qal-eot-end",
    });
    expect(endOfTake.map((m) => m.errorClass)).toEqual(["tajweed_qalqalah"]);
  });

  it("flags dropped waqf madd iwad (aa -> sukun on 3:113:2 سَوَآءٗۗ) with masculine Arabic copy", () => {
    const classes = 40;
    const waslUnits = [13, 31, 28, 34, 2, 31];
    const waqfUnits = [13, 31, 28, 34, 2, 34];
    // Reciter stopped with sukun on hamzah: [س a و aa ء] (no closing aa)
    const seq = [0, 13, 31, 28, 34, 34, 2, 0, 0];
    const values = new Float32Array(seq.length * classes).fill(-12);
    for (let f = 0; f < seq.length; f++) {
      values[f * classes + seq[f]] = -0.05;
    }
    const head = {
      startMs: 0,
      frameMs: 40,
      frames: seq.length,
      classes,
      values,
    };
    const tokenNames: Record<number, string> = {
      2: "ء",
      13: "س",
      28: "و",
      31: "a",
      34: "aa",
    };

    const mistakes = evaluateCalibratedWord({
      surah: 3,
      ayah: 113,
      index: 1,
      refUnits: waslUnits,
      uthmaniText: "سَوَآءٗۗ",
      forms: [
        { start: "wasl", end: "wasl", units: waslUnits },
        { start: "wasl", end: "waqf", units: waqfUnits },
      ],
      pausedAfter: true,
      strictness: "strict",
      calibration: parseCalibrationConfig(
        {
          default_context: "c16_l64",
          contexts: {
            c16_l64: {
              sites: {
                vowel_del: { status: "validated", thresholds: { strict: 0.93 } },
                long_to_short: { status: "validated", thresholds: { strict: 0.43 } },
              },
            },
          },
        },
        "c16_l64",
        "strict",
      ),
      logProbs: head,
      inter1LogProbs: head,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      tokenName: (id) => tokenNames[id] ?? null,
      sessionTag: "sawa-waqf-del",
    });

    const delMistake = mistakes.find((m) => m.detail?.ruleKey === "vowel_del");
    expect(delMistake).toBeDefined();
    expect(delMistake?.detail?.expectedUnit).toBe("aa");
    expect(delMistake?.detail?.anchorLetter).toBe("ء");
    expect(formatExpressiveMistakeReason(delMistake!, "ar", "fallback")).toBe(
      "سقط مد الألف على حرف «ء» أثناء النطق.",
    );
  });

  it("flags sukun on an idgham-tanwin-fathah word even when a brief stop picks wasl, but respects the 1.8 floor", () => {
    const classes = 40;
    const waslUnits = [13, 31, 28, 34, 2, 31];
    const waqfUnits = [13, 31, 28, 34, 2, 34];
    const cal = parseCalibrationConfig(
      {
        default_context: "c16_l64",
        contexts: {
          c16_l64: {
            sites: {
              vowel_del: { status: "validated", thresholds: { strict: 0.93 } },
            },
          },
        },
      },
      "c16_l64",
      "strict",
    );
    const tokenNames: Record<number, string> = {
      2: "ء",
      13: "س",
      28: "و",
      31: "a",
      34: "aa",
    };

    // Case 1: complete sukun [س a و aa ء] with a faint residual `a` (-3.0) vs `aa` (-8.0)
    // so `wasl` beats `waqf`, yet deleting `a` beats `wasl` by > 1.8 nats.
    const seq = [0, 13, 31, 28, 34, 34, 2, 0, 0];
    const sukunVals = new Float32Array(seq.length * classes).fill(-12);
    for (let f = 0; f < seq.length; f++) {
      sukunVals[f * classes + seq[f]] = -0.05;
    }
    sukunVals[7 * classes + 31] = -3.0;
    sukunVals[7 * classes + 34] = -8.0;
    const sukunHead = {
      startMs: 0,
      frameMs: 40,
      frames: seq.length,
      classes,
      values: sukunVals,
    };

    const flagged = evaluateCalibratedWord({
      surah: 3,
      ayah: 113,
      index: 1,
      refUnits: waslUnits,
      uthmaniText: "سَوَآءٗۗ",
      forms: [
        { start: "wasl", end: "wasl", units: waslUnits },
        { start: "wasl", end: "waqf", units: waqfUnits },
      ],
      pausedAfter: false,
      maybePausedAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: sukunHead,
      inter1LogProbs: sukunHead,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      tokenName: (id) => tokenNames[id] ?? null,
      sessionTag: "sawa-wasl-sukun",
    });
    expect(flagged.some((m) => m.detail?.ruleKey === "vowel_del")).toBe(true);

    // Case 2: mildly softened `a` (-1.3 vs blank -0.3) -> deletion LLR ~1.0 < 1.8 floor -> not flagged.
    const softVals = new Float32Array(seq.length * classes).fill(-12);
    for (let f = 0; f < seq.length; f++) {
      softVals[f * classes + seq[f]] = -0.05;
    }
    softVals[7 * classes + 0] = -0.3;
    softVals[7 * classes + 31] = -1.3;
    const softHead = {
      startMs: 0,
      frameMs: 40,
      frames: seq.length,
      classes,
      values: softVals,
    };

    const clean = evaluateCalibratedWord({
      surah: 3,
      ayah: 113,
      index: 1,
      refUnits: waslUnits,
      uthmaniText: "سَوَآءٗۗ",
      forms: [
        { start: "wasl", end: "wasl", units: waslUnits },
        { start: "wasl", end: "waqf", units: waqfUnits },
      ],
      pausedAfter: false,
      maybePausedAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: softHead,
      inter1LogProbs: softHead,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      tokenName: (id) => tokenNames[id] ?? null,
      sessionTag: "sawa-wasl-soft",
    });
    expect(clean.some((m) => m.detail?.ruleKey === "vowel_del")).toBe(false);
  });

  it("scores waqf madd iwad vowel_del on acoustic inter1_log_probs even when log_probs hallucinates aa", () => {
    const classes = 40;
    const waslUnits = [2, 31, 21, 28, 34, 6, 31];
    const waqfUnits = [2, 31, 21, 28, 34, 6, 34]; // أَفۡوَاجٗا
    const cal = parseCalibrationConfig(
      {
        default_context: "c16_l64",
        contexts: {
          c16_l64: {
            fusion: { a: { default: 0.8 } },
            sites: {
              vowel_del: { status: "validated", thresholds: { strict: 2.04 } },
            },
          },
        },
      },
      "c16_l64",
      "strict",
    );
    const tokenNames: Record<number, string> = {
      2: "ء",
      6: "ج",
      21: "ف",
      28: "و",
      31: "a",
      34: "aa",
    };

    // Final `log_probs` hallucinates `aa` (34) after `ج` (6) during silence (`dLp < 0`).
    const lpSeq = [0, 2, 31, 21, 28, 34, 34, 6, 34, 0];
    const lpVals = new Float32Array(lpSeq.length * classes).fill(-12);
    for (let f = 0; f < lpSeq.length; f++) lpVals[f * classes + lpSeq[f]] = -0.05;

    // Acoustic `inter1_log_probs` hears pure silence after `ج` (`dI1 >> 3.0`).
    const i1Seq = [0, 2, 31, 21, 28, 34, 34, 6, 0, 0];
    const i1Vals = new Float32Array(i1Seq.length * classes).fill(-12);
    for (let f = 0; f < i1Seq.length; f++) i1Vals[f * classes + i1Seq[f]] = -0.05;

    const lpHead = { startMs: 0, frameMs: 40, frames: lpSeq.length, classes, values: lpVals };
    const i1Head = { startMs: 0, frameMs: 40, frames: i1Seq.length, classes, values: i1Vals };

    const caught = evaluateCalibratedWord({
      surah: 78,
      ayah: 18,
      index: 5,
      // Ayah-end words store the waqf form in `refUnits` while cross-ayah wasl lives in `forms`.
      refUnits: waqfUnits,
      uthmaniText: "أَفۡوَاجٗا",
      forms: [
        { start: "wasl", end: "waqf", units: waqfUnits },
        { start: "wasl", end: "wasl", units: waslUnits, crossAyah: true },
      ],
      pausedAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: lpHead,
      inter1LogProbs: i1Head,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      tokenName: (id) => tokenNames[id] ?? null,
      sessionTag: "afwaja-hallucinated-lp",
    });
    expect(caught.some((m) => m.detail?.ruleKey === "vowel_del")).toBe(true);

    // When `inter1_log_probs` genuinely hears `aa` too (correct Madd 'Iwad), do not flag.
    const clean = evaluateCalibratedWord({
      surah: 78,
      ayah: 18,
      index: 5,
      refUnits: waqfUnits,
      uthmaniText: "أَفۡوَاجٗا",
      forms: [
        { start: "wasl", end: "waqf", units: waqfUnits },
        { start: "wasl", end: "wasl", units: waslUnits, crossAyah: true },
      ],
      pausedAfter: true,
      strictness: "strict",
      calibration: cal,
      logProbs: lpHead,
      inter1LogProbs: lpHead,
      timingLogProbs: null,
      gemHead: null,
      qalqalahHead: null,
      runningShortVowelSpans: [],
      tokenName: (id) => tokenNames[id] ?? null,
      sessionTag: "afwaja-clean-i1",
    });
    expect(clean.some((m) => m.detail?.ruleKey === "vowel_del")).toBe(false);
  });
});
