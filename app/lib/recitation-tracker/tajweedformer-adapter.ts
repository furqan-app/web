import { MEMORIZATION_ENGINE_STORAGE_KEY } from "@/app/constants/recitation";
import {
  isTilawaModelCached,
  isTilawaOrtRuntimeCached,
} from "@/app/lib/recitation-tracker/model-cache";
import {
  buildTajweedFormerTrigramIndex,
  clearCachedTajweedFormerIndex,
  readCachedTajweedFormerIndex,
  writeCachedTajweedFormerIndex,
  type TajweedFormerTrigramIndex,
  type TajweedFormerVerseRef,
} from "@/app/lib/recitation-tracker/tajweedformer-index";
import {
  lockTajweedFormerPosition,
  scoreVerseAlignment,
  stepLockedWordAlignment,
  type ExpectedStreamWord,
  type StreamAlignerState,
  type TajweedFormerDecodedToken,
  type TajweedFormerReferenceVerse,
} from "@/app/lib/recitation-tracker/tajweedformer-aligner";
import {
  endDevTraceSession,
  isDevTraceEnabled,
  recordDevTraceChunk,
  recordDevTraceEvent,
  startDevAudioCapture,
  startDevTraceSession,
  stopDevAudioCapture,
} from "@/app/lib/recitation-tracker/tajweedformer-dev-trace";
import {
  BLANK_TOKEN_ID,
  evaluateCalibratedWord,
  parseCalibrationConfig,
  WORD_BAR_TOKEN_ID,
  type HeadTensorSlice,
  type TajweedFormerReferenceFlags,
} from "@/app/lib/recitation-tracker/tajweedformer-judge";
import {
  mapTajweedFormerVerseToFurqanWordNumbers,
  mapTajweedFormerWordToFurqanRef,
} from "@/app/lib/recitation-tracker/tajweedformer-word-map";
import type {
  ActiveMistake,
  MemorizationEngineId,
  MemorizationStrictness,
  RawCheckerUpdate,
  RecitationTrackerEngine,
  TrackerEngineCallbacks,
  TrackerError,
  TrackerModelInfo,
  TrackerSessionHandle,
  TrackerSessionOptions,
  WordRef,
} from "@/app/lib/recitation-tracker/types";
import {
  compareWordRef,
  formatWordLocation,
} from "@/app/lib/recitation-tracker/word-map";

type ActivePageWordBounds = { first: WordRef; last: WordRef };

export type TajweedFormerClientLike = {
  model: (version?: string) => Promise<TajweedFormerModelLike>;
  removeModels?: () => Promise<void>;
  close?: () => Promise<void>;
  storage?: () => Promise<{
    models: Array<{ version: string; build: string; bytes: number }>;
    sharingQueueBytes?: number;
  }>;
  prefetch?: (options?: {
    onProgress?: (p: { bytesDone: number; bytesTotal: number }) => void;
    version?: string;
  }) => Promise<unknown>;
  sharing?: TajweedFormerSharingLike;
};

export type TajweedFormerSharingLike = {
  isAvailable?: boolean;
  isOn?: boolean;
  setOn(on: boolean): Promise<void>;
  ask(): Promise<{ yes: boolean } | null>;
  delete(): Promise<unknown>;
};

export type TajweedFormerHeadsLike = {
  get?: (name: string) => TajweedFormerHeadLike | null;
  names?: readonly string[];
};

export type TajweedFormerHeadLike = {
  frameMs?: number;
  frames: number;
  classes: number;
  values: Float32Array | number[];
};

export type TajweedFormerChunkLike = {
  index?: number;
  startMs?: number;
  endMs?: number;
  speech?: boolean;
  decoded?: {
    tokens?: TajweedFormerDecodedToken[];
    words?: unknown[];
    settled?: number;
    isFinal?: boolean;
  };
  heads?: TajweedFormerHeadsLike;
};

export type TajweedFormerSessionLike = {
  chunks: AsyncIterable<TajweedFormerChunkLike>;
  finish(): Promise<TajweedFormerHeadsLike>;
  cancel?(): Promise<void>;
};

export type TajweedFormerReferenceFormLike = {
  start: "ibtida" | "wasl";
  end: "waqf" | "wasl";
  mode?: "plain" | "sukun" | "rawm" | "ishmam";
  crossAyah?: boolean;
  wajh?: string | null;
  units: number[];
};

export type TajweedFormerReferenceWordLike = {
  index: number;
  units: number[];
  stoppableAfter?: boolean;
  flags?: readonly TajweedFormerReferenceFlags[];
  madd?: readonly {
    unit: number;
    maddClass: string;
    allowed: number[];
    accepted?: number[];
    canonical: number;
    maddLetter?: boolean;
  }[];
  forms?: readonly TajweedFormerReferenceFormLike[];
};

export type TajweedFormerReferenceLike = {
  isDownloaded?: boolean;
  fetch(): Promise<void>;
  words(surah: number, ayah: number): Promise<TajweedFormerReferenceWordLike[]>;
  crossAyah(
    surah: number,
    ayah: number,
  ): Promise<{
    previous: TajweedFormerReferenceFormLike[];
    next: TajweedFormerReferenceFormLike[];
  }>;
  units?(
    surah: number,
    ayah: number,
  ): Promise<{ units: number[]; words: number[]; wordCount: number }>;
};

export type TajweedFormerModelLike = {
  id?: string;
  version?: string;
  build?: string;
  defaultContext?: string;
  tokens?: {
    wordBar?: number;
    blank?: number;
    name?: (id: number) => string | null;
  };
  reference?: TajweedFormerReferenceLike | null;
  calibration?: unknown;
  listen(options?: Record<string, unknown>): Promise<TajweedFormerSessionLike>;
  close?: () => Promise<void>;
};

export type TajweedFormerSdkLike = {
  TajweedClient: {
    create(options: {
      key: string;
      appVersion?: string;
      storage?: string;
    }): Promise<TajweedFormerClientLike>;
  };
};

export type TajweedFormerErrorLike = Error & {
  code?: string;
  errorCause?: { needs?: "model" | "lease"; stage?: string; reason?: string };
};

export type CreateTajweedFormerAdapterOptions = {
  key?: string;
  loadSdk?: () => Promise<TajweedFormerSdkLike>;
  checkFallbackReady?: () => Promise<boolean>;
  getActiveWordBounds?: () => { first: WordRef; last: WordRef } | null;
  getActivePageWordBounds?: (
    reference?: WordRef | null,
  ) => ActivePageWordBounds | null;
  checkTilawaCached?: () => Promise<boolean>;
  checkTilawaOrtCached?: () => Promise<boolean>;
  clearIndex?: () => Promise<void>;
  storage?: string;
};

function isWithinWordBounds(
  ref: WordRef,
  bounds: ActivePageWordBounds | null,
): boolean {
  return (
    bounds !== null &&
    compareWordRef(ref, bounds.first) >= 0 &&
    compareWordRef(ref, bounds.last) <= 0
  );
}

const QURAN_AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111,
  110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45,
  83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55,
  78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20,
  56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21,
  11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

const EXPECTED_TAJWEEDFORMER_BYTES = 58_200_000;
const DEFERRED_INDEX_WRITE_MS = 2500;
const JUDGE_NEXT_WORD_TIMEOUT_MS = 3200;
const RETRY_SILENCE_FLUSH_MS = 900;
const WAQF_PAUSE_MS = 1050;
const HARD_WAQF_PAUSE_MS = 1800;
const MAYBE_WAQF_PAUSE_MS = 500;
const AYAH_END_MAYBE_WAQF_PAUSE_MS = 180;
const MID_AYAH_MAYBE_WAQF_PAUSE_MS = 300;
const BRIEF_MID_AYAH_WAQF_MARGIN = 2.0;

const HEADS = [
  "log_probs",
  "inter1_log_probs",
  "timing_log_probs",
  "gem",
  "attr_qalqalah",
  "attr_ghunna",
  "conf",
];

const RECORDED_HEADS = [
  "log_probs",
  "inter1_log_probs",
  "timing_log_probs",
  "gem",
  "attr_qalqalah",
  "attr_ghunna",
] as const;

const IS_DEV = process.env.NODE_ENV === "development";
const DEV_LOG_MAX_ENTRIES = 400;
const DEV_TOKEN_SNAPSHOT_MAX = 64;

function summarizeDevTokens(
  tokens: readonly TajweedFormerDecodedToken[],
  focusIndex: number,
): {
  total: number;
  startIndex: number;
  endIndex: number;
  truncated: boolean;
  tokens: Array<{
    id: number;
    name: string | null;
    firstMs: number | null;
    peakMs: number | null;
    lastMs: number | null;
    confidence: number | null;
  }>;
} {
  const clampedFocus = Math.max(0, Math.min(tokens.length, focusIndex));
  const startIndex = Math.max(
    0,
    Math.min(
      tokens.length - DEV_TOKEN_SNAPSHOT_MAX,
      clampedFocus - Math.floor(DEV_TOKEN_SNAPSHOT_MAX / 2),
    ),
  );
  const endIndex = Math.min(tokens.length, startIndex + DEV_TOKEN_SNAPSHOT_MAX);
  return {
    total: tokens.length,
    startIndex,
    endIndex,
    truncated: startIndex > 0 || endIndex < tokens.length,
    tokens: tokens.slice(startIndex, endIndex).map((token) => ({
      id: token.id,
      name: token.name ?? null,
      firstMs: token.firstMs ?? null,
      peakMs: token.peakMs ?? null,
      lastMs: token.lastMs ?? null,
      confidence: token.confidence ?? null,
    })),
  };
}

function initDevLog(meta: Record<string, unknown>): void {
  if (!IS_DEV || typeof window === "undefined") return;
  const w = window as unknown as { __FQ_TF_LOG__?: unknown[] };
  w.__FQ_TF_LOG__ = [{ kind: "session_start", ts: Date.now(), ...meta }];
  // Uncomment to re-enable live dev console logs while debugging:
  // console.info("[FQ-TF] session_start", meta);
}

function pushDevLog(kind: string, data: Record<string, unknown>): void {
  if (!IS_DEV || typeof window === "undefined") return;
  const entry = { kind, ts: Date.now(), ...data };
  const w = window as unknown as { __FQ_TF_LOG__?: unknown[] };
  if (!w.__FQ_TF_LOG__) w.__FQ_TF_LOG__ = [];
  w.__FQ_TF_LOG__.push(entry);
  if (w.__FQ_TF_LOG__.length > DEV_LOG_MAX_ENTRIES) {
    w.__FQ_TF_LOG__.splice(0, w.__FQ_TF_LOG__.length - DEV_LOG_MAX_ENTRIES);
  }
  // Uncomment to re-enable live dev console logs while debugging:
  // console.info(`[FQ-TF] ${kind}`, data);
}

function createError(
  code: TrackerError["code"],
  message: string,
  needs?: "model" | "lease",
): TrackerError {
  return needs ? { code, message, needs } : { code, message };
}

export function mapTajweedFormerError(error: unknown): TrackerError {
  const err = error as TajweedFormerErrorLike | undefined;
  const code = err?.code;
  const message = err?.message || "TajweedFormer error";
  if (code === "needs_connection") {
    const needs = err?.errorCause?.needs ?? "model";
    return createError("needs-connection", message, needs);
  }
  if (code === "microphone_denied") {
    return createError("mic-denied", message);
  }
  if (code === "microphone_unavailable") {
    return createError("mic-unavailable", message);
  }
  if (code === "network_not_permitted") {
    return createError("needs-connection", message, "lease");
  }
  if (
    code === "model_missing" ||
    code === "model_unavailable" ||
    code === "model_invalid" ||
    code === "model_incompatible" ||
    code === "storage_full" ||
    code === "storage_failed" ||
    code === "runtime_unsupported" ||
    code === "checksum_mismatch" ||
    code === "invalid_key" ||
    code === "reference_missing"
  ) {
    return createError("model-load-failed", message);
  }
  if (code === "insecure_context") {
    return createError("insecure-context", message);
  }
  return createError("inference-failed", message);
}

// ---------------------------------------------------------------------------
// Per-chunk head accumulator indexed by [startMs, endMs]
// ---------------------------------------------------------------------------

type HeadSegment = {
  startMs: number;
  frameMs: number;
  frames: number;
  classes: number;
  values: Float32Array;
};

type HeadBucket = {
  segments: HeadSegment[];
  /** End timestamp (ms) of the newest segment evicted by the rolling buffer cap. */
  evictedUntilMs: number;
};

export type HeadStore = Map<string, HeadBucket>;

export function recordChunkHeads(
  store: HeadStore,
  chunk: TajweedFormerChunkLike,
): void {
  const heads = chunk.heads;
  if (!heads?.get) return;
  const startMs = chunk.startMs ?? 0;
  for (const name of RECORDED_HEADS) {
    const head = heads.get(name);
    if (!head || head.frames <= 0 || head.classes <= 0) continue;
    const values =
      head.values instanceof Float32Array
        ? new Float32Array(head.values)
        : Float32Array.from(head.values);
    const bucket = store.get(name) ?? { segments: [], evictedUntilMs: 0 };
    bucket.segments.push({
      startMs,
      frameMs:
        head.frameMs ??
        (name === "timing_log_probs" ||
        name === "gem" ||
        name === "attr_qalqalah" ||
        name === "attr_ghunna"
          ? 20
          : 40),
      frames: head.frames,
      classes: head.classes,
      values,
    });
    // Keep at most ~30 seconds of rolling frames (~95 chunks at 320ms) to cap RAM
    if (bucket.segments.length > 100) {
      const removed = bucket.segments.splice(0, bucket.segments.length - 100);
      const lastRemoved = removed[removed.length - 1];
      if (lastRemoved) {
        const removedEnd =
          lastRemoved.startMs + lastRemoved.frames * lastRemoved.frameMs;
        if (removedEnd > bucket.evictedUntilMs) {
          bucket.evictedUntilMs = removedEnd;
        }
      }
    }
    store.set(name, bucket);
  }
}

/**
 * Slices a contiguous `[startMs, endMs]` frame window across chunk segments
 * for calibrated CTC forward-backward LLR, timing Viterbi, gem, and qalqalah.
 * Returns `null` if segments were evicted across `startMs` or contain a gap
 * or incompatible shape/frame rate so downstream checks abstain cleanly.
 */
export function sliceHeadWindow(
  store: HeadStore,
  name: string,
  startMs: number,
  endMs: number,
): HeadTensorSlice | null {
  const bucket = store.get(name);
  if (!bucket || bucket.segments.length === 0) return null;
  const segments = bucket.segments;

  const slices: Array<{
    seg: HeadSegment;
    f0: number;
    f1: number;
    segStartMs: number;
  }> = [];
  let totalFrames = 0;
  let classes = 0;
  let frameMs = 40;

  for (const seg of segments) {
    const segEnd = seg.startMs + seg.frames * seg.frameMs;
    if (segEnd <= startMs || seg.startMs >= endMs) continue;
    const f0 = Math.max(0, Math.floor((startMs - seg.startMs) / seg.frameMs));
    const f1 = Math.min(
      seg.frames,
      Math.ceil((endMs - seg.startMs) / seg.frameMs),
    );
    if (f1 <= f0) continue;
    if (classes === 0) {
      classes = seg.classes;
      frameMs = seg.frameMs;
    } else if (seg.classes !== classes || seg.frameMs !== frameMs) {
      return null;
    }
    slices.push({
      seg,
      f0,
      f1,
      segStartMs: seg.startMs + f0 * seg.frameMs,
    });
    totalFrames += f1 - f0;
  }

  if (totalFrames === 0 || classes === 0) return null;
  if (bucket.evictedUntilMs > startMs + frameMs) {
    return null;
  }
  for (let i = 1; i < slices.length; i++) {
    const prev = slices[i - 1];
    const cur = slices[i];
    const prevEndMs = prev.seg.startMs + prev.f1 * prev.seg.frameMs;
    if (Math.abs(cur.segStartMs - prevEndMs) > frameMs) {
      return null;
    }
  }
  const out = new Float32Array(totalFrames * classes);
  let dstFrame = 0;
  for (const s of slices) {
    const count = s.f1 - s.f0;
    const srcStart = s.f0 * classes;
    const srcEnd = s.f1 * classes;
    out.set(s.seg.values.subarray(srcStart, srcEnd), dstFrame * classes);
    dstFrame += count;
  }

  return {
    startMs: slices[0].segStartMs,
    frameMs,
    frames: totalFrames,
    classes,
    values: out,
  };
}

function nextVerseRef(
  surah: number,
  ayah: number,
): { surah: number; ayah: number } | null {
  const count = QURAN_AYAH_COUNTS[surah - 1] ?? 0;
  if (ayah < count) return { surah, ayah: ayah + 1 };
  if (surah < 114) return { surah: surah + 1, ayah: 1 };
  return null;
}

function previousVerseRef(
  surah: number,
  ayah: number,
): { surah: number; ayah: number } | null {
  if (ayah > 1) return { surah, ayah: ayah - 1 };
  if (surah <= 1) return null;
  return {
    surah: surah - 1,
    ayah: QURAN_AYAH_COUNTS[surah - 2] ?? 1,
  };
}

function lookupDomUthmaniWord(location: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const el = document.querySelector<HTMLElement>(
    `.fq-qword[data-fq-word="${location}"]`,
  );
  const text = el?.getAttribute("data-fq-word-text")?.trim();
  return text || undefined;
}

const INTER1_FALLBACK_MIN_PROB = 0.35;
const INTER1_FALLBACK_LIVE_LAG_MS = 320;
const INTER1_FALLBACK_PRE_WAKE_MARGIN_MS = 120;
const INTER1_FALLBACK_POST_LP_MARGIN_MS = 200;
const INTER1_FALLBACK_MIN_WAKE_GAP_MS = 240;
const INTER1_FALLBACK_MIN_LIVE_GAP_MS = 320;
const INTER1_FALLBACK_SEAM_DEDUP_MS = 280;
const INTER1_FALLBACK_COALESCE_MS = 80;

function isVowelUnitId(id: number): boolean {
  return id >= 31 && id <= 36;
}

/**
 * Greedy CTC-collapsed decoder over a 40ms `inter1_log_probs` slice. Used ONLY
 * as a fallback when TajweedFormer V4's final `log_probs` head suffers a
 * streaming blank-dropout right after silence while `timing_log_probs` confirms
 * active speech (`chunk.speech === true`).
 */
export function decodeInter1FallbackTokens(
  slice: HeadTensorSlice,
  blankId = BLANK_TOKEN_ID,
  wordBarId = WORD_BAR_TOKEN_ID,
  tokenName?: (id: number) => string | null,
): TajweedFormerDecodedToken[] {
  const tokens: TajweedFormerDecodedToken[] = [];
  const { frames, classes, values, startMs, frameMs } = slice;
  if (frames <= 0 || classes <= 0) return tokens;

  let f = 0;
  while (f < frames) {
    const rowOff = f * classes;
    let bestId = 0;
    let bestVal = values[rowOff];
    for (let c = 1; c < classes; c++) {
      const v = values[rowOff + c];
      if (v > bestVal) {
        bestVal = v;
        bestId = c;
      }
    }
    if (bestId === blankId || bestId === wordBarId) {
      f += 1;
      continue;
    }
    let endF = f;
    let peakF = f;
    let peakVal = bestVal;
    while (endF + 1 < frames) {
      const nextOff = (endF + 1) * classes;
      let nextBestId = 0;
      let nextBestVal = values[nextOff];
      for (let c = 1; c < classes; c++) {
        const v = values[nextOff + c];
        if (v > nextBestVal) {
          nextBestVal = v;
          nextBestId = c;
        }
      }
      if (nextBestId !== bestId) break;
      endF += 1;
      if (nextBestVal > peakVal) {
        peakVal = nextBestVal;
        peakF = endF;
      }
    }
    const prob = Math.min(1, Math.max(0, Math.exp(peakVal)));
    if (prob >= INTER1_FALLBACK_MIN_PROB) {
      const name = tokenName?.(bestId) ?? undefined;
      tokens.push({
        id: bestId,
        ...(name ? { name } : {}),
        firstMs: startMs + f * frameMs,
        lastMs: startMs + endF * frameMs,
        peakMs: startMs + peakF * frameMs,
        confidence: Math.round(prob * 1000) / 1000,
      });
    }
    f = endF + 1;
  }
  return tokens;
}

function findSpeechRunStartMs(
  intervals: readonly { startMs: number; endMs: number; speech: boolean }[],
  atMs: number,
): number | null {
  let runStart: number | null = null;
  for (let i = intervals.length - 1; i >= 0; i--) {
    const iv = intervals[i];
    if (iv.startMs >= atMs) continue;
    if (!iv.speech) {
      if (runStart !== null) break;
      if (iv.endMs < atMs) return null;
      continue;
    }
    runStart = iv.startMs;
  }
  return runStart;
}

function hasInter1DropoutSignal(
  tokens: readonly TajweedFormerDecodedToken[],
  continuing: boolean,
): boolean {
  if (continuing) return tokens.length >= 1;
  return tokens.length >= 2 && tokens.some((tok) => !isVowelUnitId(tok.id));
}

function stripNonUnitTokens(
  rawTokens: readonly TajweedFormerDecodedToken[],
  rawSettled: number | undefined,
  chunkEndMs: number | undefined,
  isFinal: boolean | undefined,
  blankId: number,
  wordBarId: number,
): { tokens: TajweedFormerDecodedToken[]; settledCount: number } {
  const tokens: TajweedFormerDecodedToken[] = [];
  let settledCount = 0;
  const hasSettled = typeof rawSettled === "number" && rawSettled >= 0;
  const hasClock = typeof chunkEndMs === "number" && chunkEndMs > 0;

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    if (tok.id === blankId || tok.id === wordBarId) continue;
    tokens.push(tok);
    if (isFinal) {
      settledCount = tokens.length;
    } else if (hasSettled) {
      if (i < rawSettled) settledCount = tokens.length;
    } else if (hasClock && tok.lastMs !== undefined) {
      if (tok.lastMs <= chunkEndMs - 240) settledCount = tokens.length;
    } else {
      settledCount = tokens.length;
    }
  }
  return { tokens, settledCount };
}

function defaultLoadSdk(): Promise<TajweedFormerSdkLike> {
  return import("@quran-lab/tajweedformer") as unknown as Promise<TajweedFormerSdkLike>;
}

/**
 * Lazy-loaded, provider-agnostic `RecitationTrackerEngine` backed by Quran Lab
 * `TajweedFormer V4` (`@quran-lab/tajweedformer`, API 4, NPL-1.3).
 *
 * - Never loads `web.quranlab.ai/4/loader.js` on mount or idle timers.
 * - Streams real download progress via `client.prefetch({ onProgress })` before
 *   entering `warming-up`.
 * - Performs strict normalized phonetic locking (visible page first, then full
 *   6,236-verse IndexedDB-cached trigram index) and real multi-ayah streaming
 *   alignment that holds on wrong/unrelated speech rather than blindly advancing.
 */
export function createTajweedFormerTrackerEngine(
  adapterOptions: CreateTajweedFormerAdapterOptions = {},
): RecitationTrackerEngine {
  const loadSdk = adapterOptions.loadSdk ?? defaultLoadSdk;
  const resolveKey = (): string =>
    adapterOptions.key ?? process.env.NEXT_PUBLIC_QURANLAB_KEY ?? "";

  let clientPromise: Promise<TajweedFormerClientLike> | null = null;
  let modelPromise: Promise<TajweedFormerModelLike> | null = null;
  let modelInfo: TrackerModelInfo | null = null;
  let strictness: MemorizationStrictness = "easy";
  let activeSession: { cancel: () => Promise<void> } | null = null;
  let deferredIndexTimer: ReturnType<typeof setTimeout> | null = null;

  const referenceVerseCache = new Map<
    string,
    Promise<TajweedFormerReferenceVerse>
  >();
  let fullIndexPromise: Promise<TajweedFormerTrigramIndex | null> | null = null;

  const getClient = async (): Promise<TajweedFormerClientLike> => {
    if (clientPromise) return clientPromise;
    const key = resolveKey();
    if (!key) {
      throw createError(
        "model-load-failed",
        "NEXT_PUBLIC_QURANLAB_KEY is not configured.",
      );
    }
    clientPromise = (async () => {
      const sdk = await loadSdk();
      const client = await sdk.TajweedClient.create({
        key,
        storage: adapterOptions.storage,
      });
      return client;
    })();
    try {
      return await clientPromise;
    } catch (err) {
      clientPromise = null;
      throw err;
    }
  };

  const getModelInternal = async (): Promise<TajweedFormerModelLike> => {
    if (modelPromise) return modelPromise;
    const client = await getClient();
    modelPromise = client.model().then(async (model) => {
      modelInfo = {
        id: model.id ?? "tajweedformer-v4",
        version: model.version ?? null,
        tier: "full",
        backend: "cpu",
      };
      if (model.reference && model.reference.isDownloaded === false) {
        await model.reference.fetch();
      }
      return model;
    });
    try {
      return await modelPromise;
    } catch (err) {
      modelPromise = null;
      throw err;
    }
  };

  const loadReferenceVerse = async (
    surah: number,
    ayah: number,
  ): Promise<TajweedFormerReferenceVerse> => {
    const key = `${surah}:${ayah}`;
    const existing = referenceVerseCache.get(key);
    if (existing) return existing;
    const task = (async (): Promise<TajweedFormerReferenceVerse> => {
      const model = await getModelInternal();
      const ref = model.reference;
      if (!ref) return { surah, ayah, words: [] };
      const [referenceWords, crossAyah] = await Promise.all([
        ref.words(surah, ayah),
        ref.crossAyah(surah, ayah),
      ]);
      const words = referenceWords.map((word, index) => {
        const forms = [...(word.forms ?? [])];
        if (index === 0) forms.push(...crossAyah.previous);
        if (index === referenceWords.length - 1) forms.push(...crossAyah.next);
        return { ...word, forms };
      });
      const tokens: number[] = [];
      for (const w of words) {
        for (const u of w.units) tokens.push(u);
      }
      return { surah, ayah, words, tokens };
    })();
    referenceVerseCache.set(key, task);
    try {
      return await task;
    } catch (err) {
      referenceVerseCache.delete(key);
      throw err;
    }
  };

  const loadFullIndex = async (): Promise<TajweedFormerTrigramIndex | null> => {
    if (fullIndexPromise) return fullIndexPromise;
    fullIndexPromise = (async () => {
      const model = await getModelInternal();
      const ref = model.reference;
      if (!ref) return null;
      const build = model.build ?? model.version ?? "v4";
      const cached = await readCachedTajweedFormerIndex(build);
      if (cached) {
        return { grams: cached.grams, verses: cached.verses };
      }

      const wordBar = model.tokens?.wordBar;
      const verses: TajweedFormerVerseRef[] = [];
      const useUnitsFastPath = typeof ref.units === "function";

      for (let surah = 1; surah <= QURAN_AYAH_COUNTS.length; surah++) {
        const count = QURAN_AYAH_COUNTS[surah - 1];
        const batch: Promise<TajweedFormerVerseRef | null>[] = [];
        for (let ayah = 1; ayah <= count; ayah++) {
          batch.push(
            (async () => {
              try {
                if (useUnitsFastPath && ref.units) {
                  const res = await ref.units(surah, ayah);
                  const tokens =
                    wordBar !== undefined
                      ? res.units.filter((u) => u !== wordBar)
                      : res.units;
                  return tokens.length > 0 ? { surah, ayah, tokens } : null;
                }
                const words = await ref.words(surah, ayah);
                const tokens: number[] = [];
                for (const w of words) {
                  for (const u of w.units) tokens.push(u);
                }
                return tokens.length > 0 ? { surah, ayah, tokens } : null;
              } catch {
                return null;
              }
            })(),
          );
        }
        const resolved = await Promise.all(batch);
        for (const v of resolved) {
          if (v) verses.push(v);
        }
      }

      if (verses.length === 0) return null;
      const index = buildTajweedFormerTrigramIndex(verses);

      // Defer IndexedDB write off the first-inference window (ADR 0080/0085)
      if (deferredIndexTimer) clearTimeout(deferredIndexTimer);
      deferredIndexTimer = setTimeout(() => {
        deferredIndexTimer = null;
        void writeCachedTajweedFormerIndex({
          schemaVersion: 1,
          build,
          grams: index.grams,
          verses: index.verses,
        });
      }, DEFERRED_INDEX_WRITE_MS);

      return index;
    })();
    try {
      return await fullIndexPromise;
    } catch {
      fullIndexPromise = null;
      return null;
    }
  };

  const getVisibleVerses = async (
    explicitBounds?: ActivePageWordBounds | null,
  ): Promise<TajweedFormerReferenceVerse[]> => {
    const bounds =
      explicitBounds ?? adapterOptions.getActiveWordBounds?.() ?? null;
    if (!bounds) return [];
    const verses: TajweedFormerReferenceVerse[] = [];
    const MAX_VISIBLE_VERSES = 40;
    const startSurah = Math.max(1, Math.min(114, bounds.first.surah));
    const endSurah = Math.max(startSurah, Math.min(114, bounds.last.surah));
    for (let s = startSurah; s <= endSurah && verses.length < MAX_VISIBLE_VERSES; s++) {
      const ayahCount = QURAN_AYAH_COUNTS[s - 1] ?? 1;
      const from = s === startSurah ? Math.max(1, bounds.first.ayah) : 1;
      const to =
        s === endSurah ? Math.min(ayahCount, bounds.last.ayah) : ayahCount;
      for (let a = from; a <= to && verses.length < MAX_VISIBLE_VERSES; a++) {
        verses.push(await loadReferenceVerse(s, a));
      }
    }
    return verses;
  };

  const referenceStreamKey = (
    surah: number,
    ayah: number,
    wordIndex: number,
  ): string => `${surah}:${ayah}:${wordIndex}`;

  const appendVerseWords = async (
    surah: number,
    ayah: number,
    startWordIndex: number,
    target: ExpectedStreamWord[],
    refMap: Map<string, TajweedFormerReferenceWordLike>,
    groupedSubWordTags: Map<string, string>,
  ): Promise<void> => {
    const verse = await loadReferenceVerse(surah, ayah);
    const mushafWordNumbers = mapTajweedFormerVerseToFurqanWordNumbers(
      verse.words,
    );
    const countsByMushafWord = new Map<number, number>();
    for (const num of mushafWordNumbers) {
      countsByMushafWord.set(num, (countsByMushafWord.get(num) ?? 0) + 1);
    }
    for (let i = 0; i < verse.words.length; i++) {
      const w = verse.words[i];
      if (w.index < startWordIndex) continue;
      const mushafWord =
        mushafWordNumbers[i] ??
        mapTajweedFormerWordToFurqanRef({
          surah,
          ayah,
          index: w.index,
        }).word;
      const ref: WordRef = { surah, ayah, word: mushafWord };
      const location = formatWordLocation(ref);
      const streamKey = referenceStreamKey(surah, ayah, w.index);
      target.push({
        surah,
        ayah,
        wordIndex: w.index,
        ref,
        location,
        units: w.units,
        forms: w.forms,
      });
      refMap.set(streamKey, w as TajweedFormerReferenceWordLike);
      if ((countsByMushafWord.get(mushafWord) ?? 0) > 1) {
        groupedSubWordTags.set(streamKey, `p${w.index}`);
      }
    }
  };

  const start = async (
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ): Promise<TrackerSessionHandle> => {
    if (options.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const scope: "free" | "page" = options.mode === "passage" ? "page" : "free";

    try {
      const client = await getClient();
      callbacks.onSharingAvailable?.(client);

      // Check local storage before opening so first-time users see real 0→100% download progress
      let alreadyCached = false;
      try {
        const stored = await client.storage?.();
        alreadyCached = Boolean(stored && stored.models.length > 0);
      } catch {
        alreadyCached = false;
      }

      if (!alreadyCached && typeof client.prefetch === "function") {
        callbacks.onStatus?.("downloading");
        callbacks.onProgress?.({
          stage: "model",
          loaded: 0,
          total: EXPECTED_TAJWEEDFORMER_BYTES,
          fraction: 0,
          fromCache: false,
        });
        await client.prefetch({
          onProgress: ({ bytesDone, bytesTotal }) => {
            const total =
              bytesTotal > 0 ? bytesTotal : EXPECTED_TAJWEEDFORMER_BYTES;
            callbacks.onProgress?.({
              stage: "model",
              loaded: bytesDone,
              total,
              fraction: Math.max(0, Math.min(1, bytesDone / total)),
              fromCache: false,
            });
          },
        });
      }

      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      callbacks.onStatus?.("warming-up");
      callbacks.onProgress?.({
        stage: "warmup",
        loaded: 0,
        total: 1,
        fraction: 0,
        fromCache: alreadyCached,
      });

      const model = await getModelInternal();
      if (modelInfo) callbacks.onModelReady?.(modelInfo);
      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const session = await model.listen({
        heads: HEADS,
        endOnSilenceMs: 0,
      });

      callbacks.onStatus?.("listening");
      // Preload full-Quran trigram index in the background for free mode so
      // mutashabihat disambiguation has zero delay once the user starts reciting.
      if (scope === "free") {
        void loadFullIndex();
      }

      let cancelled = false;
      let stopped = false;
      let hadError = false;
      activeSession = {
        cancel: async () => {
          stopped = true;
          cancelled = true;
          try {
            await session.cancel?.();
          } catch {
            // ignore cancel failures
          }
        },
      };

      const sessionTag = `${Date.now()}`;
      const blankId = model.tokens?.blank ?? BLANK_TOKEN_ID;
      const wordBarId = model.tokens?.wordBar ?? WORD_BAR_TOKEN_ID;
      const tokenNameFn = model.tokens?.name
        ? (id: number) => model.tokens!.name!(id)
        : undefined;
      const parsedCalibration = parseCalibrationConfig(
        model.calibration,
        model.defaultContext,
        "strict",
      );
      const headStore: HeadStore = new Map();
      const expectedWords: ExpectedStreamWord[] = [];
      const refWordByStreamKey = new Map<
        string,
        TajweedFormerReferenceWordLike
      >();
      const groupedSubWordTags = new Map<string, string>();
      const rewindHistoryLocations = new Set<string>();
      const activeMistakes = new Map<string, ActiveMistake>();
      const recallMistakeIds = new Set<string>();
      const runningShortVowelSpans: number[] = [];
      type QueuedJudgeWord = {
        word: ExpectedStreamWord;
        firstMs: number;
        lastMs: number;
        matchedWaqfForm: boolean;
        matchedWaqfFormExactly: boolean;
        usedInter1Fallback?: boolean;
        refWord: TajweedFormerReferenceWordLike;
      };
      const pendingJudgeQueue: QueuedJudgeWord[] = [];
      let prevJudgedWord: {
        word: ExpectedStreamWord;
        units: number[];
        firstMs: number;
        lastMs: number;
        usedInter1Fallback?: boolean;
      } | null = null;
      let latestChunkEndMs = 0;
      let silenceStartMs: number | null = null;
      const chunkSpeechIntervals: Array<{
        startMs: number;
        endMs: number;
        speech: boolean;
      }> = [];
      const backfilledInter1Tokens: TajweedFormerDecodedToken[] = [];
      let inter1BackfillWatermarkMs = 0;
      let activeInter1Dropout = false;
      let lastMergedTokens: TajweedFormerDecodedToken[] = [];
      let latestNextUnconsumedFirstMs: number | undefined;
      let latestLastUnconsumedEndMs: number | undefined;
      let latestUnconsumedCount = 0;
      let locked = false;
      let tailVerse: { surah: number; ayah: number } | null = null;
      let initialLockRef: WordRef | null = null;
      let lastMatchedRef: WordRef | null = null;
      let lastResolvedPageBounds: ActivePageWordBounds | null = null;
      let alignerState: StreamAlignerState = {
        cursor: 0,
        consumedTokens: 0,
        heldLocation: null,
      };

      const resolveActivePageBounds = (
        reference: WordRef | null,
      ): ActivePageWordBounds | null => {
        const candidate = adapterOptions.getActivePageWordBounds
          ? adapterOptions.getActivePageWordBounds(reference)
          : (adapterOptions.getActiveWordBounds?.() ?? null);
        if (candidate !== null) {
          if (reference === null || isWithinWordBounds(reference, candidate)) {
            lastResolvedPageBounds = candidate;
            return candidate;
          }
        }
        if (
          reference !== null &&
          lastResolvedPageBounds !== null &&
          isWithinWordBounds(reference, lastResolvedPageBounds)
        ) {
          return lastResolvedPageBounds;
        }
        if (
          reference !== null &&
          lastResolvedPageBounds !== null &&
          !isWithinWordBounds(reference, lastResolvedPageBounds)
        ) {
          lastResolvedPageBounds = null;
        }
        return null;
      };

      initDevLog({
        modelId: model.id,
        version: model.version,
        defaultContext: model.defaultContext,
        strictness,
        scope,
        maddCuts: parsedCalibration.maddCuts,
        lazimStatus: parsedCalibration.lazimStatus,
        siteThresholds: parsedCalibration.siteThresholds,
        qalqalahTau: parsedCalibration.qalqalahTau,
        qalqalahStatus: parsedCalibration.qalqalahStatus,
        geminationTau: parsedCalibration.geminationTau,
        geminationStatus: parsedCalibration.geminationStatus,
      });
      if (isDevTraceEnabled()) {
        startDevTraceSession({
          modelId: model.id ?? "tajweedformer-v4",
          version: model.version ?? null,
          defaultContext: model.defaultContext ?? null,
          strictness,
          scope,
        });
        void startDevAudioCapture();
      }

      const hasActiveMistakeAtLocation = (location: string): boolean => {
        for (const mistake of Array.from(activeMistakes.values())) {
          if (mistake.location === location) return true;
        }
        return false;
      };

      // Returns true when SDK speech flags show uninterrupted active sound across
      // `[fromMs, toMs]` (e.g. a 1.2s idgham-with-ghunna or ikhfa bridge) with
      // zero reported silent chunks. Returns false when speech flags are absent.
      const hasContinuousSpeechAcrossGap = (
        fromMs: number,
        toMs: number,
      ): boolean => {
        const span = toMs - fromMs;
        if (span <= 0 || chunkSpeechIntervals.length === 0) return false;
        let speechMs = 0;
        let silenceMs = 0;
        for (const interval of chunkSpeechIntervals) {
          const overlapStart = Math.max(fromMs, interval.startMs);
          const overlapEnd = Math.min(toMs, interval.endMs);
          if (overlapEnd <= overlapStart) continue;
          const dur = overlapEnd - overlapStart;
          if (interval.speech) speechMs += dur;
          else silenceMs += dur;
        }
        return speechMs >= Math.min(400, span * 0.4) && silenceMs === 0;
      };

      const measureSilenceAcrossGap = (
        fromMs: number,
        toMs: number,
      ): { silenceMs: number; observedMs: number } => {
        if (toMs <= fromMs || chunkSpeechIntervals.length === 0) {
          return { silenceMs: 0, observedMs: 0 };
        }
        let silenceMs = 0;
        let observedMs = 0;
        for (const interval of chunkSpeechIntervals) {
          const overlapStart = Math.max(fromMs, interval.startMs);
          const overlapEnd = Math.min(toMs, interval.endMs);
          if (overlapEnd <= overlapStart) continue;
          const dur = overlapEnd - overlapStart;
          observedMs += dur;
          if (!interval.speech) silenceMs += dur;
        }
        return { silenceMs, observedMs };
      };

      // Walks contiguous `speech: true` intervals starting at/after `fromMs` up to
      // the first reported silence or `limitMs`, so sustained madd holds (madd lazim /
      // madd aared / madd muttasil) are not clipped at `item.lastMs + 460`.
      const sustainedSpeechEndAfter = (
        fromMs: number,
        limitMs: number,
      ): number => {
        if (limitMs <= fromMs || chunkSpeechIntervals.length === 0) return fromMs;
        let speechEnd = fromMs;
        for (const interval of chunkSpeechIntervals) {
          if (interval.endMs <= fromMs) continue;
          if (interval.startMs >= limitMs) break;
          if (!interval.speech) {
            if (interval.startMs >= fromMs - 100) break;
            continue;
          }
          speechEnd = Math.max(speechEnd, Math.min(interval.endMs, limitMs));
        }
        return speechEnd;
      };

      const flushPendingJudgeQueue = (
        forceAll: boolean,
        flushOptions?: {
          retryBoundaryMs?: number;
          onlyActiveMistakeRetries?: boolean;
        },
      ) => {
        if (pendingJudgeQueue.length === 0) return;
        let idx = 0;
        while (idx < pendingJudgeQueue.length) {
          const item = pendingJudgeQueue[idx];
          const nextItem = pendingJudgeQueue[idx + 1];
          const isActiveMistakeRetry = hasActiveMistakeAtLocation(
            item.word.location,
          );
          if (flushOptions?.onlyActiveMistakeRetries && !isActiveMistakeRetry) {
            break;
          }
          // A long next word can still be spoken after the timeout but not yet
          // decoded. Require actual silence before scoring without that word,
          // except a self-correction retry on an active mistake flushes after
          // 900ms of silence so the underline clears promptly when pausing.
          const silenceAfterWordMs =
            silenceStartMs !== null
              ? latestChunkEndMs - Math.max(silenceStartMs, item.lastMs)
              : -1;
          const retryBoundaryReady =
            flushOptions?.retryBoundaryMs !== undefined &&
            isActiveMistakeRetry &&
            item.lastMs + 100 < flushOptions.retryBoundaryMs &&
            latestChunkEndMs >= item.lastMs + 120;
          const ready =
            forceAll ||
            retryBoundaryReady ||
            (nextItem !== undefined
              ? latestChunkEndMs >= nextItem.lastMs + 80
              : silenceStartMs !== null &&
                ((isActiveMistakeRetry &&
                  silenceAfterWordMs >= RETRY_SILENCE_FLUSH_MS) ||
                  (latestChunkEndMs - item.lastMs >=
                    JUDGE_NEXT_WORD_TIMEOUT_MS &&
                    silenceAfterWordMs >= WAQF_PAUSE_MS)));
          if (!ready) break;

          // Only treat trailing unconsumed tokens as an active in-flight next word
          // when >= 2 tokens exist AND the reciter is still actively speaking near
          // `latestChunkEndMs` (< 1000ms ago). A single stray breath/sukun token
          // emitted right after a waqf stop (e.g. `شَطۡرَهُۥۗ`) followed by 3s of
          // silence must NOT suppress `pausedAfter` or clip the waqf tail.
          const hasActiveInFlightNextWord =
            !forceAll &&
            !retryBoundaryReady &&
            latestUnconsumedCount >= 2 &&
            latestNextUnconsumedFirstMs !== undefined &&
            latestNextUnconsumedFirstMs > item.lastMs - 40 &&
            latestLastUnconsumedEndMs !== undefined &&
            latestChunkEndMs - latestLastUnconsumedEndMs < 1000;
          const unconsumedBoundaryMs = hasActiveInFlightNextWord
            ? latestNextUnconsumedFirstMs
            : undefined;
          const gapToNextMs =
            retryBoundaryReady && flushOptions?.retryBoundaryMs !== undefined
              ? Math.max(0, flushOptions.retryBoundaryMs - item.lastMs)
              : nextItem !== undefined
                ? nextItem.firstMs - item.lastMs
                : unconsumedBoundaryMs !== undefined
                  ? Math.max(0, unconsumedBoundaryMs - item.lastMs)
                  : JUDGE_NEXT_WORD_TIMEOUT_MS;
          // Only force hard `pausedAfter` (which bans `wasl` forms) when the
          // reciter genuinely stopped (`>= 1800ms` gap, or `>= 1050ms` of
          // confirmed SDK silence, or end of take). Across `500–1800ms`
          // connected bridges (e.g. tartil mushaddadah/idgham ghunna on
          // `يَٰٓأَيُّهَا ٱلنَّاسُ` or `بِسُورَةٖ مِّن`), keep `maybePausedAfter = true`
          // so `wasl` and `waqf` compete fairly on acoustic log-likelihood.
          const cannotPauseAfter =
            item.refWord.stoppableAfter === false && nextItem !== undefined;
          const gapSilence =
            nextItem !== undefined
              ? measureSilenceAcrossGap(item.lastMs, nextItem.firstMs)
              : null;
          const gapForcesWaqf =
            nextItem !== undefined
              ? gapToNextMs >= HARD_WAQF_PAUSE_MS ||
                (gapSilence !== null && gapSilence.observedMs > 0
                  ? gapSilence.silenceMs >= WAQF_PAUSE_MS
                  : gapToNextMs >= WAQF_PAUSE_MS)
              : gapToNextMs >= WAQF_PAUSE_MS;
          const pausedAfter =
            !cannotPauseAfter &&
            (gapForcesWaqf ||
              retryBoundaryReady ||
              (nextItem === undefined &&
                unconsumedBoundaryMs === undefined &&
                (item.matchedWaqfForm ||
                  forceAll ||
                  (isActiveMistakeRetry &&
                    silenceAfterWordMs >= RETRY_SILENCE_FLUSH_MS))));
          // At an ayah end, even a brief stop (`>= 180ms`, e.g. 240–480ms on short
          // surahs like Al-Ikhlas/Al-Falaq) lets legal `waqf` forms compete with
          // cross-ayah `wasl` on acoustic log-likelihood. Mid-ayah stoppable words
          // allow competition at `>= 300ms` with a stronger acoustic margin below
          // `500ms` so connected hesitations never falsely flip to waqf.
          const isAyahEnd =
            (item.refWord.forms?.some((f) => f.crossAyah === true) ?? false) ||
            (nextItem !== undefined &&
              (nextItem.word.surah !== item.word.surah ||
                nextItem.word.ayah !== item.word.ayah));
          const maybeWaqfThresholdMs = isAyahEnd
            ? AYAH_END_MAYBE_WAQF_PAUSE_MS
            : MID_AYAH_MAYBE_WAQF_PAUSE_MS;
          const maybePausedAfter =
            !cannotPauseAfter &&
            !pausedAfter &&
            gapToNextMs >= maybeWaqfThresholdMs;
          const waqfAcousticMargin =
            maybePausedAfter && !isAyahEnd && gapToNextMs < MAYBE_WAQF_PAUSE_MS
              ? BRIEF_MID_AYAH_WAQF_MARGIN
              : undefined;
          const usePrev =
            prevJudgedWord !== null &&
            !prevJudgedWord.usedInter1Fallback &&
            !item.usedInter1Fallback &&
            expectedWords.indexOf(prevJudgedWord.word) + 1 ===
              expectedWords.indexOf(item.word) &&
            prevJudgedWord.units.length <= 18 &&
            item.firstMs - prevJudgedWord.lastMs <= 950 &&
            item.lastMs - prevJudgedWord.firstMs <= 4200;
          const useNext =
            nextItem !== undefined &&
            !nextItem.usedInter1Fallback &&
            !item.usedInter1Fallback &&
            !pausedAfter &&
            !retryBoundaryReady &&
            expectedWords.indexOf(item.word) + 1 ===
              expectedWords.indexOf(nextItem.word) &&
            nextItem.refWord.units.length <= 18 &&
            nextItem.lastMs - item.firstMs <= 4800;

          if (strictness !== "easy") {
            // Generous leading & trailing padding ensures held initial consonants
            // (نّ / مّ / قُل) and final consonants after madd aared (مُّسْتَقِيمٍ /
            // رَّحِيمٌ / لَرَءُوفٌ) are never clipped off in CTC or Viterbi.
            // When `useNext` is false, clamp BOTH `ctxEndMs` and `timingEnd` strictly
            // before the next word (matched or still-aligning) so audio never bleeds
            // into the next word's opening syllable.
            const isPostSilenceStart =
              !usePrev &&
              prevJudgedWord !== null &&
              item.firstMs - prevJudgedWord.lastMs >= WAQF_PAUSE_MS;
            const postSilenceSpeechStartMs = isPostSilenceStart
              ? findSpeechRunStartMs(chunkSpeechIntervals, item.firstMs)
              : null;
            const noPrevDesiredStartMs =
              postSilenceSpeechStartMs !== null &&
              prevJudgedWord !== null &&
              postSilenceSpeechStartMs > prevJudgedWord.lastMs
                ? Math.min(
                    item.firstMs - 360,
                    Math.max(item.firstMs - 960, postSilenceSpeechStartMs - 40),
                  )
                : item.firstMs - 360;
            const ctxStartMs = usePrev
              ? Math.max(0, prevJudgedWord!.firstMs - 160)
              : Math.max(
                  0,
                  noPrevDesiredStartMs,
                  Math.min(prevJudgedWord?.lastMs ?? 0, item.firstMs),
                );
            // Earliest trusted acoustic onset of the following word, decoupled
            // from `useNext` and from active-recency pause heuristics. Used to:
            // (1) clamp target audio strictly before the next word even at flush
            //     or after ayah-end silence (fixes `2:17:16 لَّا` absorbing
            //     `2:17:17 يُبۡصِرُونَ`), and
            // (2) extend connected word-final cross-word ghunna/ikhfa/idgham
            //     windows up to the next word's onset when `useNext === false`
            //     (fixes `54:10:4 مَغۡلُوبٞ`).
            const hasCorroboratedUnconsumedNext =
              !retryBoundaryReady &&
              latestUnconsumedCount >= 2 &&
              latestNextUnconsumedFirstMs !== undefined &&
              latestNextUnconsumedFirstMs > item.lastMs - 40;
            const trustedNextOnsetMs =
              retryBoundaryReady && flushOptions?.retryBoundaryMs !== undefined
                ? flushOptions.retryBoundaryMs
                : nextItem !== undefined
                  ? nextItem.firstMs
                  : hasCorroboratedUnconsumedNext
                    ? latestNextUnconsumedFirstMs
                    : undefined;
            const nextBoundaryMs =
              retryBoundaryReady && flushOptions?.retryBoundaryMs !== undefined
                ? flushOptions.retryBoundaryMs - 40
                : nextItem !== undefined
                  ? nextItem.firstMs - 40
                  : hasCorroboratedUnconsumedNext &&
                      latestNextUnconsumedFirstMs !== undefined
                    ? latestNextUnconsumedFirstMs - 20
                    : undefined;
            const lastRefUnit = item.refWord.units[item.refWord.units.length - 1];
            const prevRefUnit =
              item.refWord.units.length >= 2
                ? item.refWord.units[item.refWord.units.length - 2]
                : undefined;
            const lastRefFlag =
              item.refWord.flags?.[item.refWord.units.length - 1];
            const hasWordEndCrossWordGhunna =
              lastRefFlag?.ghunna === 3 || lastRefFlag?.ghunna === 4;
            const isMaddAaredTail =
              (pausedAfter || maybePausedAfter || item.matchedWaqfForm) &&
              prevRefUnit !== undefined &&
              (prevRefUnit === 34 || prevRefUnit === 35 || prevRefUnit === 36) &&
              lastRefUnit >= 2 &&
              lastRefUnit <= 29;
            // Exclude bare trailing `fixed2` long vowels (`34/35/36`) so a
            // short word like `لَّا` never stretches 4s into the next word;
            // preserve sustained tails for non-stoppable groups, multi-count
            // madds (`lazim`/`muttasil`/`free`), waqf Madd Aared, and word-final
            // nasals/ghunna.
            const hasSustainedMaddTail =
              cannotPauseAfter ||
              isMaddAaredTail ||
              lastRefUnit === 25 ||
              lastRefUnit === 26 ||
              lastRefUnit === 30 ||
              (lastRefFlag?.ghunna !== undefined && lastRefFlag.ghunna > 0) ||
              (item.refWord.madd?.some(
                (m) =>
                  m.maddClass === "lazim" ||
                  m.maddClass === "muttasil" ||
                  m.maddClass === "free",
              ) ??
                false);
            const sustainedTailLimit = Math.min(
              nextBoundaryMs ?? item.lastMs + 4000,
              item.lastMs + 4000,
            );
            const sustainedTailEnd = cannotPauseAfter
              ? sustainedTailLimit
              : !pausedAfter &&
                  hasWordEndCrossWordGhunna &&
                  nextBoundaryMs !== undefined
                ? Math.min(nextBoundaryMs, item.lastMs + 2000)
                : hasSustainedMaddTail
                  ? (() => {
                      const speechEnd = sustainedSpeechEndAfter(
                        item.lastMs,
                        sustainedTailLimit,
                      );
                      return speechEnd > item.lastMs
                        ? Math.min(speechEnd + 240, sustainedTailLimit)
                        : item.lastMs + 460;
                    })()
                  : item.lastMs + 460;
            const rawNoNextEnd = Math.max(
              item.firstMs + 220,
              item.lastMs + 460,
              sustainedTailEnd,
            );
            const clampedNoNextEnd =
              nextBoundaryMs !== undefined
                ? Math.min(
                    rawNoNextEnd,
                    Math.max(item.lastMs + 60, nextBoundaryMs),
                  )
                : rawNoNextEnd;
            const ctxEndMs = useNext
              ? Math.max(item.lastMs + 160, nextItem!.lastMs + 160)
              : clampedNoNextEnd;
            const timingEnd = useNext
              ? Math.max(ctxEndMs, item.lastMs + 460)
              : ctxEndMs;
            // Qalqalah needs 14 frames (280ms) after the consonant release; allow
            // `attr_qalqalah` to see past `timingEnd` so word-final waqf stops
            // retain the full `[e+2, e+14)` window without feeding extra audio into CTC.
            const qalqalahEnd = Math.max(timingEnd + 320, item.lastMs + 760);
            // Connected word-final ikhfa/idgham (`kind 3/4`) spans up to the
            // trusted next-word onset even when `useNext === false` or a quiet
            // mid-ikhfa chunk reported `speech: false`.
            const ghunnaEnd =
              !useNext &&
              !pausedAfter &&
              hasWordEndCrossWordGhunna &&
              trustedNextOnsetMs !== undefined
                ? Math.max(timingEnd, trustedNextOnsetMs + 60)
                : timingEnd;

            const logProbs = sliceHeadWindow(
              headStore,
              "log_probs",
              ctxStartMs,
              ctxEndMs,
            );
            const inter1LogProbs = sliceHeadWindow(
              headStore,
              "inter1_log_probs",
              ctxStartMs,
              ctxEndMs,
            );
            const timingLogProbs = sliceHeadWindow(
              headStore,
              "timing_log_probs",
              ctxStartMs,
              timingEnd,
            );
            const gemHead = sliceHeadWindow(
              headStore,
              "gem",
              ctxStartMs,
              timingEnd,
            );
            const qalqalahHead = sliceHeadWindow(
              headStore,
              "attr_qalqalah",
              ctxStartMs,
              qalqalahEnd,
            );
            const ghunnaHead = sliceHeadWindow(
              headStore,
              "attr_ghunna",
              ctxStartMs,
              ghunnaEnd,
            );

            const evaluatedSites = new Set<string>();
            const itemStreamKey = referenceStreamKey(
              item.word.surah,
              item.word.ayah,
              item.word.wordIndex,
            );
            const findings = evaluateCalibratedWord({
              surah: item.word.surah,
              ayah: item.word.ayah,
              index: item.word.wordIndex,
              furqanRef: item.word.ref,
              mistakeIdSubTag: groupedSubWordTags.get(itemStreamKey),
              refUnits: item.refWord.units,
              prevUnits: usePrev ? prevJudgedWord!.units : undefined,
              nextUnits: useNext ? nextItem!.refWord.units : undefined,
              uthmaniText: lookupDomUthmaniWord(item.word.location),
              flags: item.refWord.flags,
              madd: item.refWord.madd,
              forms: item.refWord.forms,
              pausedAfter,
              matchedWaqfForm: item.matchedWaqfFormExactly,
              maybePausedAfter,
              waqfAcousticMargin,
              isEndOfTake: forceAll,
              stoppableAfter: item.refWord.stoppableAfter,
              nextWordOnsetMs: trustedNextOnsetMs,
              logProbsDropout: item.usedInter1Fallback,
              strictness,
              calibration: parsedCalibration,
              logProbs,
              inter1LogProbs,
              timingLogProbs,
              gemHead,
              qalqalahHead,
              ghunnaHead,
              runningShortVowelSpans,
              tokenName: tokenNameFn,
              sessionTag,
              onEvaluatedSite: (suffix) => evaluatedSites.add(suffix),
              onDiagnostic: IS_DEV
                ? (diag) => {
                    const payload = {
                      ...diag,
                      wordMs: [item.firstMs, item.lastMs],
                      ctxMs: [ctxStartMs, ctxEndMs],
                      usedPrevNext: [usePrev, useNext],
                      pausedAfter,
                      maybePausedAfter,
                      gapToNextMs,
                      gapSource: retryBoundaryReady
                        ? "retry_boundary"
                        : nextItem
                          ? "matched"
                          : unconsumedBoundaryMs !== undefined
                            ? "unconsumed"
                            : "timeout",
                      nextWordMs: nextItem
                        ? [nextItem.firstMs, nextItem.lastMs]
                        : null,
                      matchedWaqfForm: item.matchedWaqfForm,
                      matchedWaqfFormExactly: item.matchedWaqfFormExactly,
                      silenceStartMs,
                      latestChunkEndMs,
                      forceAll,
                    };
                    pushDevLog("judge", payload);
                    recordDevTraceEvent("judge", payload);
                  }
                : undefined,
            });
            resolveMistakesAtLocation(
              item.word.location,
              (mistake) =>
                Array.from(evaluatedSites).some((suffix) =>
                  mistake.id.endsWith(`:${suffix}`),
                ) && !findings.some((finding) => finding.id === mistake.id),
            );
            for (const finding of findings) {
              emitCheckerConfirm(finding);
            }
          }
          prevJudgedWord = {
            word: item.word,
            units: item.refWord.units,
            firstMs: item.firstMs,
            lastMs: item.lastMs,
            usedInter1Fallback: item.usedInter1Fallback,
          };
          idx += 1;
        }
        if (idx > 0) pendingJudgeQueue.splice(0, idx);
      };

      const ensureLookaheadLoaded = async () => {
        // Keep at least 2 full ayahs buffered ahead of the cursor for seamless rollover
        while (tailVerse && expectedWords.length - alignerState.cursor < 24) {
          const next = nextVerseRef(tailVerse.surah, tailVerse.ayah);
          if (!next) break;
          tailVerse = next;
          await appendVerseWords(
            next.surah,
            next.ayah,
            0,
            expectedWords,
            refWordByStreamKey,
            groupedSubWordTags,
          );
        }
      };

      const emitCheckerConfirm = (mistake: ActiveMistake) => {
        activeMistakes.set(mistake.id, mistake);
        callbacks.onChecker({
          id: mistake.id,
          state: "confirmed",
          errorClass: mistake.errorClass,
          location: mistake.ref,
          expected: mistake.expected,
          confidence: mistake.confidence,
          severity: mistake.severity,
          detail: mistake.detail,
        });
      };

      const emitRecallCheckerConfirm = (mistake: ActiveMistake) => {
        recallMistakeIds.add(mistake.id);
        emitCheckerConfirm(mistake);
      };

      const resolveMistakesAtLocation = (
        location: string,
        shouldResolve: (mistake: ActiveMistake) => boolean,
      ) => {
        for (const [id, mistake] of Array.from(activeMistakes.entries())) {
          if (mistake.location !== location || !shouldResolve(mistake))
            continue;
          activeMistakes.delete(id);
          recallMistakeIds.delete(id);
          const update: RawCheckerUpdate = {
            id,
            state: "resolved",
            errorClass: mistake.errorClass,
            location: mistake.ref,
            confidence: mistake.confidence,
            severity: mistake.severity,
            detail: mistake.detail,
          };
          callbacks.onChecker(update);
        }
      };

      const consumerPromise = (async () => {
        try {
          for await (const chunk of session.chunks) {
            if (cancelled || options.signal?.aborted) break;
            recordChunkHeads(headStore, chunk);
            if (IS_DEV) {
              pushDevLog("speech_chunk", {
                startMs: chunk.startMs ?? null,
                endMs: chunk.endMs ?? null,
                speech: chunk.speech ?? null,
              });
            }
            if (
              typeof chunk.endMs === "number" &&
              chunk.endMs > latestChunkEndMs
            ) {
              if (typeof chunk.speech === "boolean") {
                chunkSpeechIntervals.push({
                  startMs: chunk.startMs ?? latestChunkEndMs,
                  endMs: chunk.endMs,
                  speech: chunk.speech,
                });
                if (chunkSpeechIntervals.length > 120) {
                  chunkSpeechIntervals.splice(
                    0,
                    chunkSpeechIntervals.length - 120,
                  );
                }
              }
              silenceStartMs =
                chunk.speech === false
                  ? (silenceStartMs ?? chunk.startMs ?? latestChunkEndMs)
                  : null;
              latestChunkEndMs = chunk.endMs;
            }
            const rawTokens = chunk.decoded?.tokens ?? [];
            const { tokens: lpTokens, settledCount: lpSettled } =
              stripNonUnitTokens(
                rawTokens,
                chunk.decoded?.settled,
                chunk.endMs,
                chunk.decoded?.isFinal,
                blankId,
                wordBarId,
              );

            // Detect confirmed streaming `log_probs` blank-dropouts (e.g. after
            // an ayah silence) where `chunk.speech === true` and `inter1_log_probs`
            // is cleanly decoding phonemes while `log_probs` outputs all blanks.
            if (chunk.speech === false) {
              activeInter1Dropout = false;
            }
            if (locked && latestChunkEndMs > 0 && headStore.has("inter1_log_probs")) {
              const appendBackfilled = (
                candidates: readonly TajweedFormerDecodedToken[],
              ) => {
                for (const tok of candidates) {
                  const prev =
                    backfilledInter1Tokens[backfilledInter1Tokens.length - 1];
                  if (
                    prev &&
                    prev.id === tok.id &&
                    prev.lastMs !== undefined &&
                    tok.firstMs !== undefined &&
                    tok.firstMs - prev.lastMs <= INTER1_FALLBACK_COALESCE_MS
                  ) {
                    prev.lastMs = tok.lastMs ?? prev.lastMs;
                    if (
                      typeof tok.confidence === "number" &&
                      (typeof prev.confidence !== "number" ||
                        tok.confidence > prev.confidence)
                    ) {
                      prev.confidence = tok.confidence;
                      prev.peakMs = tok.peakMs ?? prev.peakMs;
                    }
                  } else {
                    backfilledInter1Tokens.push(tok);
                  }
                }
              };

              const lastConsumedTok =
                alignerState.consumedTokens > 0
                  ? lastMergedTokens[alignerState.consumedTokens - 1]
                  : undefined;
              const minSafeMs = Math.max(
                inter1BackfillWatermarkMs,
                lastConsumedTok?.lastMs !== undefined
                  ? lastConsumedTok.lastMs + 120
                  : 0,
              );
              const wakeIdx = lpTokens.findIndex(
                (tok) => tok.firstMs !== undefined && tok.firstMs > minSafeMs,
              );

              if (wakeIdx >= 0) {
                const wakeLp = lpTokens[wakeIdx];
                const wakeFirstMs = wakeLp.firstMs!;
                const prevLpLastMs =
                  wakeIdx > 0 ? (lpTokens[wakeIdx - 1].lastMs ?? 0) : 0;
                const speechRunStart = findSpeechRunStartMs(
                  chunkSpeechIntervals,
                  wakeFirstMs,
                );
                if (speechRunStart !== null) {
                  const winStart = Math.max(
                    minSafeMs,
                    prevLpLastMs > 0
                      ? prevLpLastMs + INTER1_FALLBACK_POST_LP_MARGIN_MS
                      : 0,
                    speechRunStart,
                  );
                  const winEnd = wakeFirstMs - INTER1_FALLBACK_PRE_WAKE_MARGIN_MS;
                  if (winEnd - winStart >= INTER1_FALLBACK_MIN_WAKE_GAP_MS) {
                    const lpSlice = sliceHeadWindow(
                      headStore,
                      "log_probs",
                      winStart,
                      winEnd,
                    );
                    const lpHeadBlank =
                      !lpSlice ||
                      decodeInter1FallbackTokens(lpSlice, blankId, wordBarId)
                        .length === 0;
                    const i1Slice = lpHeadBlank
                      ? sliceHeadWindow(
                          headStore,
                          "inter1_log_probs",
                          winStart,
                          winEnd,
                        )
                      : null;
                    if (i1Slice) {
                      const decoded = decodeInter1FallbackTokens(
                        i1Slice,
                        blankId,
                        wordBarId,
                        tokenNameFn,
                      );
                      while (decoded.length > 0) {
                        const tail = decoded[decoded.length - 1];
                        const tailEnd = tail.lastMs ?? tail.firstMs ?? 0;
                        if (
                          tail.id === wakeLp.id &&
                          wakeFirstMs - tailEnd <= INTER1_FALLBACK_SEAM_DEDUP_MS
                        ) {
                          decoded.pop();
                        } else {
                          break;
                        }
                      }
                      if (hasInter1DropoutSignal(decoded, activeInter1Dropout)) {
                        appendBackfilled(decoded);
                      }
                    }
                  }
                }
                const lastLpEnd =
                  lpTokens[lpTokens.length - 1]?.lastMs ??
                  lpTokens[lpTokens.length - 1]?.firstMs ??
                  wakeFirstMs;
                inter1BackfillWatermarkMs = Math.max(
                  inter1BackfillWatermarkMs,
                  lastLpEnd,
                );
                activeInter1Dropout = false;
              } else if (chunk.speech === true) {
                const lastLpLastMs =
                  lpTokens.length > 0
                    ? (lpTokens[lpTokens.length - 1].lastMs ?? 0)
                    : 0;
                const speechRunStart = findSpeechRunStartMs(
                  chunkSpeechIntervals,
                  latestChunkEndMs,
                );
                if (speechRunStart !== null) {
                  const winStart = Math.max(
                    minSafeMs,
                    lastLpLastMs > 0
                      ? lastLpLastMs + INTER1_FALLBACK_POST_LP_MARGIN_MS
                      : 0,
                    speechRunStart,
                  );
                  const winEnd = latestChunkEndMs - INTER1_FALLBACK_LIVE_LAG_MS;
                  const minGap = activeInter1Dropout
                    ? INTER1_FALLBACK_MIN_WAKE_GAP_MS
                    : INTER1_FALLBACK_MIN_LIVE_GAP_MS;
                  if (winEnd - winStart >= minGap) {
                    const lpSlice = sliceHeadWindow(
                      headStore,
                      "log_probs",
                      winStart,
                      winEnd,
                    );
                    const lpHeadBlank =
                      !lpSlice ||
                      decodeInter1FallbackTokens(lpSlice, blankId, wordBarId)
                        .length === 0;
                    const i1Slice = lpHeadBlank
                      ? sliceHeadWindow(
                          headStore,
                          "inter1_log_probs",
                          winStart,
                          winEnd,
                        )
                      : null;
                    if (i1Slice) {
                      const decoded = decodeInter1FallbackTokens(
                        i1Slice,
                        blankId,
                        wordBarId,
                        tokenNameFn,
                      );
                      if (hasInter1DropoutSignal(decoded, activeInter1Dropout)) {
                        appendBackfilled(decoded);
                        inter1BackfillWatermarkMs = winEnd;
                        activeInter1Dropout = true;
                      }
                    }
                  }
                }
              }
            }

            let tokens = lpTokens;
            let settledCount = lpSettled;
            if (backfilledInter1Tokens.length > 0) {
              const tagged = [
                ...lpTokens.map((tok, idx) => ({
                  tok,
                  settled: idx < lpSettled,
                  rank: 1,
                })),
                ...backfilledInter1Tokens.map((tok) => ({
                  tok,
                  settled: true,
                  rank: 0,
                })),
              ];
              tagged.sort(
                (a, b) =>
                  (a.tok.firstMs ?? 0) - (b.tok.firstMs ?? 0) ||
                  a.rank - b.rank,
              );
              tokens = tagged.map((entry) => entry.tok);
              if (chunk.decoded?.isFinal === true) {
                settledCount = tokens.length;
              } else {
                let prefix = 0;
                while (prefix < tagged.length && tagged[prefix].settled) {
                  prefix += 1;
                }
                settledCount = prefix;
              }
            }
            lastMergedTokens = tokens;

            if (tokens.length === 0) {
              flushPendingJudgeQueue(chunk.decoded?.isFinal === true);
              continue;
            }
            if (chunk.speech !== false) {
              options.onLevel?.(-28);
            } else {
              options.onLevel?.(-58);
            }

            // Phase 1: Acquire lock patiently (in free mode ALWAYS check the
            // full-Quran index alongside the open page so mutashabihat wait for
            // their distinguishing word; once locked, stay anchored sequentially
            // to the locked page/passage).
            if (!locked) {
              const effectiveBounds =
                options.pageBounds ??
                (options.passage
                  ? {
                      first: {
                        surah: options.passage.surah,
                        ayah: options.passage.fromAyah,
                        word: 1,
                      },
                      last: {
                        surah: options.passage.surah,
                        ayah: options.passage.toAyah,
                        word: 999,
                      },
                    }
                  : null);
              const visible = await getVisibleVerses(effectiveBounds);
              const bounds =
                effectiveBounds ?? adapterOptions.getActiveWordBounds?.() ?? null;
              const effectiveSettled =
                chunk.decoded?.isFinal === true ? tokens.length : settledCount;
              const index = scope === "free" ? await loadFullIndex() : null;
              const lock = lockTajweedFormerPosition({
                tokens,
                settledCount: effectiveSettled,
                visibleVerses: visible,
                bounds,
                scope,
                index,
              });

              if (
                lock.state === "locked" &&
                lock.surah !== null &&
                lock.ayah !== null
              ) {
                locked = true;
                inter1BackfillWatermarkMs = Math.max(
                  inter1BackfillWatermarkMs,
                  tokens[tokens.length - 1]?.lastMs ?? latestChunkEndMs,
                );
                tailVerse = { surah: lock.surah, ayah: lock.ayah };
                // Resolve exact word offset on the locked verse so mid-verse
                // locks (e.g. `3:24 قَالُواْ...` or `2:79 فَوَيۡلٞ...`) start at
                // the exact spoken word rather than word 0.
                const lockedRefVerse = await loadReferenceVerse(
                  lock.surah,
                  lock.ayah,
                );
                const resolvedStartWordIndex =
                  lockedRefVerse.words.length > 0
                    ? scoreVerseAlignment(tokens, lockedRefVerse).startWordIndex
                    : lock.startWordIndex;
                const rewindVerses: Array<{ surah: number; ayah: number }> = [];
                let previous = previousVerseRef(lock.surah, lock.ayah);
                while (previous && rewindVerses.length < 2) {
                  rewindVerses.push(previous);
                  previous = previousVerseRef(previous.surah, previous.ayah);
                }
                for (const verse of rewindVerses.reverse()) {
                  await appendVerseWords(
                    verse.surah,
                    verse.ayah,
                    0,
                    expectedWords,
                    refWordByStreamKey,
                    groupedSubWordTags,
                  );
                }
                await appendVerseWords(
                  lock.surah,
                  lock.ayah,
                  0,
                  expectedWords,
                  refWordByStreamKey,
                  groupedSubWordTags,
                );
                const startCursor = expectedWords.findIndex(
                  (word) =>
                    word.surah === lock.surah &&
                    word.ayah === lock.ayah &&
                    word.wordIndex === resolvedStartWordIndex,
                );
                alignerState.cursor = startCursor >= 0 ? startCursor : 0;
                await ensureLookaheadLoaded();
                if (expectedWords.length > 0) {
                  const first = expectedWords[alignerState.cursor];
                  initialLockRef = first.ref;
                  recordDevTraceEvent("lock", {
                    location: first.location,
                    cursor: alignerState.cursor,
                    tokenCount: tokens.length,
                    settledCount: effectiveSettled,
                  });
                  callbacks.onPosition({
                    state: "locked",
                    word: first.ref,
                    spanStart: first.ref,
                    skipGapDetection: true,
                  });
                }
              } else if (lock.state === "ambiguous" && lock.alternatives[0]) {
                const alt = lock.alternatives[0];
                const altRef = mapTajweedFormerWordToFurqanRef({
                  surah: alt.surah,
                  ayah: alt.ayah,
                  index: alt.startWordIndex,
                });
                callbacks.onPosition({
                  state: "ambiguous",
                  word: altRef,
                  spanStart: altRef,
                });
                continue;
              } else {
                continue;
              }
            }

            // Phase 2: Stream-align newly spoken unit tokens against expectedWords
            await ensureLookaheadLoaded();
            let activePageBounds = resolveActivePageBounds(
              lastMatchedRef ?? initialLockRef,
            );
            const rewindEligibleLocations = new Set(
              expectedWords
                .filter(
                  (word) =>
                    rewindHistoryLocations.has(word.location) &&
                    isWithinWordBounds(word.ref, activePageBounds),
                )
                .map((word) => word.location),
            );
            const heldLocationBeforeStep = alignerState.heldLocation;
            const alignmentResult = stepLockedWordAlignment(
              alignerState,
              expectedWords,
              tokens,
              strictness,
              settledCount,
              IS_DEV,
              rewindEligibleLocations,
              {
                nowMs: chunk.endMs,
                isSilence: chunk.speech === false,
                silenceStartMs,
                hasContinuousSpeech: hasContinuousSpeechAcrossGap,
              },
              activePageBounds,
            );
            alignerState = alignmentResult.nextState;
            const { events } = alignmentResult;
            if (IS_DEV && alignmentResult.diagnostic) {
              const serializedBounds = activePageBounds
                ? {
                    first: formatWordLocation(activePageBounds.first),
                    last: formatWordLocation(activePageBounds.last),
                  }
                : null;
              pushDevLog("alignment_step", {
                chunk: {
                  startMs: chunk.startMs ?? null,
                  endMs: chunk.endMs ?? null,
                  speech: chunk.speech ?? null,
                  isFinal: chunk.decoded?.isFinal ?? false,
                },
                activePageBounds: serializedBounds,
                rewindEligibleCount: rewindEligibleLocations.size,
                rawSettled: chunk.decoded?.settled ?? null,
                filteredSettled: settledCount,
                raw: summarizeDevTokens(
                  rawTokens,
                  chunk.decoded?.settled ?? rawTokens.length,
                ),
                filtered: summarizeDevTokens(
                  tokens,
                  alignmentResult.diagnostic.stateBefore.consumedTokens,
                ),
                alignment: alignmentResult.diagnostic,
              });
              recordDevTraceChunk({
                startMs: chunk.startMs ?? null,
                endMs: chunk.endMs ?? null,
                speech: chunk.speech ?? null,
                isFinal: chunk.decoded?.isFinal === true,
                tokens,
                settledCount,
                activePageBounds: serializedBounds,
                diagnostic: alignmentResult.diagnostic,
              });
            }
            const unconsumedSlice = tokens.slice(alignerState.consumedTokens);
            latestUnconsumedCount = unconsumedSlice.length;
            latestNextUnconsumedFirstMs = unconsumedSlice[0]?.firstMs;
            latestLastUnconsumedEndMs =
              unconsumedSlice.length > 0
                ? unconsumedSlice[unconsumedSlice.length - 1].lastMs
                : undefined;

            const firstRetryEvent = events.find(
              (event): event is Extract<typeof event, { type: "retry" }> =>
                event.type === "retry",
            );
            if (firstRetryEvent) {
              // Judge every complete forward pair that already has valid context,
              // plus any completed active-mistake retry already queued before this
              // repeat started, then discard only the unresolved forward tail.
              flushPendingJudgeQueue(false);
              flushPendingJudgeQueue(false, {
                retryBoundaryMs: firstRetryEvent.aligned.firstMs,
                onlyActiveMistakeRetries: true,
              });
              pendingJudgeQueue.splice(0);
              prevJudgedWord = null;
            }

            for (const ev of events) {
              if (IS_DEV) {
                pushDevLog("align", {
                  type: ev.type,
                  location: ev.word.location,
                  word: lookupDomUthmaniWord(ev.word.location),
                  cursor: alignerState.cursor,
                  similarity:
                    ev.type === "match" || ev.type === "retry"
                      ? Math.round(ev.aligned.similarity * 100) / 100
                      : undefined,
                });
              }
              if (
                (ev.type === "omitted" ||
                  ev.type === "wrong" ||
                  ev.type === "skipped_passage") &&
                isWithinWordBounds(ev.word.ref, activePageBounds)
              ) {
                // A confirmed current-page recall error is exposed attempt
                // history even when the cursor advances past it. Keep it
                // eligible for a later clean rewind without opening hidden or
                // prior-page reference words.
                rewindHistoryLocations.add(ev.word.location);
              }
              if (ev.type === "match" || ev.type === "retry") {
                const { word, aligned } = ev;
                if (aligned.acousticEvidence !== "uncertain") {
                  lastMatchedRef = word.ref;
                  if (!isWithinWordBounds(word.ref, activePageBounds)) {
                    activePageBounds = resolveActivePageBounds(lastMatchedRef);
                  }
                }
                const unverifiedWords =
                  ev.type === "match"
                    ? (ev.unverifiedBeforeWords ??
                      (ev.unverifiedBefore ? [ev.unverifiedBefore] : []))
                    : [];
                for (const unverifiedWord of unverifiedWords) {
                  if (!isWithinWordBounds(unverifiedWord.ref, activePageBounds)) {
                    continue;
                  }
                  const location = unverifiedWord.location;
                  rewindHistoryLocations.add(location);
                  if (heldLocationBeforeStep === location) {
                    // Withdraw the word-level hold now that sequential evidence
                    // explains the gap. Older confirmed findings still need a retry.
                    resolveMistakesAtLocation(
                      location,
                      (mistake) =>
                        mistake.errorClass === "wrong_word" &&
                        recallMistakeIds.has(mistake.id),
                    );
                  }
                }

                // Omit Tilawa-calibrated `cost`/`per` so RevealGate's Tilawa
                // acousticSpike heuristic never synthesizes duplicate false
                // `wrong_word` errors; TajweedFormer judges via `onChecker`.
                callbacks.onPosition({
                  state: "locked",
                  word: word.ref,
                  spanStart: word.ref,
                  deferPronunciationResolution: true,
                  skipGapDetection: true,
                  ...(ev.type === "match" && ev.forwardRecovery
                    ? { clearBlockedOnForwardRecovery: true }
                    : {}),
                });
                rewindHistoryLocations.add(word.location);

                // Decoded matching resolves only aligner recall findings. A judge
                // may also classify a consonant site as `wrong_word`; that finding
                // stays active until the same acoustic site is evaluated cleanly.
                resolveMistakesAtLocation(word.location, (mistake) =>
                  recallMistakeIds.has(mistake.id),
                );

                // Queue for calibrated pronunciation & Tajweed evaluation once audio settles
                const refWord = refWordByStreamKey.get(
                  referenceStreamKey(word.surah, word.ayah, word.wordIndex),
                );
                if (
                  refWord &&
                  strictness !== "easy" &&
                  aligned.acousticEvidence !== "uncertain"
                ) {
                  const usedInter1Fallback = backfilledInter1Tokens.some(
                    (bt) => {
                      const btStart = bt.firstMs ?? 0;
                      const btEnd = bt.lastMs ?? btStart;
                      return (
                        btEnd >= aligned.firstMs - 40 &&
                        btStart <= aligned.lastMs + 40
                      );
                    },
                  );
                  const entry: QueuedJudgeWord = {
                    word,
                    firstMs: aligned.firstMs,
                    lastMs: aligned.lastMs,
                    matchedWaqfForm: Boolean(aligned.matchedWaqfForm),
                    matchedWaqfFormExactly:
                      aligned.matchedWaqfForm === true &&
                      aligned.similarity === 1,
                    ...(usedInter1Fallback ? { usedInter1Fallback: true } : {}),
                    refWord,
                  };
                  pendingJudgeQueue.push(entry);
                }
              } else if (ev.type === "omitted") {
                const { word } = ev;
                emitRecallCheckerConfirm({
                  id: `tajweed:${sessionTag}:${word.location}:omit`,
                  errorClass: "omitted_word",
                  location: word.location,
                  ref: word.ref,
                  expected: lookupDomUthmaniWord(word.location),
                  confidence: 0.9,
                  severity: "major",
                  detail: { ruleKey: "omitted_word", severity: "major" },
                });
              } else if (ev.type === "wrong") {
                const { word } = ev;
                emitRecallCheckerConfirm({
                  id: `tajweed:${sessionTag}:${word.location}:wrong`,
                  errorClass: "wrong_word",
                  location: word.location,
                  ref: word.ref,
                  expected: lookupDomUthmaniWord(word.location),
                  confidence: 0.9,
                  severity: "major",
                  detail: { ruleKey: "wrong_word", severity: "major" },
                });
              } else if (ev.type === "skipped_passage") {
                const { word } = ev;
                emitRecallCheckerConfirm({
                  id: `tajweed:${sessionTag}:${word.location}:skip`,
                  errorClass: "skipped_passage",
                  location: word.location,
                  ref: word.ref,
                  expected: lookupDomUthmaniWord(word.location),
                  confidence: 0.95,
                  severity: "major",
                  detail: { ruleKey: "skipped_passage", severity: "major" },
                });
              }
            }
            flushPendingJudgeQueue(chunk.decoded?.isFinal === true);
            if (cancelled) break;
          }
        } catch (err) {
          hadError = true;
          if (!cancelled && !options.signal?.aborted) {
            const mapped = mapTajweedFormerError(err);
            callbacks.onStatus?.("error");
            callbacks.onError(mapped);
          }
        } finally {
          if (isDevTraceEnabled()) {
            void stopDevAudioCapture();
          }
          // If the SDK ended the take on its own (mic loss, backgrounding,
          // timeout, etc.), notify the hook so UI never stays stuck listening.
          if (!stopped && !cancelled && !hadError && !options.signal?.aborted) {
            stopped = true;
            activeSession = null;
            flushPendingJudgeQueue(true);
            callbacks.onStatus?.("idle");
            callbacks.onSessionEnded?.({ completed: false });
          }
        }
      })();

      const stop = async () => {
        if (stopped) return;
        stopped = true;
        activeSession = null;
        let completed = false;
        try {
          await session.finish();
          completed = true;
        } catch {
          // finish errors on an already-ended take are non-fatal
        }
        // Let any final chunk emitted during `session.finish()` drain through
        // alignment & judging before marking the consumer cancelled.
        let drainTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            consumerPromise,
            new Promise<void>((resolve) => {
              drainTimer = setTimeout(resolve, 1500);
            }),
          ]);
        } finally {
          if (drainTimer !== null) clearTimeout(drainTimer);
        }
        cancelled = true;
        flushPendingJudgeQueue(true);
        if (isDevTraceEnabled()) {
          await stopDevAudioCapture();
          endDevTraceSession({ completed });
        }
        callbacks.onStatus?.("idle");
        callbacks.onSessionEnded?.({ completed });
      };
      const dispose = () => {
        if (stopped) return;
        stopped = true;
        cancelled = true;
        activeSession = null;
        if (isDevTraceEnabled()) {
          void stopDevAudioCapture();
          endDevTraceSession({ completed: false, disposed: true });
        }
        void session.cancel?.().catch(() => {});
        void session.finish().catch(() => {});
      };
      return { stop, dispose };
    } catch (err) {
      throw mapTajweedFormerError(err);
    }
  };

  const prewarm = async () => {
    try {
      const client = await getClient();
      const stored = await client.storage?.();
      if (!stored || stored.models.length === 0) return;
      await getModelInternal();
    } catch {
      // Pre-warming is best-effort and must never surface an error.
    }
  };

  const dispose = async () => {
    if (deferredIndexTimer) {
      clearTimeout(deferredIndexTimer);
      deferredIndexTimer = null;
    }
    await activeSession?.cancel().catch(() => {});
    activeSession = null;
    try {
      const model = await modelPromise;
      await model?.close?.();
    } catch {
      // ignore
    }
    try {
      const client = await clientPromise;
      await client?.close?.();
    } catch {
      // ignore
    }
    modelPromise = null;
    clientPromise = null;
    modelInfo = null;
    referenceVerseCache.clear();
    fullIndexPromise = null;
  };

  return {
    start,
    prewarm,
    dispose,
    setStrictness: (level) => {
      strictness = level;
    },
    clearCache: async () => {
      try {
        const client = await clientPromise;
        await client?.removeModels?.();
      } catch {
        // Ignore model removal failures (e.g. offline).
      }
      await (adapterOptions.clearIndex ?? clearCachedTajweedFormerIndex)();
    },
    getSharing: async () => (await getClient()).sharing ?? null,
  };
}

export const TAJWEEDFORMER_ENGINE_STORAGE_KEY = MEMORIZATION_ENGINE_STORAGE_KEY;
export const QURANLAB_ENGINE_ID: MemorizationEngineId = "tajweedformer";

export async function resetTajweedFormerModelCache(): Promise<void> {
  await clearCachedTajweedFormerIndex();
}

export async function probeTajweedFormerFallback(
  options: Pick<
    CreateTajweedFormerAdapterOptions,
    "checkTilawaCached" | "checkTilawaOrtCached"
  > = {},
): Promise<boolean> {
  const modelCached = await (
    options.checkTilawaCached ?? isTilawaModelCached
  )();
  if (!modelCached) return false;
  return (options.checkTilawaOrtCached ?? isTilawaOrtRuntimeCached)();
}

export type TajweedFormerAdapterExports = {
  createTajweedFormerTrackerEngine: typeof createTajweedFormerTrackerEngine;
  mapTajweedFormerError: typeof mapTajweedFormerError;
  resetTajweedFormerModelCache: typeof resetTajweedFormerModelCache;
};
