import type {
  ActiveMistake,
  MemorizationStrictness,
  MistakeClass,
  MistakeSeverity,
  WordRef,
} from "@/app/lib/recitation-tracker/types";
import { formatWordLocation } from "@/app/lib/recitation-tracker/word-map";
import { mapTajweedFormerWordToFurqanRef } from "@/app/lib/recitation-tracker/tajweedformer-word-map";

export const FUSED_CLIP_NATS = 30;
export const BLANK_TOKEN_ID = 0;
export const WORD_BAR_TOKEN_ID = 1;
export const VOWEL_CLASS_IDS = new Set([31, 32, 33, 34, 35, 36]);
export const SHORT_VOWEL_IDS = new Set([31, 32, 33]);
export const LONG_VOWEL_IDS = new Set([34, 35, 36]);
export const QALQALAH_LETTER_IDS = new Set([3, 6, 9, 17, 22]);

const NOON_TOKEN_ID = 26;
const IKHFA_NASAL_TOKEN_ID = 30;
const FATHA_TOKEN_ID = 31;
const ALIF_MADD_TOKEN_ID = 34;
const NEG_INF = -1e30;

function isConsonantId(id: number): boolean {
  return id >= 2 && id <= 29;
}

function logAddExp(a: number, b: number): number {
  if (a <= NEG_INF) return b;
  if (b <= NEG_INF) return a;
  if (a > b) return a + Math.log1p(Math.exp(b - a));
  return b + Math.log1p(Math.exp(a - b));
}

/** Clips an LLR to [-30, 30]; NaN becomes -30 per the Quran Lab engine spec. */
export function clipLlr(value: number): number {
  if (!Number.isFinite(value)) return -FUSED_CLIP_NATS;
  return Math.max(-FUSED_CLIP_NATS, Math.min(FUSED_CLIP_NATS, value));
}

/**
 * Dual-head fused LLR: `a * llrLog + (1 - a) * llrInter`, failed/non-finite
 * results become -30, then clipped. Never clip each head before fusing.
 */
export function fuseLlr(llrLog: number, llrInter: number, alpha = 0.5): number {
  const raw = alpha * llrLog + (1 - alpha) * llrInter;
  return clipLlr(Number.isFinite(raw) ? raw : -FUSED_CLIP_NATS);
}

export type MaddCutPair = { first: number; second: number };

export type MaddCountCuts = {
  fixed2?: MaddCutPair;
  free?: MaddCutPair;
  muttasil?: MaddCutPair;
  lazim?: MaddCutPair;
};

/**
 * Default calibrated cuts from Quran Lab's V4 `strict` preset on H-time
 * `timing_log_probs` Viterbi spans (overridden live from `model.calibration`).
 */
export const DEFAULT_MADD_CUTS: Required<MaddCountCuts> = {
  fixed2: { first: 11.555, second: 21.5 },
  free: { first: 4.5, second: 21.5 },
  muttasil: { first: 3.505, second: 21.5 },
  lazim: { first: 4.5, second: 21.5 },
};

/**
 * Strict-mode madd lazim lengths while the SDK keeps that class unvalidated.
 * Ratio cuts do not separate 4 from 6 counts (the short-vowel baseline varies
 * between 4 and 8 frames), so absolute hold time is used. Fitted on one
 * reciter's labelled takes of Al-Haqqah: 2 counts 0.6-0.96 s, 4 counts
 * 1.64-1.88 s, 6 counts 2.8-3.0 s. Al-Minshawi's murattal Al-Haqqah, run live, measured 6 counts at 2.16-2.56 s, so the 4|6 cut sits between the labelled 4-count maximum (1.88 s) and his shortest 6-count. Pace dependent, hence experimental.
 */
export const EXPERIMENTAL_LAZIM_FOUR_COUNT_MS = 1300;
export const EXPERIMENTAL_LAZIM_SIX_COUNT_MS = 2000;

/** Classifies a madd length ratio into 2, 4 or 6 counts from cut pairs. */
export function classifyMaddCount(
  ratio: number,
  cls: "fixed2" | "free" | "muttasil" | "lazim" = "free",
  cuts: MaddCountCuts = DEFAULT_MADD_CUTS,
): 2 | 4 | 6 {
  const chosen = cuts[cls] ?? cuts.free ?? DEFAULT_MADD_CUTS.free;
  let first = chosen.first;
  const second = chosen.second;
  if (!(second > first)) first = second;
  if (ratio < first) return 2;
  if (ratio < second) return 4;
  return 6;
}

export function isLongVowelMaddRatioValid(
  ratio: number,
  allowed: readonly number[],
  cls: "fixed2" | "free" | "muttasil" | "lazim" = "free",
  cuts: MaddCountCuts = DEFAULT_MADD_CUTS,
): boolean {
  return allowed.includes(classifyMaddCount(ratio, cls, cuts));
}

export type ParsedCalibration = {
  fusionAlpha: Record<string, number>;
  fusionDefaultAlpha: number;
  siteThresholds: Record<string, number>;
  siteStatuses: Record<string, string>;
  maddMinShortVowels: number;
  maddCuts: Required<MaddCountCuts>;
  maddStatus: string;
  lazimStatus: string;
  qalqalahTau: number;
  qalqalahStatus: string;
  geminationTau: number;
  geminationStatus: string;
  /** True when signed calibration was absent, invalid, or mismatched the requested context. */
  isFallback?: boolean;
};

const DEFAULT_PARSED_CALIBRATION: ParsedCalibration = {
  fusionAlpha: { cons_sub: 0.5, cons_del: 0.5 },
  fusionDefaultAlpha: 0.8,
  siteThresholds: {
    vowel_sub: -1.6298,
    vowel_del: 0.9344,
    vowel_ins: 2.5767,
    short_to_long: -0.6095,
    long_to_short: 0.4316,
    cons_sub: 0.4277,
    cons_del: 1.1738,
    insertion: 20,
  },
  siteStatuses: {
    vowel_sub: "validated",
    vowel_del: "validated",
    vowel_ins: "validated",
    short_to_long: "validated",
    long_to_short: "validated",
    cons_sub: "validated",
    cons_del: "validated",
    insertion: "off",
  },
  maddMinShortVowels: 3,
  maddCuts: DEFAULT_MADD_CUTS,
  maddStatus: "off",
  lazimStatus: "off",
  qalqalahTau: 0.5525,
  qalqalahStatus: "off",
  geminationTau: 0.6682,
  geminationStatus: "off",
  isFallback: true,
};

function parseCutPair(raw: unknown, fallback: MaddCutPair): MaddCutPair {
  if (!raw || typeof raw !== "object") return fallback;
  const rec = raw as Record<string, unknown>;
  const first = typeof rec["2|4"] === "number" ? rec["2|4"] : fallback.first;
  const second = typeof rec["4|6"] === "number" ? rec["4|6"] : fallback.second;
  return { first, second };
}

/**
 * Extracts Quran Lab's signed calibration thresholds and madd cuts for the
 * active context using the `"strict"` preset (0.5% target false-flag rate on
 * fluent reciters, per https://sdk.quranlab.ai/docs/engine).
 */
export function parseCalibrationConfig(
  rawCalibration: unknown,
  contextName?: string | null,
  preset = "strict",
): ParsedCalibration {
  const calObj =
    rawCalibration && typeof rawCalibration === "object"
      ? ((rawCalibration as { json?: unknown }).json ?? rawCalibration)
      : null;
  if (!calObj || typeof calObj !== "object") {
    return DEFAULT_PARSED_CALIBRATION;
  }
  const root = calObj as Record<string, unknown>;
  const contexts = root.contexts as
    Record<string, Record<string, unknown>> | undefined;
  if (!contexts || typeof contexts !== "object") {
    return DEFAULT_PARSED_CALIBRATION;
  }
  const defaultCtx =
    typeof root.default_context === "string" ? root.default_context : undefined;
  const ctx = contextName
    ? contexts[contextName]
    : (defaultCtx && contexts[defaultCtx]) ||
      contexts[Object.keys(contexts)[0]];
  if (!ctx || typeof ctx !== "object") {
    return DEFAULT_PARSED_CALIBRATION;
  }

  const fusionAlpha: Record<string, number> = {
    ...DEFAULT_PARSED_CALIBRATION.fusionAlpha,
  };
  let fusionDefaultAlpha = DEFAULT_PARSED_CALIBRATION.fusionDefaultAlpha;
  const fusion = ctx.fusion as Record<string, unknown> | undefined;
  if (fusion && typeof fusion.a === "object" && fusion.a) {
    for (const [k, v] of Object.entries(fusion.a as Record<string, unknown>)) {
      if (typeof v === "number") {
        if (k === "default") fusionDefaultAlpha = v;
        else fusionAlpha[k] = v;
      }
    }
  }

  const siteThresholds: Record<string, number> = {
    ...DEFAULT_PARSED_CALIBRATION.siteThresholds,
  };
  const siteStatuses: Record<string, string> = {
    ...DEFAULT_PARSED_CALIBRATION.siteStatuses,
  };
  const sites = ctx.sites as
    Record<string, Record<string, unknown>> | undefined;
  if (sites && typeof sites === "object") {
    for (const [cls, cfg] of Object.entries(sites)) {
      if (!cfg || typeof cfg !== "object") continue;
      if (typeof cfg.status === "string") siteStatuses[cls] = cfg.status;
      const ths = cfg.thresholds as Record<string, unknown> | undefined;
      const v = ths?.[preset] ?? ths?.strict;
      if (typeof v === "number") siteThresholds[cls] = v;
    }
  }

  const madd = ctx.madd as Record<string, unknown> | undefined;
  const maddMinShortVowels =
    typeof madd?.min_short_vowels === "number"
      ? madd.min_short_vowels
      : DEFAULT_PARSED_CALIBRATION.maddMinShortVowels;
  const hasMaddCuts =
    (madd?.cuts !== undefined &&
      madd.cuts !== null &&
      typeof madd.cuts === "object") ||
    (madd?.preset_cuts !== undefined &&
      madd.preset_cuts !== null &&
      typeof madd.preset_cuts === "object");
  const maddStatus =
    typeof madd?.status === "string"
      ? madd.status
      : hasMaddCuts
        ? "validated"
        : "off";
  const rawCuts =
    (madd?.cuts as Record<string, Record<string, unknown>> | undefined) ?? {};
  const presetCutsRoot =
    (
      madd?.preset_cuts as Record<string, Record<string, unknown>> | undefined
    )?.[preset] ??
    (madd?.preset_cuts as Record<string, Record<string, unknown>> | undefined)
      ?.strict ??
    {};
  const lazimStatus =
    typeof rawCuts.lazim?.status === "string"
      ? rawCuts.lazim.status
      : DEFAULT_PARSED_CALIBRATION.lazimStatus;
  const maddCuts: Required<MaddCountCuts> = {
    fixed2: parseCutPair(
      presetCutsRoot.fixed2 ?? rawCuts.fixed2,
      DEFAULT_MADD_CUTS.fixed2,
    ),
    free: parseCutPair(
      presetCutsRoot.free ?? rawCuts.free,
      DEFAULT_MADD_CUTS.free,
    ),
    muttasil: parseCutPair(
      presetCutsRoot.muttasil ?? rawCuts.muttasil,
      DEFAULT_MADD_CUTS.muttasil,
    ),
    lazim: parseCutPair(
      presetCutsRoot.lazim ?? rawCuts.lazim,
      DEFAULT_MADD_CUTS.lazim,
    ),
  };

  const qal = ctx.qalqalah as Record<string, unknown> | undefined;
  const qalPreset = (qal?.preset_tau as Record<string, unknown> | undefined)?.[
    preset
  ];
  const qalqalahTau =
    typeof qalPreset === "number"
      ? qalPreset
      : typeof qal?.tau === "number"
        ? qal.tau
        : DEFAULT_PARSED_CALIBRATION.qalqalahTau;
  const qalqalahStatus =
    typeof qal?.status === "string"
      ? qal.status
      : DEFAULT_PARSED_CALIBRATION.qalqalahStatus;

  const gem = ctx.gemination as Record<string, unknown> | undefined;
  const gemPreset = (gem?.preset_tau as Record<string, unknown> | undefined)?.[
    preset
  ];
  const geminationTau =
    typeof gemPreset === "number"
      ? gemPreset
      : typeof gem?.tau === "number"
        ? gem.tau
        : DEFAULT_PARSED_CALIBRATION.geminationTau;
  const geminationStatus =
    typeof gem?.status === "string"
      ? gem.status
      : DEFAULT_PARSED_CALIBRATION.geminationStatus;

  return {
    fusionAlpha,
    fusionDefaultAlpha,
    siteThresholds,
    siteStatuses,
    maddMinShortVowels,
    maddCuts,
    maddStatus,
    lazimStatus,
    qalqalahTau,
    qalqalahStatus,
    geminationTau,
    geminationStatus,
    isFallback: false,
  };
}

// ---------------------------------------------------------------------------
// Double-precision CTC forward & 20ms H-time Viterbi (Quran Lab engine spec)
// ---------------------------------------------------------------------------

/**
 * Folds `wordBar` (id 1) into `blank` (id 0) via `logaddexp`, then sets
 * `wordBar = -Infinity` (Quran Lab `fusion.inter1_prep`).
 */
export function foldWordBarIntoBlank(
  values: Float32Array | readonly number[],
  frames: number,
  classes: number,
  blankId = BLANK_TOKEN_ID,
  wordBarId = WORD_BAR_TOKEN_ID,
): Float64Array {
  const out = new Float64Array(frames * classes);
  for (let f = 0; f < frames; f++) {
    const off = f * classes;
    for (let c = 0; c < classes; c++) {
      out[off + c] = values[off + c];
    }
    if (
      wordBarId >= 0 &&
      wordBarId < classes &&
      blankId >= 0 &&
      blankId < classes
    ) {
      out[off + blankId] = logAddExp(out[off + blankId], out[off + wordBarId]);
      out[off + wordBarId] = NEG_INF;
    }
  }
  return out;
}

/**
 * Exact double-precision CTC forward log-likelihood `LL(H, units)` over
 * extended states `[blank, u0, blank, u1, ..., blank]`.
 */
export function ctcLogLikelihood(
  values: Float32Array | Float64Array | readonly number[],
  frames: number,
  classes: number,
  units: readonly number[],
  blankId = BLANK_TOKEN_ID,
): number {
  const L = units.length;
  if (frames <= 0 || L === 0) return NEG_INF;
  const S = 2 * L + 1;
  const stateToken = new Int32Array(S);
  for (let i = 0; i < L; i++) {
    stateToken[2 * i] = blankId;
    stateToken[2 * i + 1] = units[i];
  }
  stateToken[S - 1] = blankId;

  let prev = new Float64Array(S);
  let curr = new Float64Array(S);
  prev.fill(NEG_INF);
  prev[0] = values[blankId];
  prev[1] = values[units[0]];

  for (let t = 1; t < frames; t++) {
    const off = t * classes;
    curr.fill(NEG_INF);
    for (let s = 0; s < S; s++) {
      let acc = prev[s];
      if (s > 0) acc = logAddExp(acc, prev[s - 1]);
      if (
        s >= 2 &&
        stateToken[s] !== blankId &&
        stateToken[s] !== stateToken[s - 2]
      ) {
        acc = logAddExp(acc, prev[s - 2]);
      }
      curr[s] = acc + values[off + stateToken[s]];
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return logAddExp(prev[S - 1], prev[S - 2]);
}

export type TimingUnitSpan = {
  startFrame: number;
  endFrame: number;
};

/**
 * Exact Quran Lab Step 10 Viterbi alignment on `timing_log_probs` (20ms frames)
 * over multi-word chain states `[blank, w0_units..., blank, w1_units..., blank]`
 * (one blank between words and at both ends, none inside a word).
 * Accepts either a single flat `number[]` word or `number[][]` word list.
 * Returns `[startFrame, endFrame)` (`endFrame` exclusive) for each flat unit.
 */
export function viterbiTimingSpans(
  values: Float32Array | Float64Array | readonly number[],
  frames: number,
  classes: number,
  unitsOrWords: readonly number[] | readonly (readonly number[])[],
  blankId = BLANK_TOKEN_ID,
): TimingUnitSpan[] | null {
  const words: readonly (readonly number[])[] =
    unitsOrWords.length > 0 && Array.isArray(unitsOrWords[0])
      ? (unitsOrWords as readonly (readonly number[])[]).filter(
          (w) => w.length > 0,
        )
      : [unitsOrWords as readonly number[]];
  const totalUnits = words.reduce((acc, w) => acc + w.length, 0);
  if (frames <= 0 || totalUnits === 0) return null;

  // Build chain states: [blank, ...w0, blank, ...w1, blank, ...]
  const stateTokensList: number[] = [blankId];
  const stateToUnitIdx: number[] = [-1];
  let unitCursor = 0;
  for (const w of words) {
    for (const u of w) {
      stateTokensList.push(u);
      stateToUnitIdx.push(unitCursor++);
    }
    stateTokensList.push(blankId);
    stateToUnitIdx.push(-1);
  }

  const S = stateTokensList.length;
  const stateToken = Int32Array.from(stateTokensList);

  const dp = new Float64Array(S);
  const next = new Float64Array(S);
  const bp = new Int32Array(frames * S);
  dp.fill(NEG_INF);
  dp[0] = values[blankId];
  dp[1] = values[stateToken[1]];
  bp.fill(-1);

  for (let t = 1; t < frames; t++) {
    const off = t * classes;
    next.fill(NEG_INF);
    for (let s = 0; s < S; s++) {
      // Tie-break per spec: stay > move > jump over blank
      let bestScore = dp[s];
      let bestPrev = s;
      if (s > 0 && dp[s - 1] > bestScore) {
        bestScore = dp[s - 1];
        bestPrev = s - 1;
      }
      if (s >= 2 && stateToken[s - 1] === blankId && dp[s - 2] > bestScore) {
        bestScore = dp[s - 2];
        bestPrev = s - 2;
      }
      if (bestScore > NEG_INF / 2) {
        next[s] = bestScore + values[off + stateToken[s]];
        bp[t * S + s] = bestPrev;
      }
    }
    dp.set(next);
  }

  // Last blank wins ties at the end
  let endState = S - 1;
  if (dp[S - 2] > dp[S - 1]) endState = S - 2;
  if (dp[endState] <= NEG_INF / 2) return null;

  const path = new Int32Array(frames);
  let cur = endState;
  for (let t = frames - 1; t >= 0; t--) {
    path[t] = cur;
    cur = bp[t * S + cur];
    if (cur < 0) cur = 0;
  }

  const spans: TimingUnitSpan[] = Array.from({ length: totalUnits }, () => ({
    startFrame: -1,
    endFrame: -1,
  }));
  for (let t = 0; t < frames; t++) {
    const uIdx = stateToUnitIdx[path[t]];
    if (uIdx >= 0) {
      if (spans[uIdx].startFrame === -1) spans[uIdx].startFrame = t;
      spans[uIdx].endFrame = t + 1;
    }
  }
  return spans;
}

export type HeadTensorSlice = {
  startMs: number;
  frameMs: number;
  frames: number;
  classes: number;
  values: Float32Array;
};

export type CalibratedWordDiagnostic = {
  location: string;
  word?: string;
  strictness: MemorizationStrictness;
  usedAltForm: boolean;
  frames40ms: number;
  frames20ms: number;
  medianShortFrames: number | null;
  forms?: Array<{
    start: "ibtida" | "wasl";
    end: "waqf" | "wasl";
    units: readonly number[];
    eligible: boolean;
    selected: boolean;
    logLikelihood: number | null;
  }>;
  finalLongVowel?: {
    unit: string | number;
    startFrame: number;
    endFrame: number;
    startMs: number;
    endMs: number;
    spanFrames: number;
    ratioToMedianShort: number | null;
  };
  ctcTop?: {
    cls: string;
    fused: number;
    threshold: number;
    expected: string | number;
    heard: string | number | null;
    flagged: boolean;
  };
  madd?: Array<{
    cls: string;
    spanFrames: number;
    startMs: number;
    endMs: number;
    ratio: number;
    observedCount: number;
    accepted: readonly number[];
    flagged: boolean;
    uncertainWaqf?: boolean;
  }>;
  ghunna?: Array<{
    kind: number;
    meanProb: number;
    maxProb: number;
    heldFrames: number;
    longestRun: number;
    pObligRun?: number;
    pObligMean?: number;
    pPlainMean?: number;
    pExpectedMean?: number;
    abstained?: boolean;
    flagged: boolean;
  }>;
  qalqalah?: Array<{
    pBurst: number | null;
    tau: number;
    abstained?: boolean;
    suppressedByVowelIns?: boolean;
    flagged: boolean;
  }>;
  gem?: Array<{
    pHeld: number;
    tau: number;
    flagged: boolean;
  }>;
  flaggedRules: string[];
  /** True when final `log_probs` suffered a streaming blank-dropout and CTC site scoring was skipped. */
  logProbsDropout?: boolean;
  /** Reason CTC site scoring did not run (e.g. deferred `fullPath > 52` unverified window). */
  ctcSkippedReason?: "log_probs_dropout" | "path_too_long" | "missing_heads";
};

export type CalibratedWordEvaluationInput = {
  surah: number;
  ayah: number;
  index: number;
  /** Resolved 1-based Furqan/QDC mushaf ref (overrides `index + 1` on muqatta'ah ayahs). */
  furqanRef?: WordRef;
  /** Optional sub-word tag (e.g. `p1`) disambiguating grouped phonetic letters sharing one mushaf word. */
  mistakeIdSubTag?: string;
  refUnits: number[];
  /** Neighboring word units to absorb edge frames cleanly in CTC & Viterbi. */
  prevUnits?: readonly number[];
  nextUnits?: readonly number[];
  uthmaniText?: string;
  flags?: readonly (TajweedFormerReferenceFlags | undefined)[];
  madd?: readonly TajweedFormerJudgeMadd[];
  forms?: readonly TajweedFormerJudgeForm[];
  pausedAfter?: boolean;
  matchedWaqfForm?: boolean;
  /** A gap too short to be a sure stop but long enough that the reciter may have stopped. */
  maybePausedAfter?: boolean;
  /** Extra CTC log-likelihood margin required for a competing waqf form on brief mid-ayah gaps. */
  waqfAcousticMargin?: number;
  /** True on confirmed end-of-take flush so truncated final-word Qalqalah windows with >= 4 frames still score. */
  isEndOfTake?: boolean;
  /** False when the word is non-stoppable in Uthmani/QDC rules (prevents mid-word waqf competition). */
  stoppableAfter?: boolean;
  /** Earliest trusted acoustic onset (ms) of the following word, even when `nextUnits` is omitted from CTC. */
  nextWordOnsetMs?: number;
  /**
   * True when the aligned word relied on `inter1_log_probs` backfill during a
   * confirmed streaming `log_probs` blank-dropout. Skips the corrupted
   * `log_probs`-fused CTC site check while preserving timing/madd/ghunna/qalqalah/gem.
   */
  logProbsDropout?: boolean;
  strictness: MemorizationStrictness;
  calibration: ParsedCalibration;
  logProbs: HeadTensorSlice | null;
  inter1LogProbs: HeadTensorSlice | null;
  timingLogProbs: HeadTensorSlice | null;
  gemHead: HeadTensorSlice | null;
  qalqalahHead: HeadTensorSlice | null;
  ghunnaHead?: HeadTensorSlice | null;
  runningShortVowelSpans: number[];
  tokenName?: (id: number) => string | null;
  sessionTag: string;
  onDiagnostic?: (diag: CalibratedWordDiagnostic) => void;
  onEvaluatedSite?: (suffix: string) => void;
};

function consonantClassFromTokenName(
  name: string | null | undefined,
): MistakeClass {
  if (!name) return "wrong_word";
  if (name === "ه" || name === "ح") return "consonant_h_ha";
  if (name === "ع" || name === "ء") return "consonant_ain_hamza";
  if (name === "ص" || name === "س") return "consonant_sad_sin";
  if (name === "ض" || name === "د") return "consonant_dad_dal";
  if (name === "ط" || name === "ت") return "consonant_ta_ta";
  if (name === "ق" || name === "ك") return "consonant_qaf_kaf";
  if (name === "ذ" || name === "ز") return "consonant_dhal_zay";
  if (name === "ث") return "consonant_tha_sin";
  return "wrong_word";
}

function makeCalibratedMistake(
  surah: number,
  ayah: number,
  index: number,
  uthmaniText: string | undefined,
  errorClass: MistakeClass,
  severity: MistakeSeverity,
  confidence: number,
  sessionTag: string,
  suffix: string,
  detail?: ActiveMistake["detail"],
  furqanRef?: WordRef,
): ActiveMistake {
  const ref = furqanRef ?? mapTajweedFormerWordToFurqanRef({ surah, ayah, index });
  const location = formatWordLocation(ref);
  return {
    id: `tajweed:${sessionTag}:${location}:${suffix}`,
    errorClass,
    location,
    ref,
    expected: uthmaniText,
    confidence: Math.max(0.5, Math.min(0.99, confidence)),
    severity,
    detail,
  };
}

function classifySiteAlt(
  original: number,
  replacement: number | null,
  isInsertion: boolean,
): string {
  if (isInsertion) return "vowel_ins";
  if (replacement === null) {
    return VOWEL_CLASS_IDS.has(original) ? "vowel_del" : "cons_del";
  }
  if (VOWEL_CLASS_IDS.has(original) && VOWEL_CLASS_IDS.has(replacement)) {
    if (
      (original === 31 && replacement === 34) ||
      (original === 32 && replacement === 35) ||
      (original === 33 && replacement === 36)
    ) {
      return "short_to_long";
    }
    if (
      (original === 34 && replacement === 31) ||
      (original === 35 && replacement === 32) ||
      (original === 36 && replacement === 33)
    ) {
      return "long_to_short";
    }
    return "vowel_sub";
  }
  return "cons_sub";
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function normalizeMaddClass(
  raw: string,
): "fixed2" | "free" | "muttasil" | "lazim" {
  if (raw === "lazim") return "lazim";
  if (raw === "muttasil") return "muttasil";
  if (raw === "free") return "free";
  return "fixed2";
}

function resolveUnitIndexInActivePath(
  refUnits: readonly number[],
  activePath: readonly number[],
  refIdx: number,
  matcher: (id: number) => boolean,
): number {
  if (refIdx < activePath.length && activePath[refIdx] === refUnits[refIdx]) {
    return refIdx;
  }
  // Fall back to N-th matching unit (e.g. N-th long vowel) when a legal wasl/waqf form shifted indices
  let ordinal = 0;
  for (let i = 0; i < refIdx && i < refUnits.length; i++) {
    if (matcher(refUnits[i])) ordinal += 1;
  }
  let seen = 0;
  for (let i = 0; i < activePath.length; i++) {
    if (matcher(activePath[i])) {
      if (seen === ordinal) return i;
      seen += 1;
    }
  }
  return -1;
}

/**
 * Evaluates one settled, matched word inside its surrounding 3-word context
 * `[prevUnits, targetWord, nextUnits]` using Quran Lab's calibrated dual-head
 * CTC LLR + 20ms `timing_log_probs` multi-word Viterbi + `gem` + `attr_qalqalah`
 * + `attr_ghunna` (for obligatory 2-count ghunna/ikhfa/idgham in `strict`).
 */
export function evaluateCalibratedWord(
  input: CalibratedWordEvaluationInput,
): ActiveMistake[] {
  const {
    surah,
    ayah,
    index,
    furqanRef,
    mistakeIdSubTag,
    refUnits,
    prevUnits,
    nextUnits,
    uthmaniText,
    flags,
    madd,
    forms,
    pausedAfter,
    matchedWaqfForm,
    maybePausedAfter,
    waqfAcousticMargin,
    isEndOfTake,
    stoppableAfter,
    nextWordOnsetMs,
    logProbsDropout,
    strictness,
    calibration,
    logProbs,
    inter1LogProbs,
    timingLogProbs,
    gemHead,
    qalqalahHead,
    ghunnaHead,
    runningShortVowelSpans,
    tokenName,
    sessionTag,
    onDiagnostic,
    onEvaluatedSite,
  } = input;

  if (strictness === "easy" || refUnits.length === 0) return [];

  const mistakes: ActiveMistake[] = [];
  const resolvedRef =
    furqanRef ?? mapTajweedFormerWordToFurqanRef({ surah, ayah, index });
  const location = formatWordLocation(resolvedRef);
  const tagSuffix = (suffix: string) =>
    mistakeIdSubTag ? `${mistakeIdSubTag}:${suffix}` : suffix;
  const reportEvaluatedSite = (suffix: string) => {
    onEvaluatedSite?.(tagSuffix(suffix));
  };
  const pushCalibratedMistake = (
    errorClass: MistakeClass,
    severity: MistakeSeverity,
    confidence: number,
    suffix: string,
    detail?: ActiveMistake["detail"],
  ) => {
    mistakes.push(
      makeCalibratedMistake(
        surah,
        ayah,
        index,
        uthmaniText,
        errorClass,
        severity,
        confidence,
        sessionTag,
        tagSuffix(suffix),
        detail,
        resolvedRef,
      ),
    );
  };
  // Preserve full adjacent words (never slice mid-word) so the CTC & Viterbi
  // label sequence matches 100% of the sliced audio window `[ctxStartMs, ctxEndMs]`.
  const prevU = prevUnits && prevUnits.length > 0 ? prevUnits : [];
  const nextU = nextUnits && nextUnits.length > 0 ? nextUnits : [];
  const targetOffset = prevU.length;

  // 1. Choose the highest-likelihood legal form (canonical or any legal wasl/waqf form).
  // Never select a `waqf`-only form when the reciter did not pause after the word,
  // otherwise connected words like `ٱلْمَشْرِقُ وَٱلْمَغْرِبُ` could pick a sakin waqf
  // form and falsely trigger word-final qalqalah.
  const expectedEnd = pausedAfter ? "waqf" : "wasl";
  const matchesUnits = (left: readonly number[], right: readonly number[]) =>
    left.length === right.length && left.every((unit, i) => unit === right[i]);
  const crossAyahWasl =
    !pausedAfter &&
    (forms ?? []).some((form) => form.crossAyah && form.end === "wasl");
  // At any stoppable boundary (ayah end or mid-ayah), a gap that is not clearly
  // a hard stop may still be a pause, so a legal waqf form competes with the
  // connected form on acoustic log-likelihood.
  const waqfPossible = maybePausedAfter === true && stoppableAfter !== false;
  const isAllowedForm = (form: TajweedFormerJudgeForm) =>
    (form.end === expectedEnd && (!crossAyahWasl || form.crossAyah === true)) ||
    (waqfPossible && form.end === "waqf");
  const canonicalForms = (forms ?? []).filter((form) =>
    matchesUnits(form.units, refUnits),
  );
  const canonicalAllowed =
    (canonicalForms.length === 0 && !crossAyahWasl) ||
    canonicalForms.some(isAllowedForm);
  const candidateForms: {
    units: number[];
    end?: TajweedFormerJudgeForm["end"];
    isCanonical: boolean;
  }[] = [];
  if (canonicalAllowed) {
    candidateForms.push({
      units: refUnits,
      end: canonicalForms.find(isAllowedForm)?.end,
      isCanonical: true,
    });
  }
  for (const form of forms ?? []) {
    if (form.units.length === 0 || !isAllowedForm(form)) continue;
    if (candidateForms.some(({ units }) => matchesUnits(units, form.units)))
      continue;
    candidateForms.push({
      ...form,
      isCanonical: matchesUnits(form.units, refUnits),
    });
  }
  if (candidateForms.length === 0) {
    candidateForms.push({ units: refUnits, isCanonical: true });
  }
  // Keep `expectedEnd` forms ahead of competing forms so ties preserve the expected boundary.
  candidateForms.sort((a, b) => {
    const aExpected =
      a.end === expectedEnd || (a.end === undefined && a.isCanonical) ? 0 : 1;
    const bExpected =
      b.end === expectedEnd || (b.end === undefined && b.isCanonical) ? 0 : 1;
    return aExpected - bExpected;
  });

  // Fold `wordBar` (ID 1) into `blank` (ID 0) on `logProbs`, `inter1LogProbs`,
  // and `timingLogProbs` so word-boundary spikes (`|`) between and around the
  // 3-word context never penalize unit 0 with false `cons_del` / `cons_sub` LLRs.
  const foldedLogProbs =
    logProbs && logProbs.frames > 0
      ? foldWordBarIntoBlank(logProbs.values, logProbs.frames, logProbs.classes)
      : null;
  const foldedInter1 =
    inter1LogProbs && inter1LogProbs.frames > 0
      ? foldWordBarIntoBlank(
          inter1LogProbs.values,
          inter1LogProbs.frames,
          inter1LogProbs.classes,
        )
      : null;

  // During a confirmed streaming `log_probs` blank-dropout, select `activeForm`
  // from healthy `inter1_log_probs` rather than all-blank `log_probs`.
  const formSelectionHead = logProbsDropout
    ? inter1LogProbs && foldedInter1
      ? {
          values: foldedInter1,
          frames: inter1LogProbs.frames,
          classes: inter1LogProbs.classes,
        }
      : null
    : logProbs && foldedLogProbs
      ? {
          values: foldedLogProbs,
          frames: logProbs.frames,
          classes: logProbs.classes,
        }
      : null;

  let activeForm = candidateForms[0];
  if (formSelectionHead) {
    let bestLl = ctcLogLikelihood(
      formSelectionHead.values,
      formSelectionHead.frames,
      formSelectionHead.classes,
      [...prevU, ...activeForm.units, ...nextU],
    );
    for (let i = 1; i < candidateForms.length; i++) {
      const candidate = candidateForms[i];
      const ll = ctcLogLikelihood(
        formSelectionHead.values,
        formSelectionHead.frames,
        formSelectionHead.classes,
        [...prevU, ...candidate.units, ...nextU],
      );
      const requiredMargin =
        !pausedAfter &&
        candidate.end === "waqf" &&
        activeForm.end !== "waqf" &&
        waqfAcousticMargin !== undefined
          ? Math.max(0.05, waqfAcousticMargin)
          : 0.05;
      if (ll > bestLl + requiredMargin) {
        bestLl = ll;
        activeForm = candidate;
      }
    }
  }

  const activePath = activeForm.units;
  const finalSite = activePath.length - 1;
  const isTanwinWaslPair = (candidateUnits: readonly number[]): boolean =>
    (candidateUnits.length === activePath.length &&
      candidateUnits[finalSite] === FATHA_TOKEN_ID &&
      activePath
        .slice(0, finalSite)
        .every((unit, i) => unit === candidateUnits[i]) &&
      /[\u064B\u0657\u08F0]/.test(uthmaniText ?? "")) ||
    (candidateUnits.length === activePath.length + 1 &&
      candidateUnits[finalSite] === FATHA_TOKEN_ID &&
      (candidateUnits[finalSite + 1] === NOON_TOKEN_ID ||
        candidateUnits[finalSite + 1] === IKHFA_NASAL_TOKEN_ID) &&
      activePath
        .slice(0, finalSite)
        .every((unit, i) => unit === candidateUnits[i]));
  // Check both `refUnits` (mid-ayah canonical wasl) and `forms` (ayah-end words
  // whose canonical `refUnits` is already the waqf form while cross-ayah wasl
  // lives in `forms`).
  const hasWaqfMaddIwad =
    activeForm.end === "waqf" &&
    activePath[finalSite] === ALIF_MADD_TOKEN_ID &&
    (isTanwinWaslPair(refUnits) ||
      (forms ?? []).some(
        (form) => form.end === "wasl" && isTanwinWaslPair(form.units),
      ));
  const hasIdghamTanwinWasl =
    activeForm.end !== "waqf" &&
    activePath[finalSite] === FATHA_TOKEN_ID &&
    /[\u064B\u0657\u08F0]/.test(uthmaniText ?? "") &&
    (forms ?? []).some(
      (form) =>
        form.end === "waqf" &&
        form.units.length === activePath.length &&
        form.units[finalSite] === ALIF_MADD_TOKEN_ID &&
        form.units
          .slice(0, finalSite)
          .every((unit, i) => unit === activePath[i]),
    );

  const fullPath = [...prevU, ...activePath, ...nextU];
  const diag: CalibratedWordDiagnostic = {
    location,
    word: uthmaniText,
    strictness,
    usedAltForm: !activeForm.isCanonical,
    frames40ms: logProbs?.frames ?? 0,
    frames20ms: timingLogProbs?.frames ?? 0,
    medianShortFrames: null,
    flaggedRules: [],
    ...(logProbsDropout ? { logProbsDropout: true } : {}),
  };

  if (onDiagnostic && forms && forms.length > 0) {
    diag.forms = forms.map((form) => {
      const ll =
        formSelectionHead && form.units.length > 0
          ? ctcLogLikelihood(
              formSelectionHead.values,
              formSelectionHead.frames,
              formSelectionHead.classes,
              [...prevU, ...form.units, ...nextU],
            )
          : null;
      return {
        start: form.start,
        end: form.end,
        units: form.units,
        eligible: isAllowedForm(form),
        selected:
          matchesUnits(form.units, activeForm.units) &&
          (activeForm.end === undefined || activeForm.end === form.end),
        logLikelihood:
          ll !== null && Number.isFinite(ll)
            ? Math.round(ll * 100) / 100
            : null,
      };
    });
  }

  // 2. Dual-head CTC LLR site check inside 3-word context (log_probs + inter1_log_probs).
  // Skip when `log_probs` suffered a streaming blank-dropout because all-blank
  // `log_probs` frames produce huge false `cons_del` / `vowel_del` LLR spikes.
  let ctcVowelInsSiteIndex: number | null = null;
  if (logProbsDropout) {
    diag.ctcSkippedReason = "log_probs_dropout";
  } else if (fullPath.length > 52) {
    diag.ctcSkippedReason = "path_too_long";
  } else if (
    !logProbs ||
    !foldedLogProbs ||
    !inter1LogProbs ||
    !foldedInter1 ||
    logProbs.frames <= 0 ||
    inter1LogProbs.frames <= 0
  ) {
    diag.ctcSkippedReason = "missing_heads";
  }
  if (
    !logProbsDropout &&
    logProbs &&
    foldedLogProbs &&
    inter1LogProbs &&
    foldedInter1 &&
    logProbs.frames > 0 &&
    inter1LogProbs.frames > 0 &&
    activePath.length > 0 &&
    fullPath.length <= 52
  ) {
    const llA0 = ctcLogLikelihood(
      foldedLogProbs,
      logProbs.frames,
      logProbs.classes,
      fullPath,
    );
    const llB0 = ctcLogLikelihood(
      foldedInter1,
      inter1LogProbs.frames,
      inter1LogProbs.classes,
      fullPath,
    );

    const allowedClasses =
      strictness === "strict"
        ? new Set([
            "cons_sub",
            "cons_del",
            "vowel_sub",
            "vowel_del",
            "short_to_long",
            "long_to_short",
            "vowel_ins",
          ])
        : new Set([
            "cons_sub",
            "cons_del",
            "vowel_sub",
            "vowel_del",
            "short_to_long",
            "long_to_short",
          ]);

    let topCandidate: {
      cls: string;
      fused: number;
      threshold: number;
      expectedUnit: number;
      heardUnit: number | null;
      flagged: boolean;
    } | null = null;
    let bestFlag: {
      cls: string;
      fused: number;
      expectedUnit: number;
      heardUnit: number | null;
      anchorConsonant: number | null;
      siteIndex: number;
    } | null = null;
    const evaluatedClasses = new Set<string>();
    const flaggedClasses = new Set<string>();

    const considerAlt = (
      cls: string,
      altFull: number[],
      expectedUnit: number,
      heardUnit: number | null,
      anchorConsonant: number | null,
      siteIndex: number,
      minFloorOverride?: number,
      alphaOverride?: number,
    ) => {
      if (!allowedClasses.has(cls) || calibration.siteStatuses[cls] === "off") {
        return;
      }
      const llrA =
        ctcLogLikelihood(
          foldedLogProbs,
          logProbs.frames,
          logProbs.classes,
          altFull,
        ) - llA0;
      const llrB =
        ctcLogLikelihood(
          foldedInter1,
          inter1LogProbs.frames,
          inter1LogProbs.classes,
          altFull,
        ) - llB0;
      const alpha =
        alphaOverride ??
        calibration.fusionAlpha[cls] ??
        calibration.fusionDefaultAlpha;
      const fused = fuseLlr(llrA, llrB, alpha);
      const rawThreshold = calibration.siteThresholds[cls];
      if (rawThreshold === undefined) return;
      if (Number.isFinite(fused)) evaluatedClasses.add(cls);
      // On streaming 3-word windows, require clear positive evidence above the
      // offline whole-ayah calibration thresholds so brisk fluent recitation
      // (حدر) never false-flags natural madds (`long_to_short` ~0.9–2.5) or
      // mild vowel coarticulation (`vowel_sub` ~0.6–1.7), while real mistakes
      // (e.g. `معدودة`→`معدودات` at +5.96 / +8.70) still flag decisively.
      const minFloor =
        cls === "long_to_short"
          ? 3.0
          : cls === "short_to_long"
            ? 2.5
            : cls === "cons_sub"
              ? 2.5
              : cls === "vowel_sub"
                ? 1.8
                : 0.5;
      const effectiveThreshold = Math.max(
        rawThreshold,
        minFloor,
        minFloorOverride ?? 0,
      );
      const flagged = fused > effectiveThreshold;

      if (!topCandidate || fused > topCandidate.fused) {
        topCandidate = {
          cls,
          fused: Math.round(fused * 100) / 100,
          threshold: Math.round(effectiveThreshold * 100) / 100,
          expectedUnit,
          heardUnit,
          flagged,
        };
      }
      if (flagged) {
        flaggedClasses.add(cls);
        if (!bestFlag || fused > bestFlag.fused) {
          bestFlag = {
            cls,
            fused,
            expectedUnit,
            heardUnit,
            anchorConsonant,
            siteIndex,
          };
        }
      }
    };

    for (let pos = 0; pos < activePath.length; pos++) {
      const unit = activePath[pos];
      if (!isConsonantId(unit)) continue;
      const hasFollowingVowel =
        pos + 1 < activePath.length && VOWEL_CLASS_IDS.has(activePath[pos + 1]);
      const windowPositions = hasFollowingVowel ? [pos, pos + 1] : [pos];

      for (const wp of windowPositions) {
        const orig = activePath[wp];
        const fullWp = targetOffset + wp;
        const isV = VOWEL_CLASS_IDS.has(orig);
        const anchor = isV ? unit : orig;
        const subRangeStart = isV ? 31 : 2;
        const subRangeEnd = isV ? 36 : 30;

        for (let rep = subRangeStart; rep <= subRangeEnd; rep++) {
          if (rep === orig) continue;
          const cls = classifySiteAlt(orig, rep, false);
          // Live evidence cannot reliably distinguish a valid madd iwad hold from shortening.
          if (hasWaqfMaddIwad && wp === finalSite && cls === "long_to_short")
            continue;
          const altFull = fullPath.slice();
          altFull[fullWp] = rep;
          considerAlt(cls, altFull, orig, rep, anchor, wp);
        }

        if (activePath.length > 1) {
          // In continuous wasl, a long homorganic vowel into its matching initial
          // glide (`uu` + `و` like `فَوَلُّواْ وُجُوهَكُمۡ`, or `ii` + `ي` like
          // `فِي يَوۡمِ`) has zero consonantal closure, so CTC naturally merges them.
          const prevLastUnit =
            prevU.length > 0 ? prevU[prevU.length - 1] : undefined;
          const prevLastName =
            prevLastUnit !== undefined ? tokenName?.(prevLastUnit) : null;
          const origName = tokenName?.(orig);
          const isHomorganicBoundaryGlide =
            wp === 0 &&
            prevU.length > 0 &&
            ((prevLastName === "uu" && origName === "و") ||
              (prevLastName === "ii" && origName === "ي"));
          // Reciters soften a word's closing short vowel, and the live model cannot
          // tell that from a dropped one, so it is never reported — except closing
          // long vowels (`aa`/`ii`/`uu`, including waqf Madd 'Iwad) and idgham-tanwin-
          // fathah words (`سَوَآءٗۗ` before `مِّنۡ`) where neither `wasl` (`a`) nor
          // `waqf` (`aa`) permits stopping with sukun.
          const isClosingShortVowel =
            SHORT_VOWEL_IDS.has(orig) &&
            wp === finalSite &&
            !hasIdghamTanwinWasl;
          if (!isHomorganicBoundaryGlide && !isClosingShortVowel) {
            const cls = classifySiteAlt(orig, null, false);
            const altFull = [
              ...fullPath.slice(0, fullWp),
              ...fullPath.slice(fullWp + 1),
            ];
            // Final `log_probs` hallucinates Madd 'Iwad `aa` during dead silence on
            // iconic rhyming endings (e.g. Surah An-Naba `أَفۡوَاجٗا`/`أَبۡوَٰبٗا`),
            // drowning out the acoustic `inter1_log_probs` deletion signal (`+4.1..+5.7`
            // vs `<= -0.8` on correct Madd 'Iwad). Score waqf Madd 'Iwad deletion purely
            // on `inter1_log_probs` (`alpha = 0`) with a conservative `3.0`-nat floor.
            const isWaqfMaddIwadDel =
              hasWaqfMaddIwad && wp === finalSite && cls === "vowel_del";
            const closingFloorOverride = isWaqfMaddIwadDel
              ? 3.0
              : hasIdghamTanwinWasl && wp === finalSite
                ? 1.8
                : undefined;
            const closingAlphaOverride = isWaqfMaddIwadDel ? 0 : undefined;
            considerAlt(
              cls,
              altFull,
              orig,
              null,
              anchor,
              wp,
              closingFloorOverride,
              closingAlphaOverride,
            );
          }
        }

        if (!isV && !hasFollowingVowel && allowedClasses.has("vowel_ins")) {
          for (let ins = 31; ins <= 36; ins++) {
            const altFull = [
              ...fullPath.slice(0, fullWp + 1),
              ins,
              ...fullPath.slice(fullWp + 1),
            ];
            considerAlt("vowel_ins", altFull, orig, ins, anchor, wp);
          }
        }
      }
    }

    const bestFlagObj = bestFlag as {
      cls: string;
      siteIndex: number;
    } | null;
    if (bestFlagObj?.cls === "vowel_ins") {
      ctcVowelInsSiteIndex = bestFlagObj.siteIndex;
    }
    evaluatedClasses.forEach((cls) => {
      if (!flaggedClasses.has(cls)) {
        reportEvaluatedSite(`site-${cls}`);
      }
    });

    if (topCandidate) {
      const tc = topCandidate as {
        cls: string;
        fused: number;
        threshold: number;
        expectedUnit: number;
        heardUnit: number | null;
        flagged: boolean;
      };
      diag.ctcTop = {
        cls: tc.cls,
        fused: tc.fused,
        threshold: tc.threshold,
        expected: tokenName?.(tc.expectedUnit) ?? tc.expectedUnit,
        heard:
          tc.heardUnit === null
            ? null
            : (tokenName?.(tc.heardUnit) ?? tc.heardUnit),
        flagged: tc.flagged,
      };
    }

    if (bestFlag) {
      const bf = bestFlag as {
        cls: string;
        fused: number;
        expectedUnit: number;
        heardUnit: number | null;
        anchorConsonant: number | null;
        siteIndex: number;
      };
      const expectedName = tokenName?.(bf.expectedUnit) ?? undefined;
      const heardName =
        bf.heardUnit !== null
          ? (tokenName?.(bf.heardUnit) ?? undefined)
          : undefined;
      const anchorName =
        bf.anchorConsonant !== null
          ? (tokenName?.(bf.anchorConsonant) ?? undefined)
          : undefined;
      let errorClass: MistakeClass = "short_vowel";
      let severity: MistakeSeverity = "major";
      if (bf.cls === "cons_sub" || bf.cls === "cons_del") {
        errorClass = consonantClassFromTokenName(expectedName);
        severity = "major";
      } else {
        // Turning a short vowel into a madd letter (`short_to_long`, e.g.
        // `مَعْدُودَةً` → `مَعْدُودَاتٍ`) or dropping a madd letter (`long_to_short`,
        // e.g. `قَالَ` → `قَلَ`) changes the Arabic word itself (lahn jali / major),
        // distinct from Tajweed madd-count timing (`madd_short`/`madd_long`).
        errorClass = "short_vowel";
        severity = "major";
      }
      pushCalibratedMistake(
        errorClass,
        severity,
        0.85,
        `site-${bf.cls}`,
        {
          ruleKey: bf.cls,
          severity,
          expectedUnit: expectedName,
          expectedUnitRole:
            bf.cls === "cons_del" &&
            expectedName === "ن" &&
            bf.siteIndex === finalSite &&
            activeForm.end === "wasl" &&
            /[\u064B-\u064D]/.test(uthmaniText ?? "")
              ? "tanwin"
              : undefined,
          heardUnit: heardName,
          anchorLetter: anchorName,
        },
      );
      diag.flaggedRules.push(errorClass);
    }
  }

  // 3. 20ms multi-word timing_log_probs Viterbi alignment for Madd, Ghunna, Qalqalah, Shadda
  const viterbiWords: number[][] = [];
  if (prevU.length > 0) viterbiWords.push([...prevU]);
  viterbiWords.push([...activePath]);
  if (nextU.length > 0) viterbiWords.push([...nextU]);

  const allSpans =
    timingLogProbs && timingLogProbs.frames > 0
      ? viterbiTimingSpans(
          foldWordBarIntoBlank(
            timingLogProbs.values,
            timingLogProbs.frames,
            timingLogProbs.classes,
          ),
          timingLogProbs.frames,
          timingLogProbs.classes,
          viterbiWords,
        )
      : null;

  const spans =
    allSpans && allSpans.length >= targetOffset + activePath.length
      ? allSpans.slice(targetOffset, targetOffset + activePath.length)
      : null;

  if (spans && timingLogProbs) {
    // Update running short-vowel H-time span buffer
    for (let u = 0; u < activePath.length; u++) {
      if (!SHORT_VOWEL_IDS.has(activePath[u])) continue;
      const sp = spans[u];
      if (sp.startFrame >= 0 && sp.endFrame > sp.startFrame) {
        runningShortVowelSpans.push(sp.endFrame - sp.startFrame);
        if (runningShortVowelSpans.length > 80) {
          runningShortVowelSpans.shift();
        }
      }
    }

    // Opening words have too few short vowels of their own, so borrow the ones
    // of the neighbouring words aligned in the same window for this reading only.
    let baselineSpans: readonly number[] = runningShortVowelSpans;
    if (
      allSpans &&
      baselineSpans.length < calibration.maddMinShortVowels &&
      allSpans.length === prevU.length + activePath.length + nextU.length
    ) {
      const neighbourUnits = [...prevU, ...activePath.map(() => -1), ...nextU];
      const borrowed: number[] = [];
      neighbourUnits.forEach((unit, i) => {
        const sp = allSpans[i];
        if (
          SHORT_VOWEL_IDS.has(unit) &&
          sp.startFrame >= 0 &&
          sp.endFrame > sp.startFrame
        ) {
          borrowed.push(sp.endFrame - sp.startFrame);
        }
      });
      baselineSpans = [...runningShortVowelSpans, ...borrowed];
    }

    const medianShort =
      baselineSpans.length >= calibration.maddMinShortVowels
        ? medianOf(baselineSpans)
        : null;
    diag.medianShortFrames =
      medianShort !== null ? Math.round(medianShort * 100) / 100 : null;

    const finalUnitIndex = activePath.length - 1;
    const finalUnit = activePath[finalUnitIndex];
    const finalSpan = spans[finalUnitIndex];
    if (
      finalUnit !== undefined &&
      LONG_VOWEL_IDS.has(finalUnit) &&
      finalSpan.startFrame >= 0 &&
      finalSpan.endFrame > finalSpan.startFrame
    ) {
      const spanFrames = finalSpan.endFrame - finalSpan.startFrame;
      diag.finalLongVowel = {
        unit: tokenName?.(finalUnit) ?? finalUnit,
        startFrame: finalSpan.startFrame,
        endFrame: finalSpan.endFrame,
        startMs: Math.round(
          timingLogProbs.startMs +
            finalSpan.startFrame * timingLogProbs.frameMs,
        ),
        endMs: Math.round(
          timingLogProbs.startMs + finalSpan.endFrame * timingLogProbs.frameMs,
        ),
        spanFrames,
        ratioToMedianShort:
          medianShort !== null
            ? Math.round((spanFrames / medianShort) * 100) / 100
            : null,
      };
    }

    // 3a. Gemination / Shadda (`gem` mean over letter's H-time span — medium + strict)
    if (
      flags &&
      gemHead &&
      gemHead.frames > 0 &&
      calibration.geminationStatus !== "off"
    ) {
      let flaggedGem = false;
      const gemDiags: NonNullable<CalibratedWordDiagnostic["gem"]> = [];
      for (let refU = 0; refU < flags.length; refU++) {
        if (!flags[refU]?.geminate) continue;
        const u = resolveUnitIndexInActivePath(
          refUnits,
          activePath,
          refU,
          (id) => id === refUnits[refU],
        );
        if (u < 0) continue;
        const sp = spans[u];
        if (!sp || sp.startFrame < 0) continue;
        const tStartMs =
          timingLogProbs.startMs + sp.startFrame * timingLogProbs.frameMs;
        const tEndMs =
          timingLogProbs.startMs + sp.endFrame * timingLogProbs.frameMs;
        const f0 = Math.max(
          0,
          Math.floor((tStartMs - gemHead.startMs) / gemHead.frameMs),
        );
        const f1 = Math.min(
          gemHead.frames,
          Math.max(
            f0 + 1,
            Math.ceil((tEndMs - gemHead.startMs) / gemHead.frameMs),
          ),
        );
        if (f0 >= gemHead.frames || f1 <= f0) continue;
        let sum = 0;
        const classIdx = gemHead.classes > 1 ? 1 : 0;
        for (let f = f0; f < f1; f++) {
          const raw = gemHead.values[f * gemHead.classes + classIdx];
          sum += raw < 0 || raw > 1 ? 1 / (1 + Math.exp(-raw)) : raw;
        }
        const pHeld = sum / (f1 - f0);
        const flagged = pHeld < calibration.geminationTau;
        gemDiags.push({
          pHeld: Math.round(pHeld * 1000) / 1000,
          tau: calibration.geminationTau,
          flagged,
        });
        if (flagged && !flaggedGem) {
          pushCalibratedMistake(
            "missing_shadda",
            "major",
            0.8,
            "gem",
            {
              ruleKey: "shadda",
              severity: "major",
              anchorLetter: tokenName?.(activePath[u]) ?? undefined,
            },
          );
          diag.flaggedRules.push("missing_shadda");
          flaggedGem = true;
        }
      }
      if (gemDiags.length > 0) diag.gem = gemDiags;
      if (
        !flaggedGem &&
        gemDiags.length === flags.filter((flag) => flag?.geminate).length &&
        gemDiags.length > 0
      ) {
        reportEvaluatedSite("gem");
      }
    }

    // 3b. Madd timing ladder (strict only, works across both canonical & legal wasl/waqf forms!)
    if (
      strictness === "strict" &&
      madd &&
      madd.length > 0 &&
      calibration.maddStatus !== "off" &&
      medianShort !== null &&
      medianShort > 0
    ) {
      const maddDiags: NonNullable<CalibratedWordDiagnostic["madd"]> = [];
      let flaggedMadd = false;
      for (const entry of madd) {
        if (!entry.maddLetter) continue;
        const activeUnitIdx = resolveUnitIndexInActivePath(
          refUnits,
          activePath,
          entry.unit,
          (id) => LONG_VOWEL_IDS.has(id),
        );
        if (activeUnitIdx < 0) continue;
        const sp = spans[activeUnitIdx];
        if (!sp || sp.startFrame < 0 || sp.endFrame <= sp.startFrame) continue;

        let cls = normalizeMaddClass(entry.maddClass);
        let accepted: readonly number[] =
          entry.accepted && entry.accepted.length > 0
            ? entry.accepted
            : entry.allowed;

        // Quran Lab step 11 waqf rule: long vowel followed by 1 final consonant at a stop → free [2,4,6]
        const effectiveWaqfEnd =
          pausedAfter === true || activeForm.end === "waqf";
        if (
          effectiveWaqfEnd &&
          cls === "fixed2" &&
          activeUnitIdx === activePath.length - 2 &&
          isConsonantId(activePath[activePath.length - 1])
        ) {
          cls = "free";
          accepted = [2, 4, 6];
        }

        const spanFrames = sp.endFrame - sp.startFrame;
        const ratio = spanFrames / medianShort;
        // The SDK leaves its lazim cuts unvalidated (`off`) and misread the live
        // 4- and 6-count holds, so strict mode uses absolute hold time and only
        // reports a hold that is too short.
        const lazimUnvalidated =
          cls === "lazim" && calibration.lazimStatus === "off";
        const spanMs = spanFrames * timingLogProbs.frameMs;
        const observedCount = lazimUnvalidated
          ? spanMs >= EXPERIMENTAL_LAZIM_SIX_COUNT_MS
            ? 6
            : spanMs >= EXPERIMENTAL_LAZIM_FOUR_COUNT_MS
              ? 4
              : 2
          : classifyMaddCount(ratio, cls, calibration.maddCuts);

        let flagged = lazimUnvalidated
          ? observedCount < entry.canonical && !accepted.includes(observedCount)
          : !accepted.includes(observedCount);
        const uncertainWaqf =
          flagged &&
          observedCount > entry.canonical &&
          cls === "fixed2" &&
          !pausedAfter &&
          matchedWaqfForm === true &&
          (forms ?? []).some((form) => {
            if (form.end !== "waqf") return false;
            const waqfIdx = resolveUnitIndexInActivePath(
              refUnits,
              form.units,
              entry.unit,
              (id) => LONG_VOWEL_IDS.has(id),
            );
            return (
              waqfIdx >= 0 &&
              waqfIdx === form.units.length - 2 &&
              form.units[waqfIdx] === refUnits[entry.unit] &&
              form.units[waqfIdx] === activePath[activeUnitIdx] &&
              isConsonantId(form.units[waqfIdx + 1]) &&
              form.units[waqfIdx + 1] === activePath[activeUnitIdx + 1]
            );
          }) &&
          [2, 4, 6].includes(
            classifyMaddCount(ratio, "free", calibration.maddCuts),
          );
        if (uncertainWaqf) flagged = false;
        if (!uncertainWaqf && !flagged) reportEvaluatedSite(`madd-${entry.unit}`);

        maddDiags.push({
          cls,
          spanFrames,
          startMs:
            timingLogProbs.startMs + sp.startFrame * timingLogProbs.frameMs,
          endMs: timingLogProbs.startMs + sp.endFrame * timingLogProbs.frameMs,
          ratio: Math.round(ratio * 100) / 100,
          observedCount,
          accepted,
          flagged,
          ...(uncertainWaqf ? { uncertainWaqf: true } : {}),
        });

        if (flagged && !flaggedMadd) {
          const tooShort = observedCount < entry.canonical;
          pushCalibratedMistake(
            tooShort ? "madd_short" : "madd_long",
            "tajweed",
            0.78,
            `madd-${entry.unit}`,
            {
              ruleKey: tooShort ? "madd_short" : "madd_long",
              severity: "tajweed",
              maddClass: cls,
              expectedCount: entry.canonical,
              observedCount,
            },
          );
          diag.flaggedRules.push(tooShort ? "madd_short" : "madd_long");
          flaggedMadd = true;
        }
      }
      if (maddDiags.length > 0) diag.madd = maddDiags;
    }

    // 3c. Obligatory 2-count Ghunna / Ikhfa / Idgham (`attr_ghunna`, strict only)
    // Checks longest contiguous nasal run (`1 - P(none) >= 0.40`, >= 5 frames / 100 ms)
    // over a tight Viterbi span (only for ghunna kinds 2=mushaddadah, 3=ikhfa, 4=idgham),
    // while logging parallel `pOblig = P(geminate) + P(ikhfa) + P(idgham)` diagnostics.
    if (
      strictness === "strict" &&
      flags &&
      ghunnaHead &&
      ghunnaHead.frames > 0 &&
      ghunnaHead.classes >= 2
    ) {
      const ghunnaDiags: NonNullable<CalibratedWordDiagnostic["ghunna"]> = [];
      let flaggedGhunna = false;
      const effectiveWaqfEnd =
        pausedAfter === true || activeForm.end === "waqf";
      const headEndMs =
        ghunnaHead.startMs + ghunnaHead.frames * ghunnaHead.frameMs;
      for (let refU = 0; refU < flags.length; refU++) {
        const kind = flags[refU]?.ghunna ?? 0;
        if (kind < 2) continue; // Only check obligatory 2-count ghunna (2, 3, 4)
        // Cross-word idgham (`kind === 4`) annotated on unit 0 of the second word
        // (e.g. `شَهِيدًاۗ وَمَا`) only applies in continuous wasl, never after a
        // waqf stop (`prevU.length === 0`). Keep `kind === 2` (ghunna mushaddadah
        // like `ٱلنَّاسِ` / `أُمَّةٗ`) always checked.
        if (kind === 4 && refU === 0 && prevU.length === 0) continue;
        const u = resolveUnitIndexInActivePath(
          refUnits,
          activePath,
          refU,
          (id) => id === refUnits[refU] || id === 30,
        );
        if (u < 0) continue;
        // Cross-word ikhfa/idgham at the end of a word (e.g. `قِبۡلَةٗ تَرۡضَىٰهَاۚ`
        // or `عَن قِبۡلَتِهِمُ`) does not apply when the reciter paused (waqf) or
        // when acoustic evidence selected a waqf form.
        const isWordEndCrossWordGhunna =
          (kind === 3 || kind === 4) &&
          (u === activePath.length - 1 || refU === flags.length - 1);
        if (isWordEndCrossWordGhunna && effectiveWaqfEnd) {
          continue;
        }
        const sp = spans[u];
        if (!sp || sp.startFrame < 0) continue;

        const startPadFrames = kind === 4 && refU === 0 ? 6 : 2;
        const tStartMs =
          timingLogProbs.startMs +
          Math.max(0, sp.startFrame - startPadFrames) * timingLogProbs.frameMs;
        const spStartMs =
          timingLogProbs.startMs + sp.startFrame * timingLogProbs.frameMs;
        const defaultEndMs =
          timingLogProbs.startMs + (sp.endFrame + 2) * timingLogProbs.frameMs;

        let tEndMs = defaultEndMs;
        if (isWordEndCrossWordGhunna) {
          const nextWordFirstSpan =
            nextU.length > 0
              ? allSpans?.[targetOffset + activePath.length]
              : undefined;
          if (
            nextWordFirstSpan &&
            nextWordFirstSpan.startFrame > sp.endFrame
          ) {
            tEndMs = Math.max(
              defaultEndMs,
              timingLogProbs.startMs +
                (nextWordFirstSpan.startFrame + 2) * timingLogProbs.frameMs,
            );
          } else if (
            nextWordOnsetMs !== undefined &&
            nextWordOnsetMs > spStartMs
          ) {
            tEndMs = Math.max(defaultEndMs, nextWordOnsetMs + 40);
          } else {
            // Word-final cross-word ghunna in wasl without a trusted next-word onset: abstain.
            ghunnaDiags.push({
              kind,
              meanProb: 0,
              maxProb: 0,
              heldFrames: 0,
              longestRun: 0,
              abstained: true,
              flagged: false,
            });
            continue;
          }
        }

        // Abstain when the sliced `attr_ghunna` head does not cover the full window.
        if (
          tStartMs < ghunnaHead.startMs - ghunnaHead.frameMs ||
          tEndMs > headEndMs + ghunnaHead.frameMs
        ) {
          ghunnaDiags.push({
            kind,
            meanProb: 0,
            maxProb: 0,
            heldFrames: 0,
            longestRun: 0,
            abstained: true,
            flagged: false,
          });
          continue;
        }

        const f0 = Math.max(
          0,
          Math.floor((tStartMs - ghunnaHead.startMs) / ghunnaHead.frameMs),
        );
        const f1 = Math.min(
          ghunnaHead.frames,
          Math.max(
            f0 + 1,
            Math.ceil((tEndMs - ghunnaHead.startMs) / ghunnaHead.frameMs),
          ),
        );
        if (f0 >= ghunnaHead.frames || f1 <= f0) {
          ghunnaDiags.push({
            kind,
            meanProb: 0,
            maxProb: 0,
            heldFrames: 0,
            longestRun: 0,
            abstained: true,
            flagged: false,
          });
          continue;
        }

        let sumNasal = 0;
        let maxNasal = 0;
        let heldFrames = 0;
        let curRun = 0;
        let longestRun = 0;
        let sumOblig = 0;
        let curObligRun = 0;
        let pObligRun = 0;
        let sumPlain = 0;
        let sumExpected = 0;
        const hasFullClasses = ghunnaHead.classes >= 5;
        for (let f = f0; f < f1; f++) {
          const off = f * ghunnaHead.classes;
          const pNone = ghunnaHead.values[off];
          const pNasal = Math.max(0, Math.min(1, 1 - pNone));
          sumNasal += pNasal;
          if (pNasal > maxNasal) maxNasal = pNasal;
          if (pNasal >= 0.4) {
            heldFrames += 1;
            curRun += 1;
            if (curRun > longestRun) longestRun = curRun;
          } else {
            curRun = 0;
          }
          if (hasFullClasses) {
            const pPlain = Math.max(0, Math.min(1, ghunnaHead.values[off + 1]));
            const pOblig = Math.max(
              0,
              Math.min(
                1,
                ghunnaHead.values[off + 2] +
                  ghunnaHead.values[off + 3] +
                  ghunnaHead.values[off + 4],
              ),
            );
            sumPlain += pPlain;
            sumOblig += pOblig;
            if (kind < ghunnaHead.classes) {
              sumExpected += Math.max(
                0,
                Math.min(1, ghunnaHead.values[off + kind]),
              );
            }
            if (pOblig >= 0.5) {
              curObligRun += 1;
              if (curObligRun > pObligRun) pObligRun = curObligRun;
            } else {
              curObligRun = 0;
            }
          }
        }
        const frameCount = f1 - f0;
        const meanNasal = sumNasal / frameCount;
        // When the full 5-class `attr_ghunna` head is present (`['none', 'plain',
        // 'geminate', 'ikhfa', 'idgham']`), require >= 5 contiguous frames (100ms)
        // of obligatory ghunna (`pOblig = P(2)+P(3)+P(4) >= 0.50`) so a plain
        // un-held `ن`/`م` (Izhar) cannot pass an obligatory 2-count rule.
        const flagged = hasFullClasses ? pObligRun < 5 : longestRun < 5;
        if (!flagged) reportEvaluatedSite(`ghunna-${refU}`);

        ghunnaDiags.push({
          kind,
          meanProb: Math.round(meanNasal * 1000) / 1000,
          maxProb: Math.round(maxNasal * 1000) / 1000,
          heldFrames,
          longestRun,
          ...(hasFullClasses
            ? {
                pObligRun,
                pObligMean: Math.round((sumOblig / frameCount) * 1000) / 1000,
                pPlainMean: Math.round((sumPlain / frameCount) * 1000) / 1000,
                pExpectedMean:
                  Math.round((sumExpected / frameCount) * 1000) / 1000,
              }
            : {}),
          flagged,
        });

        if (flagged && !flaggedGhunna) {
          const cls: MistakeClass =
            kind === 3
              ? "tajweed_ikhfa"
              : kind === 4
                ? "tajweed_idgham"
                : "tajweed_ghunna";
          pushCalibratedMistake(
            cls,
            "tajweed",
            0.76,
            `ghunna-${refU}`,
            {
              ruleKey: cls,
              severity: "tajweed",
              anchorLetter: tokenName?.(activePath[u]) ?? undefined,
            },
          );
          diag.flaggedRules.push(cls);
          flaggedGhunna = true;
        }
      }
      if (ghunnaDiags.length > 0) diag.ghunna = ghunnaDiags;
    }

    // 3d. Qalqalah (`attr_qalqalah` exact SDK mean of class 1+2 over [e+2, e+14) — strict only)
    if (
      strictness === "strict" &&
      qalqalahHead &&
      qalqalahHead.frames > 0 &&
      qalqalahHead.classes >= 3 &&
      calibration.qalqalahStatus !== "off"
    ) {
      const qalDiags: NonNullable<CalibratedWordDiagnostic["qalqalah"]> = [];
      let flaggedQal = false;
      const effectiveWaqfEnd =
        pausedAfter === true || activeForm.end === "waqf";
      const qalSites: number[] = [];
      const seenQalSites = new Set<number>();
      if (flags && flags.length > 0) {
        for (let refU = 0; refU < flags.length; refU++) {
          const f = flags[refU];
          if (!f?.qalqalahSite && !(f?.qalqalah && f.qalqalah > 0)) continue;
          const u = resolveUnitIndexInActivePath(
            refUnits,
            activePath,
            refU,
            (id) => id === refUnits[refU],
          );
          if (u < 0 || seenQalSites.has(u)) continue;
          const unit = activePath[u];
          const nextUnit = activePath[u + 1];
          if (
            QALQALAH_LETTER_IDS.has(unit) &&
            !(nextUnit !== undefined && VOWEL_CLASS_IDS.has(nextUnit))
          ) {
            seenQalSites.add(u);
            qalSites.push(u);
          }
        }
        // A selected waqf form can introduce a final kubra site not marked in canonical wasl metadata.
        if (effectiveWaqfEnd && activePath.length > 0) {
          const lastU = activePath.length - 1;
          if (
            QALQALAH_LETTER_IDS.has(activePath[lastU]) &&
            !seenQalSites.has(lastU)
          ) {
            seenQalSites.add(lastU);
            qalSites.push(lastU);
          }
        }
      } else {
        for (let u = 0; u < activePath.length; u++) {
          const unit = activePath[u];
          const nextUnit = activePath[u + 1];
          if (
            QALQALAH_LETTER_IDS.has(unit) &&
            !(nextUnit !== undefined && VOWEL_CLASS_IDS.has(nextUnit))
          ) {
            qalSites.push(u);
          }
        }
      }

      for (const u of qalSites) {
        const unit = activePath[u];
        const sp = spans[u];
        if (!sp || sp.endFrame <= 0) continue;

        const eMs =
          timingLogProbs.startMs + sp.endFrame * timingLogProbs.frameMs;
        const eFrame = Math.round(
          (eMs - qalqalahHead.startMs) / qalqalahHead.frameMs,
        );
        const fStart = eFrame + 2;
        const rawEnd = eFrame + 14;
        const fEnd = isEndOfTake
          ? Math.min(qalqalahHead.frames, rawEnd)
          : rawEnd;
        const minFrames = isEndOfTake ? 4 : 12;
        // Require the full 12-frame SDK window `[e+2, e+14)` during live streaming;
        // at confirmed end-of-take allow truncated windows with >= 4 frames.
        if (
          fStart < 0 ||
          fEnd > qalqalahHead.frames ||
          fEnd - fStart < minFrames
        ) {
          qalDiags.push({
            pBurst: null,
            tau: calibration.qalqalahTau,
            abstained: true,
            flagged: false,
          });
          continue;
        }
        let sum = 0;
        for (let f = fStart; f < fEnd; f++) {
          const off = f * qalqalahHead.classes;
          sum += qalqalahHead.values[off + 1] + qalqalahHead.values[off + 2];
        }
        const pBurst = sum / (fEnd - fStart);
        const flagged = pBurst < calibration.qalqalahTau;
        const suppressedByVowelIns = flagged && ctcVowelInsSiteIndex === u;
        if (!flagged) reportEvaluatedSite(`qalqalah-${u}`);
        qalDiags.push({
          pBurst: Math.round(pBurst * 1000) / 1000,
          tau: calibration.qalqalahTau,
          ...(suppressedByVowelIns ? { suppressedByVowelIns: true } : {}),
          flagged: flagged && !suppressedByVowelIns,
        });
        if (flagged && !suppressedByVowelIns && !flaggedQal) {
          pushCalibratedMistake(
            "tajweed_qalqalah",
            "tajweed",
            0.78,
            `qalqalah-${u}`,
            {
              ruleKey: "tajweed_qalqalah",
              severity: "tajweed",
              anchorLetter: tokenName?.(unit) ?? undefined,
            },
          );
          diag.flaggedRules.push("tajweed_qalqalah");
          flaggedQal = true;
        }
      }
      if (qalDiags.length > 0) diag.qalqalah = qalDiags;
    }
  }

  onDiagnostic?.(diag);
  return mistakes;
}

// ---------------------------------------------------------------------------
// Legacy / lightweight unit-only judge API (retained for compatibility & tests)
// ---------------------------------------------------------------------------

export type TajweedFormerReferenceFlags = {
  geminate?: boolean;
  qalqalahSite?: boolean;
  qalqalah?: number;
  ghunna?: number;
  tafkheem?: number;
};

export type TajweedFormerJudgeMadd = {
  unit: number;
  maddClass: string;
  allowed: number[];
  accepted?: number[];
  canonical: number;
  maddLetter?: boolean;
};

export type TajweedFormerJudgeForm = {
  start: "ibtida" | "wasl";
  end: "waqf" | "wasl";
  crossAyah?: boolean;
  units: number[];
};

export type TajweedFormerJudgeWord = {
  surah: number;
  ayah: number;
  index: number;
  /** Resolved 1-based Furqan/QDC mushaf ref (overrides `index + 1` on muqatta'ah ayahs). */
  furqanRef?: WordRef;
  /** Optional sub-word tag (e.g. `p1`) disambiguating grouped phonetic letters sharing one mushaf word. */
  mistakeIdSubTag?: string;
  refUnits: number[];
  observedUnits: number[];
  /** Authentic Uthmani Arabic text of the word (never raw phonetic symbols). */
  uthmaniText?: string;
  flags?: readonly (TajweedFormerReferenceFlags | undefined)[];
  madd?: readonly TajweedFormerJudgeMadd[];
  forms?: readonly TajweedFormerJudgeForm[];
  /** Mean `gem` probability (strict head) for geminate words. */
  heldProbability?: number;
  /** Peak `attr_ghunna` probabilities in values order. */
  ghunnaProbabilities?: readonly number[];
  /** Mean `attr_qalqalah` probabilities classes 1 and 2 over [e+2, e+14). */
  qalqalahProbabilities?: readonly [number, number];
  /** Peak `attr_tafkheem` probabilities classes 1 and 2. */
  tafkheemProbabilities?: readonly [number, number];
  /** Observed madd count (2/4/6) indexed by the word's unit index. */
  maddCounts?: readonly (number | null | undefined)[];
  pausedAfter?: boolean;
};

export type TajweedFormerJudgeCalibration = {
  threshold?: (cls: string, preset: string) => number | null;
  context?: string;
  preset?: string;
  alpha?: number;
};

export type TajweedFormerJudgeInput = {
  words: readonly TajweedFormerJudgeWord[];
  strictness?: MemorizationStrictness;
  calibration?: TajweedFormerJudgeCalibration;
  attributeTau?: number;
  sessionTag?: string;
};

const DEFAULT_ATTRIBUTE_TAU = 0.55;

const CONSONANT_MAJOR_BY_ID: Record<number, MistakeClass> = {
  3: "consonant_tha_sin",
  6: "consonant_h_ha",
  9: "consonant_dhal_zay",
  17: "missing_shadda",
  22: "consonant_qaf_kaf",
};

function majorConsonantClass(tokenId: number): MistakeClass {
  return CONSONANT_MAJOR_BY_ID[tokenId] ?? "short_vowel";
}

function makeMistake(
  word: TajweedFormerJudgeWord,
  errorClass: MistakeClass,
  severity: MistakeSeverity,
  confidence: number,
  sessionTag: string,
  suffix: string,
  detail?: ActiveMistake["detail"],
): ActiveMistake {
  return makeCalibratedMistake(
    word.surah,
    word.ayah,
    word.index,
    word.uthmaniText,
    errorClass,
    severity,
    confidence,
    sessionTag,
    suffix,
    detail,
  );
}

function waqfFormMatches(
  word: TajweedFormerJudgeWord,
  observed: readonly number[],
): boolean {
  if (!word.forms || word.forms.length === 0) return false;
  return word.forms.some(
    (form) =>
      form.end === "waqf" &&
      form.units.length === observed.length &&
      form.units.every((unit, i) => unit === observed[i]),
  );
}

function anyLegalFormMatches(
  word: TajweedFormerJudgeWord,
  observed: readonly number[],
): boolean {
  if (!word.forms || word.forms.length === 0) return false;
  return word.forms.some(
    (form) =>
      form.units.length === observed.length &&
      form.units.every((unit, i) => unit === observed[i]),
  );
}

function editDistance(a: readonly number[], b: readonly number[]): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = Math.min(
        dp[j] + 1,
        dp[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = temp;
    }
  }
  return dp[b.length];
}

function thresholdBlocks(
  calibration: TajweedFormerJudgeCalibration | undefined,
  cls: string,
  llr: number,
): boolean {
  if (!calibration?.threshold) return false;
  const value = calibration.threshold(cls, calibration.preset ?? "strict");
  if (value === null || value === undefined) return false;
  return llr <= value;
}

export function judgeTajweedFormerTake(
  input: TajweedFormerJudgeInput,
): ActiveMistake[] {
  const strictness = input.strictness ?? "easy";
  const sessionTag = input.sessionTag ?? "s";
  const tau = input.attributeTau ?? DEFAULT_ATTRIBUTE_TAU;
  const mistakes: ActiveMistake[] = [];

  for (const word of input.words) {
    const ref = word.refUnits ?? [];
    const observed = word.observedUnits ?? [];

    if (observed.length === 0) {
      if (ref.length > 0) {
        mistakes.push(
          makeMistake(word, "omitted_word", "major", 0.95, sessionTag, "omit"),
        );
      }
      continue;
    }

    const distance = editDistance(observed, ref);
    const similarity = Math.max(0, 1 - distance / Math.max(ref.length, 1));

    if (similarity === 0 && ref.length > 0) {
      mistakes.push(
        makeMistake(word, "wrong_word", "major", 0.9, sessionTag, "wrong"),
      );
      continue;
    }
    if (strictness === "easy") continue;

    const paused = word.pausedAfter === true;
    if (paused && waqfFormMatches(word, observed)) {
      continue;
    }

    const legalFormMatched = anyLegalFormMatches(word, observed);

    const maxLen = Math.max(ref.length, observed.length);
    let majorFlagged = false;
    for (let i = 0; !legalFormMatched && i < maxLen; i++) {
      const expected = ref[i];
      const got = observed[i];
      if (expected === got) continue;
      if (expected === undefined || got === undefined) continue;
      const llr = Math.log(1 / Math.max(1 - similarity, 0.05));
      if (thresholdBlocks(input.calibration, "cons_sub", llr)) continue;
      if (VOWEL_CLASS_IDS.has(expected) && VOWEL_CLASS_IDS.has(got)) {
        const shortToLong =
          SHORT_VOWEL_IDS.has(expected) && LONG_VOWEL_IDS.has(got);
        const longToShort =
          LONG_VOWEL_IDS.has(expected) && SHORT_VOWEL_IDS.has(got);
        if (strictness === "strict" && (shortToLong || longToShort)) {
          mistakes.push(
            makeMistake(
              word,
              longToShort ? "madd_short" : "madd_long",
              "tajweed",
              0.74,
              sessionTag,
              `vowel-${i}`,
              {
                ruleKey: longToShort ? "madd_short" : "madd_long",
                severity: "tajweed",
                expectedCount: longToShort ? 4 : 2,
                observedCount: longToShort ? 2 : 4,
              },
            ),
          );
        } else if (!majorFlagged) {
          mistakes.push(
            makeMistake(
              word,
              longToShort ? "madd_natural" : "short_vowel",
              "major",
              0.72,
              sessionTag,
              `vowel-${i}`,
              { ruleKey: "short_vowel", severity: "major" },
            ),
          );
          majorFlagged = true;
        }
      } else if (!majorFlagged) {
        mistakes.push(
          makeMistake(
            word,
            majorConsonantClass(expected),
            "major",
            0.76,
            sessionTag,
            `cons-${i}`,
            { ruleKey: "cons_sub", severity: "major" },
          ),
        );
        majorFlagged = true;
      }
    }

    const flags = word.flags ?? [];
    const hasGeminate = flags.some((f) => f?.geminate);
    if (
      hasGeminate &&
      word.heldProbability !== undefined &&
      word.heldProbability < tau
    ) {
      mistakes.push(
        makeMistake(word, "missing_shadda", "major", 0.8, sessionTag, "gem", {
          ruleKey: "shadda",
          severity: "major",
        }),
      );
    }

    if (strictness === "strict" && word.madd && word.maddCounts) {
      for (const entry of word.madd) {
        if (!entry.maddLetter) continue;
        const canonical = entry.canonical;
        const count = word.maddCounts[entry.unit];
        if (count === null || count === undefined) continue;
        const accepted =
          entry.accepted && entry.accepted.length > 0
            ? entry.accepted
            : entry.allowed;
        if (accepted.includes(count)) continue;
        const tooShort = count < canonical;
        mistakes.push(
          makeMistake(
            word,
            tooShort ? "madd_short" : "madd_long",
            "tajweed",
            0.7,
            sessionTag,
            `madd-head-${entry.unit}`,
            {
              ruleKey: tooShort ? "madd_short" : "madd_long",
              severity: "tajweed",
              expectedCount: canonical,
              observedCount: count,
            },
          ),
        );
      }
    }

    if (strictness === "strict") {
      const hasQalqalah = flags.some((f) => (f?.qalqalah ?? 0) > 0);
      if (hasQalqalah && word.qalqalahProbabilities) {
        const pBurst =
          word.qalqalahProbabilities[0] + word.qalqalahProbabilities[1];
        if (pBurst < tau) {
          const llr = Math.log(pBurst / Math.max(1 - pBurst, 1e-6));
          if (!thresholdBlocks(input.calibration, "qalqalah", llr)) {
            mistakes.push(
              makeMistake(
                word,
                "tajweed_qalqalah",
                "tajweed",
                0.76,
                sessionTag,
                "qalqalah",
                { ruleKey: "tajweed_qalqalah", severity: "tajweed" },
              ),
            );
          }
        }
      }
    }
  }

  return mistakes;
}

export function toJudgeWord(
  surah: number,
  ayah: number,
  word: {
    index: number;
    units: number[];
    flags: readonly TajweedFormerReferenceFlags[];
    madd: readonly TajweedFormerJudgeMadd[];
    forms: readonly TajweedFormerJudgeForm[];
  },
  observedUnits: number[],
  extras: Partial<TajweedFormerJudgeWord> = {},
): TajweedFormerJudgeWord {
  return {
    surah,
    ayah,
    index: word.index,
    refUnits: word.units,
    observedUnits,
    flags: word.flags,
    madd: word.madd,
    forms: word.forms,
    ...extras,
  };
}
