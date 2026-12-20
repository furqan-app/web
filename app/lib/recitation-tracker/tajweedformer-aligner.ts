import type { ActivePageWordBounds } from "@/app/lib/recitation-tracker/gate";
import type {
  MemorizationStrictness,
  WordRef,
} from "@/app/lib/recitation-tracker/types";
import {
  compareWordRef,
  formatWordLocation,
} from "@/app/lib/recitation-tracker/word-map";
import {
  queryTajweedFormerIndex,
  type TajweedFormerTrigramIndex,
} from "@/app/lib/recitation-tracker/tajweedformer-index";
import {
  mapTajweedFormerVerseToFurqanWordNumbers,
  mapTajweedFormerWordToFurqanRef,
} from "@/app/lib/recitation-tracker/tajweedformer-word-map";

export type TajweedFormerDecodedToken = {
  id: number;
  name?: string;
  firstMs?: number;
  peakMs?: number;
  lastMs?: number;
  confidence?: number | null;
};

export type TajweedFormerReferenceWord = {
  index: number;
  units: number[];
  stoppableAfter?: boolean;
  forms?: readonly {
    start: "ibtida" | "wasl";
    end: "waqf" | "wasl";
    units: number[];
  }[];
};

export type TajweedFormerReferenceVerse = {
  surah: number;
  ayah: number;
  words: TajweedFormerReferenceWord[];
  /** Flat unit tokens (without word bars), if precomputed. */
  tokens?: number[];
};

export type TajweedFormerAlignedWord = {
  surah: number;
  ayah: number;
  wordIndex: number;
  ref: WordRef;
  location: string;
  similarity: number;
  firstTokenIndex: number;
  lastTokenIndex: number;
  firstMs: number;
  lastMs: number;
  observedTokens: TajweedFormerDecodedToken[];
  matchedWaqfForm?: boolean;
  acousticEvidence?: "uncertain";
};

export type TajweedFormerPositionLock = {
  state: "acquiring" | "locked" | "ambiguous";
  surah: number | null;
  ayah: number | null;
  startWordIndex: number;
  /** Candidate alternatives ranked by similarity. */
  alternatives: Array<{
    surah: number;
    ayah: number;
    score: number;
    startWordIndex: number;
  }>;
  alignedWords: TajweedFormerAlignedWord[];
};

const DEFAULT_MIN_LOCK_TOKENS = 13;
const MIN_PAGE_LOCK_TOKENS = 10;
const MIN_LOCK_SIMILARITY = 0.78;
const MIN_FREE_LOCK_SIMILARITY = 0.8;
const AMBIGUITY_MARGIN = 0.1;
const MAX_AMBIGUOUS_TOKENS = 48;
const MAX_REWIND_PRIOR_AYAHS = 2;
const INELIGIBLE_HISTORY_SILENCE_MS = 1050;
const INELIGIBLE_HISTORY_STALL_MS = 2000;
const INELIGIBLE_HISTORY_MAX_PENDING_WORDS = 3;
const HELD_RECOVERY_KEEP_TAIL = 36;
const FORWARD_RECOVERY_WORD_SIMILARITY = 0.84;
const FORWARD_RECOVERY_MEAN_SIMILARITY = 0.88;
const SHORT_VOWEL_TOKEN_IDS = new Set([31, 32, 33]);
const LONG_VOWEL_TOKEN_IDS = new Set([34, 35, 36]);
const MADD_LEEN_GLIDE_TOKEN_IDS = new Set([28, 29]);
const NASAL_HOLD_TOKEN_IDS = new Set([25, 26, 30]);
const MAX_NON_SUSTAINED_INTRA_WORD_GAP_MS = 550;
const MAX_CONTINUOUS_SPEECH_INTRA_WORD_GAP_MS = 1200;
const MADD_AARED_WAIT_MAX_MS = 3500;
const FINAL_NASAL_WAIT_MAX_MS = 1500;

export function editDistance(
  a: readonly number[],
  b: readonly number[],
): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = ai === b[j - 1] ? 0 : 1;
      const del = dp[j] + 1;
      const ins = dp[j - 1] + 1;
      const sub = prev + cost;
      dp[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
      prev = temp;
    }
  }
  return dp[n];
}

export function normalizedSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  const denom = Math.max(a.length, b.length, 1);
  return Math.max(0, 1 - editDistance(a, b) / denom);
}

function flattenWordsWithStarts(words: readonly TajweedFormerReferenceWord[]): {
  tokens: number[];
  wordStarts: number[];
} {
  const tokens: number[] = [];
  const wordStarts: number[] = [];
  for (const word of words) {
    wordStarts.push(tokens.length);
    for (const unit of word.units) tokens.push(unit);
  }
  return { tokens, wordStarts };
}

export function verseTokens(verse: TajweedFormerReferenceVerse): number[] {
  if (verse.tokens) return verse.tokens;
  return flattenWordsWithStarts(verse.words).tokens;
}

type SubsequenceScore = {
  similarity: number;
  matchedTokens: number;
  startWordIndex: number;
};

/**
 * Matches a spoken token probe against any word-boundary start in a reference
 * verse using normalized Levenshtein similarity. Requires a real multi-token
 * match so random 2-token coincidences never trigger a false lock.
 */
export function scoreVerseAlignment(
  incoming: readonly TajweedFormerDecodedToken[] | readonly number[],
  verse: TajweedFormerReferenceVerse,
): SubsequenceScore {
  const incomingIds =
    incoming.length > 0 && typeof incoming[0] === "number"
      ? (incoming as readonly number[])
      : (incoming as readonly TajweedFormerDecodedToken[]).map((t) => t.id);

  if (incomingIds.length === 0) {
    return { similarity: 0, matchedTokens: 0, startWordIndex: 0 };
  }

  const { tokens: flat, wordStarts } =
    verse.words.length > 0
      ? flattenWordsWithStarts(verse.words)
      : { tokens: verse.tokens ?? [], wordStarts: [0] };

  if (flat.length === 0) {
    return { similarity: 0, matchedTokens: 0, startWordIndex: 0 };
  }

  const fullProbe = incomingIds.slice(-MAX_AMBIGUOUS_TOKENS);
  const probeSlices: Array<readonly number[]> = [fullProbe];
  // If the user began with Isti'adhah, Basmalah, or a cough before their verse,
  // also score the trailing window so leading non-verse tokens do not block locking.
  if (fullProbe.length > 18) {
    probeSlices.push(fullProbe.slice(-18));
  }
  if (fullProbe.length > 13) {
    probeSlices.push(fullProbe.slice(-13));
  }

  let best: SubsequenceScore = {
    similarity: 0,
    matchedTokens: 0,
    startWordIndex: 0,
  };

  const hasExplicitWords = verse.words.length > 0;
  for (const probe of probeSlices) {
    const minSpan = Math.min(probe.length, flat.length);
    let starts: number[];
    if (hasExplicitWords) {
      starts = wordStarts.length > 0 ? wordStarts : [0];
    } else {
      // Index verses carry flat tokens without per-word offsets; include index 0
      // plus any mid-verse bigram anchor matching the probe opening so mid-verse
      // starts and mid-verse mutashabihat (e.g. `3:24 قَالُواْ لَن تَمَسَّنَا`)
      // are discovered and compared accurately.
      const anchors = new Set<number>([0]);
      if (probe.length >= 2) {
        const p0 = probe[0];
        const p1 = probe[1];
        const p2 = probe.length >= 4 ? probe[2] : -1;
        const p3 = probe.length >= 4 ? probe[3] : -1;
        for (let i = 1; i + 1 < flat.length && anchors.size < 8; i++) {
          if (flat[i] === p0 && flat[i + 1] === p1) {
            anchors.add(i);
          } else if (
            p2 >= 0 &&
            i >= 2 &&
            flat[i] === p2 &&
            flat[i + 1] === p3
          ) {
            anchors.add(i - 2);
          }
        }
      }
      starts = Array.from(anchors);
    }

    for (let sIdx = 0; sIdx < starts.length; sIdx++) {
      const start = starts[sIdx];
      const remaining = flat.length - start;
      if (remaining < Math.min(5, minSpan)) continue;

      // Compare prefix of `probe` against verse slice starting at `start`.
      const baseLen = Math.min(probe.length, remaining);
      const candidateLens = [
        baseLen,
        Math.min(remaining, baseLen + 2),
        Math.max(1, baseLen - 2),
      ];
      for (const refLen of candidateLens) {
        const refSlice = flat.slice(start, start + refLen);
        const probeSlice = probe.slice(0, Math.min(probe.length, refLen + 2));
        if (probeSlice.length < 4 || refSlice.length < 4) continue;
        const dist = editDistance(probeSlice, refSlice);
        const maxLen = Math.max(probeSlice.length, refSlice.length);
        const similarity = Math.max(0, 1 - dist / maxLen);
        const matchedTokens = Math.max(
          0,
          Math.min(probeSlice.length, refSlice.length) - dist,
        );
        if (
          similarity > best.similarity + 0.005 ||
          (Math.abs(similarity - best.similarity) <= 0.005 &&
            matchedTokens > best.matchedTokens)
        ) {
          best = {
            similarity,
            matchedTokens,
            startWordIndex: hasExplicitWords ? sIdx : 0,
          };
        }
      }
    }
  }

  return best;
}

/** Backwards-compatible numeric score wrapper (0..100). */
export function scoreVerseMatch(
  incoming: readonly TajweedFormerDecodedToken[] | readonly number[],
  verse: TajweedFormerReferenceVerse,
): number {
  const res = scoreVerseAlignment(incoming, verse);
  return res.similarity >= MIN_LOCK_SIMILARITY
    ? Math.round(res.similarity * 100)
    : 0;
}

/** Maps aligned word indexes of a reference verse to Furqan refs. */
export function alignWordsForVerse(
  verse: TajweedFormerReferenceVerse,
  similarity = 1,
): TajweedFormerAlignedWord[] {
  let cursor = 0;
  const wordNumbers = mapTajweedFormerVerseToFurqanWordNumbers(verse.words);
  return verse.words.map((word, idx) => {
    const firstTokenIndex = cursor;
    cursor += word.units.length;
    const ref: WordRef = {
      surah: verse.surah,
      ayah: verse.ayah,
      word: wordNumbers[idx] ?? mapTajweedFormerWordToFurqanRef({
        surah: verse.surah,
        ayah: verse.ayah,
        index: word.index,
      }).word,
    };
    return {
      surah: verse.surah,
      ayah: verse.ayah,
      wordIndex: word.index,
      ref,
      location: formatWordLocation(ref),
      similarity,
      firstTokenIndex,
      lastTokenIndex: Math.max(firstTokenIndex, cursor - 1),
      firstMs: 0,
      lastMs: 0,
      observedTokens: [],
    };
  });
}

function isWithinBounds(
  surah: number,
  ayah: number,
  bounds: ActivePageWordBounds | null,
): boolean {
  if (!bounds) return true;
  return (
    (surah > bounds.first.surah ||
      (surah === bounds.first.surah && ayah >= bounds.first.ayah)) &&
    (surah < bounds.last.surah ||
      (surah === bounds.last.surah && ayah <= bounds.last.ayah))
  );
}

export type LockTajweedFormerPositionOptions = {
  tokens: readonly TajweedFormerDecodedToken[] | readonly number[];
  /** Number of leading tokens that have stabilized in streaming decode. */
  settledCount?: number;
  visibleVerses?: readonly TajweedFormerReferenceVerse[];
  scope?: "free" | "page";
  bounds?: ActivePageWordBounds | null;
  index?: TajweedFormerTrigramIndex | null;
  minFreeTokens?: number;
};

/**
 * Locks the recited position with enough context to avoid premature jumps:
 * 1. Waits for settled multi-word evidence (`>= 10` phonemes on the visible page,
 *    `>= 13` phonemes for full-Quran search, unless a visible verse itself is
 *    shorter and matches nearly verbatim).
 * 2. Requires unambiguous similarity (`>= 0.78` on visible page, `>= 0.80` on
 *    full Quran, `>= 0.08` margin over the runner-up up to 34 tokens) so
 *    mutashabihat and shared verse openings wait for the distinguishing word.
 * 3. In `"free"` scope, checks both the visible page and the full-Quran index
 *    together (giving the open page only a gentle `+0.03` tie-breaker) so
 *    reciting another page never falsely locks onto a weak open-page match.
 */
export function lockTajweedFormerPosition(
  options: LockTajweedFormerPositionOptions,
): TajweedFormerPositionLock {
  const ids =
    options.tokens.length > 0 && typeof options.tokens[0] === "number"
      ? (options.tokens as readonly number[])
      : (options.tokens as readonly TajweedFormerDecodedToken[]).map(
          (t) => t.id,
        );

  const empty: TajweedFormerPositionLock = {
    state: "acquiring",
    surah: null,
    ayah: null,
    startWordIndex: 0,
    alternatives: [],
    alignedWords: [],
  };

  const scope = options.scope ?? "free";
  const settled = options.settledCount ?? ids.length;
  const minFree = options.minFreeTokens ?? DEFAULT_MIN_LOCK_TOKENS;
  const minPage = Math.min(minFree, MIN_PAGE_LOCK_TOKENS);
  if (ids.length < Math.min(8, minPage)) return empty;

  const bounds = options.bounds ?? null;

  // 1. Score visible page verses
  const visible = (options.visibleVerses ?? []).filter((v) =>
    isWithinBounds(v.surah, v.ayah, bounds),
  );
  const visibleRanked = visible
    .map((verse) => {
      const flatLen = verseTokens(verse).length;
      const scored = scoreVerseAlignment(ids, verse);
      return { verse, flatLen, ...scored };
    })
    .filter((entry) => {
      const isShortCompleteVerse =
        entry.flatLen >= 7 &&
        entry.flatLen <= 9 &&
        entry.matchedTokens >= entry.flatLen - 1 &&
        entry.similarity >= 0.9;
      if (isShortCompleteVerse) return settled >= Math.min(entry.flatLen, 7);
      const reqTokens = Math.min(minPage, Math.max(8, entry.flatLen));
      const reqMatched = Math.max(6, reqTokens - 2);
      return (
        ids.length >= reqTokens &&
        settled >= Math.min(reqTokens, 8) &&
        entry.similarity >= MIN_LOCK_SIMILARITY &&
        entry.matchedTokens >= reqMatched
      );
    })
    .sort(
      (a, b) =>
        b.similarity - a.similarity || b.matchedTokens - a.matchedTokens,
    );

  // Page-only scope: lock onto visible page when unambiguous at MIN_LOCK_SIMILARITY
  if (scope === "page") {
    if (visibleRanked.length === 0) return empty;
    const top = visibleRanked[0];
    const runnerUp = visibleRanked[1];
    const isAmbiguous =
      runnerUp !== undefined &&
      top.similarity - runnerUp.similarity < AMBIGUITY_MARGIN &&
      ids.length < MAX_AMBIGUOUS_TOKENS;
    if (isAmbiguous) {
      return {
        state: "ambiguous",
        surah: null,
        ayah: null,
        startWordIndex: top.startWordIndex,
        alternatives: visibleRanked.slice(0, 5).map((e) => ({
          surah: e.verse.surah,
          ayah: e.verse.ayah,
          score: e.similarity,
          startWordIndex: e.startWordIndex,
        })),
        alignedWords: [],
      };
    }
    return {
      state: "locked",
      surah: top.verse.surah,
      ayah: top.verse.ayah,
      startWordIndex: top.startWordIndex,
      alternatives: visibleRanked.slice(0, 5).map((e) => ({
        surah: e.verse.surah,
        ayah: e.verse.ayah,
        score: e.similarity,
        startWordIndex: e.startWordIndex,
      })),
      alignedWords: alignWordsForVerse(top.verse, top.similarity).slice(
        top.startWordIndex,
      ),
    };
  }

  // Free scope without a full-Quran index (e.g. unit tests or short complete
  // visible verse before index arrives): only lock on unambiguous exact visible match.
  if (!options.index) {
    if (
      visibleRanked.length > 0 &&
      visibleRanked[0].similarity >= 0.86 &&
      (visibleRanked[1] === undefined ||
        visibleRanked[0].similarity - visibleRanked[1].similarity >=
          AMBIGUITY_MARGIN)
    ) {
      const top = visibleRanked[0];
      return {
        state: "locked",
        surah: top.verse.surah,
        ayah: top.verse.ayah,
        startWordIndex: top.startWordIndex,
        alternatives: visibleRanked.slice(0, 5).map((e) => ({
          surah: e.verse.surah,
          ayah: e.verse.ayah,
          score: e.similarity,
          startWordIndex: e.startWordIndex,
        })),
        alignedWords: alignWordsForVerse(top.verse, top.similarity).slice(
          top.startWordIndex,
        ),
      };
    }
    return empty;
  }

  // 2. Full-Quran search (`free` scope) — ALWAYS check the full index before
  //    locking (never bypass with a page-only fast-lock, otherwise mutashabihat
  //    like `2:80` vs `3:24` prematurely lock onto the open page before the
  //    distinguishing word is spoken!).
  const onlyShortVisibleVerse =
    visibleRanked.length === 1 &&
    visibleRanked[0].flatLen <= 9 &&
    visibleRanked[0].similarity >= 0.9 &&
    options.index.verses.length <= 1;
  const minFreeSettled = Math.min(minFree, 10);
  if (
    !onlyShortVisibleVerse &&
    (ids.length < minFree || settled < minFreeSettled)
  ) {
    if (visibleRanked.length > 0) {
      return {
        state: "ambiguous",
        surah: null,
        ayah: null,
        startWordIndex: visibleRanked[0].startWordIndex,
        alternatives: visibleRanked.slice(0, 5).map((e) => ({
          surah: e.verse.surah,
          ayah: e.verse.ayah,
          score: e.similarity,
          startWordIndex: e.startWordIndex,
        })),
        alignedWords: [],
      };
    }
    return empty;
  }

  const trigramCandidates = queryTajweedFormerIndex(
    options.index,
    ids.slice(-MAX_AMBIGUOUS_TOKENS),
    40,
  );

  const indexVerses = options.index.verses;
  const verseIdxByKey = new Map<string, number>();
  for (let i = 0; i < indexVerses.length; i++) {
    const v = indexVerses[i];
    verseIdxByKey.set(`${v.surah}:${v.ayah}`, i);
  }

  const visibleKeySet = new Set(visible.map((v) => `${v.surah}:${v.ayah}`));
  const minFreeMatched = onlyShortVisibleVerse
    ? 6
    : Math.min(10, Math.max(7, minFree - 3));

  type RankedLockCandidate = {
    surah: number;
    ayah: number;
    similarity: number;
    onOpenPage: boolean;
    matchedTokens: number;
    startWordIndex: number;
  };

  const merged = new Map<string, RankedLockCandidate>();
  for (const cand of trigramCandidates) {
    const key = `${cand.surah}:${cand.ayah}`;
    const idx = verseIdxByKey.get(key);
    if (idx === undefined) continue;
    const base = indexVerses[idx];
    // For short verses (< 18 tokens), append the next sequential verse's tokens
    // so multi-verse openings (e.g. short surahs) still lock onto the first verse.
    let combinedTokens = base.tokens;
    if (combinedTokens.length < 18 && idx + 1 < indexVerses.length) {
      const nextV = indexVerses[idx + 1];
      if (nextV.surah === base.surah) {
        combinedTokens = [...base.tokens, ...nextV.tokens];
      }
    }
    const scored = scoreVerseAlignment(ids, {
      surah: base.surah,
      ayah: base.ayah,
      words: [],
      tokens: combinedTokens,
    });
    if (
      scored.similarity < MIN_FREE_LOCK_SIMILARITY ||
      scored.matchedTokens < minFreeMatched
    ) {
      continue;
    }
    merged.set(key, {
      surah: base.surah,
      ayah: base.ayah,
      similarity: scored.similarity,
      onOpenPage: visibleKeySet.has(key),
      matchedTokens: scored.matchedTokens,
      startWordIndex: scored.startWordIndex,
    });
  }

  // Also include strong visible-page candidates (keeping raw similarity fair so
  // open-page mutashabihat never prematurely beat another surah's identical opening)
  for (const vis of visibleRanked) {
    const key = `${vis.verse.surah}:${vis.verse.ayah}`;
    const prev = merged.get(key);
    if (!prev || vis.similarity > prev.similarity) {
      merged.set(key, {
        surah: vis.verse.surah,
        ayah: vis.verse.ayah,
        similarity: vis.similarity,
        onOpenPage: true,
        matchedTokens: vis.matchedTokens,
        startWordIndex: vis.startWordIndex,
      });
    }
  }

  const ranked = Array.from(merged.values()).sort(
    (a, b) =>
      b.similarity - a.similarity ||
      Number(b.onOpenPage) - Number(a.onOpenPage) ||
      b.matchedTokens - a.matchedTokens,
  );

  if (ranked.length === 0) return empty;

  const top = ranked[0];
  const runnerUp = ranked[1];
  // Check raw similarity margin (no home-page bonus!) so genuine mutashabihat
  // wait up to MAX_AMBIGUOUS_TOKENS (48 phonemes) until the distinguishing word arrives.
  const isAmbiguous =
    runnerUp !== undefined &&
    top.similarity - runnerUp.similarity < AMBIGUITY_MARGIN &&
    ids.length < MAX_AMBIGUOUS_TOKENS;

  return {
    state: isAmbiguous ? "ambiguous" : "locked",
    surah: isAmbiguous ? null : top.surah,
    ayah: isAmbiguous ? null : top.ayah,
    startWordIndex: top.startWordIndex,
    alternatives: ranked.slice(0, 5).map((e) => ({
      surah: e.surah,
      ayah: e.ayah,
      score: e.similarity,
      startWordIndex: e.startWordIndex,
    })),
    alignedWords: [],
  };
}

// ---------------------------------------------------------------------------
// Streaming forward alignment once locked (multi-ayah, hold-on-wrong-speech)
// ---------------------------------------------------------------------------

export type ExpectedStreamWord = {
  surah: number;
  ayah: number;
  wordIndex: number;
  ref: WordRef;
  location: string;
  units: number[];
  forms?: readonly {
    start: "ibtida" | "wasl";
    end: "waqf" | "wasl";
    units: number[];
  }[];
};

export type StreamAlignmentEvent =
  | {
      type: "match";
      word: ExpectedStreamWord;
      aligned: TajweedFormerAlignedWord;
      unverifiedBefore?: ExpectedStreamWord;
      unverifiedBeforeWords?: ExpectedStreamWord[];
      forwardRecovery?: boolean;
    }
  | {
      type: "omitted";
      word: ExpectedStreamWord;
    }
  | {
      type: "wrong";
      word: ExpectedStreamWord;
      hold: boolean;
    }
  | {
      type: "skipped_passage";
      word: ExpectedStreamWord;
    }
  | {
      type: "retry";
      word: ExpectedStreamWord;
      aligned: TajweedFormerAlignedWord;
    };

export type StreamAlignerState = {
  cursor: number;
  consumedTokens: number;
  heldLocation: string | null;
  /** True once a word has matched since locking. */
  hasMatched?: boolean;
  /** Next expectedWords index when continuing a progress-bound ineligible-history discard. */
  ineligibleHistoryIndex?: number | null;
};

export type StreamAlignmentTiming = {
  /** Current chunk end timestamp in ms (from SDK chunk.endMs). */
  nowMs?: number;
  /** Whether the SDK currently reports silence (chunk.speech === false). */
  isSilence?: boolean;
  /** Timestamp when continuous SDK silence began, if currently silent. */
  silenceStartMs?: number | null;
  /**
   * Returns true when SDK chunk speech intervals confirm unbroken active speech
   * (zero silence chunks) across `[fromMs, toMs]`. Used so continuous recitation
   * with a dropped CTC vowel peak (e.g. `أَبۡصَٰرِهِمۡ`) is not mistaken for an
   * internal breath/hesitation pause.
   */
  hasContinuousSpeech?: (fromMs: number, toMs: number) => boolean;
};

type WordMatchCandidate = {
  similarity: number;
  startOffset: number;
  endOffset: number;
  matchedWaqfForm: boolean;
};

type StreamDiagnosticWord = {
  location: string;
  units: number[];
  unitsTruncated: boolean;
  forms: Array<{
    start: "ibtida" | "wasl";
    end: "waqf" | "wasl";
    units: number[];
    unitsTruncated: boolean;
  }>;
  formsTruncated: boolean;
};

type StreamDiagnosticCandidate = {
  similarity: number;
  startOffset: number;
  endOffset: number;
  matchedWaqfForm: boolean;
  firstMs: number | null;
  lastMs: number | null;
};

export type StreamAlignmentDiagnostic = {
  tokenCount: number;
  settledLimit: number;
  threshold: number;
  anchorThreshold: number;
  stateBefore: StreamAlignerState;
  stateAfter: StreamAlignerState;
  events: Array<{ type: StreamAlignmentEvent["type"]; location: string }>;
  iterations: Array<{
    cursor: number;
    consumedTokens: number;
    current: StreamDiagnosticWord;
    direct: StreamDiagnosticCandidate | null;
    lookahead: Array<{
      distance: number;
      expected: StreamDiagnosticWord;
      candidate: StreamDiagnosticCandidate | null;
      status:
        | "insufficient_tokens"
        | "below_threshold"
        | "awaiting_confirmation"
        | "anchor";
    }>;
    decisions: Array<{
      type: StreamAlignmentEvent["type"] | "hold";
      location: string;
      reason: string;
    }>;
  }>;
  iterationsTruncated: boolean;
};

const MAX_DIAGNOSTIC_ITERATIONS = 8;
const MAX_DIAGNOSTIC_UNITS = 32;
const MAX_DIAGNOSTIC_FORMS = 4;

function boundedUnits(units: readonly number[]): {
  units: number[];
  truncated: boolean;
} {
  return {
    units: units.slice(0, MAX_DIAGNOSTIC_UNITS),
    truncated: units.length > MAX_DIAGNOSTIC_UNITS,
  };
}

function summarizeDiagnosticWord(
  word: ExpectedStreamWord,
): StreamDiagnosticWord {
  const canonical = boundedUnits(word.units);
  const forms = (word.forms ?? [])
    .slice(0, MAX_DIAGNOSTIC_FORMS)
    .map((form) => {
      const bounded = boundedUnits(form.units);
      return {
        start: form.start,
        end: form.end,
        units: bounded.units,
        unitsTruncated: bounded.truncated,
      };
    });
  return {
    location: word.location,
    units: canonical.units,
    unitsTruncated: canonical.truncated,
    forms,
    formsTruncated: (word.forms?.length ?? 0) > MAX_DIAGNOSTIC_FORMS,
  };
}

function summarizeDiagnosticCandidate(
  candidate: WordMatchCandidate | null,
  tokens: readonly TajweedFormerDecodedToken[],
): StreamDiagnosticCandidate | null {
  if (!candidate) return null;
  const observed = tokens.slice(candidate.startOffset, candidate.endOffset);
  return {
    similarity: Math.round(candidate.similarity * 1000) / 1000,
    startOffset: candidate.startOffset,
    endOffset: candidate.endOffset,
    matchedWaqfForm: candidate.matchedWaqfForm,
    firstMs: observed[0]?.firstMs ?? null,
    lastMs: observed[observed.length - 1]?.lastMs ?? null,
  };
}

function minimumTokensForWordMatch(unitsLength: number): number {
  return unitsLength <= 2 ? Math.max(1, unitsLength - 1) : unitsLength;
}

/**
 * Rejects a single-word slice that bridges a pause gap (>= 550 ms) between
 * non-sustained tokens (e.g. gluing abandoned pre-pause speech onto a rewind),
 * while allowing sustained holds after long vowels (madd aared), on strictly
 * internal madd leen (`C + a + و/ي + C`, e.g. `رَيۡبَۛ`), and before nasals
 * (ghunna mushaddadah / ikhfa).
 */
function hasDisallowedInternalPauseGap(
  tokens: readonly TajweedFormerDecodedToken[],
  start: number,
  end: number,
  timing?: StreamAlignmentTiming,
  candUnits?: readonly number[],
): boolean {
  for (let i = start + 1; i < end; i++) {
    const prev = tokens[i - 1];
    const cur = tokens[i];
    if (prev.lastMs === undefined || cur.firstMs === undefined) continue;
    const gap = cur.firstMs - prev.lastMs;
    if (gap < MAX_NON_SUSTAINED_INTRA_WORD_GAP_MS) continue;
    const hasContinuousSpeech = timing?.hasContinuousSpeech
      ? timing.hasContinuousSpeech(prev.lastMs, cur.firstMs)
      : undefined;
    if (
      gap < MAX_CONTINUOUS_SPEECH_INTRA_WORD_GAP_MS &&
      hasContinuousSpeech === true
    ) {
      continue;
    }
    const isInternalMaddLeen =
      i >= start + 2 &&
      i + 1 < end &&
      prev.id === 31 &&
      MADD_LEEN_GLIDE_TOKEN_IDS.has(cur.id);
    const isExpectedNasalHold =
      NASAL_HOLD_TOKEN_IDS.has(cur.id) &&
      (!candUnits || candUnits.includes(cur.id));
    // A real held madd (`aa`/`ii`/`uu`) keeps continuous voicing across the gap;
    // confirmed silence (`hasContinuousSpeech === false`) means the reciter paused
    // (e.g. ayah end `مِيقَٰتْ` before `يَوۡمَ`), so do not bridge into the next word.
    const isHeldLongVowel =
      LONG_VOWEL_TOKEN_IDS.has(prev.id) && hasContinuousSpeech !== false;
    if (
      !isHeldLongVowel &&
      !isExpectedNasalHold &&
      !isInternalMaddLeen
    ) {
      return true;
    }
  }
  return false;
}

function isConsonantTokenId(id: number): boolean {
  return !SHORT_VOWEL_TOKEN_IDS.has(id) && !LONG_VOWEL_TOKEN_IDS.has(id);
}

/**
 * Detects a premature direct match at the live stream frontier while the reciter
 * is still holding either:
 * 1. A final long vowel (e.g. madd aared on `ٱلۡمُفۡلِحُونَ` or `رَّحِيمٌ`)
 *    before the closing consonant arrives, or
 * 2. A shorter waqf form right before a trailing wasl Iqlab/tanwin nasal
 *    (`م` / `ن` / `ں`, e.g. `مُحِيطُۢ بِٱلۡكَٰفِرِينَ`) arrives.
 */
function isPrematureMaddAaredMatch(
  word: ExpectedStreamWord,
  candidate: WordMatchCandidate | null,
  unconsumed: readonly TajweedFormerDecodedToken[],
  threshold: number,
  timing?: StreamAlignmentTiming,
): boolean {
  if (!candidate || candidate.similarity < threshold) {
    return false;
  }
  if (candidate.endOffset !== unconsumed.length) return false;
  if (timing?.isSilence === true) return false;
  const lastTok = unconsumed[unconsumed.length - 1];
  if (!lastTok) return false;

  // Case 2: A shorter waqf form matched at the frontier while the canonical
  // wasl form extends it by a trailing nasal (Iqlab / tanwin / ghunna, e.g.
  // `مُحِيطُۢ` matching `[..., ط, u]` 760ms before `م` arrives).
  const matchedLen = candidate.endOffset - candidate.startOffset;
  if (
    candidate.matchedWaqfForm &&
    word.units.length === matchedLen + 1 &&
    NASAL_HOLD_TOKEN_IDS.has(word.units[word.units.length - 1]) &&
    SHORT_VOWEL_TOKEN_IDS.has(lastTok.id) &&
    word.units[word.units.length - 2] === lastTok.id &&
    (timing?.nowMs === undefined ||
      lastTok.lastMs === undefined ||
      timing.nowMs - lastTok.lastMs < FINAL_NASAL_WAIT_MAX_MS)
  ) {
    return true;
  }

  // Case 1: Frontier sitting on a held long vowel before the closing consonant.
  if (candidate.similarity >= 0.99) return false;
  if (!LONG_VOWEL_TOKEN_IDS.has(lastTok.id)) return false;
  if (
    timing?.nowMs !== undefined &&
    lastTok.lastMs !== undefined &&
    timing.nowMs - lastTok.lastMs >= MADD_AARED_WAIT_MAX_MS
  ) {
    return false;
  }
  const allForms = [
    word.units,
    ...(word.forms?.map((f) => f.units) ?? []),
  ].filter((units) => units.length >= 2);
  if (allForms.length === 0) return false;
  return allForms.every((units) => {
    const n = units.length;
    if (units[n - 1] === lastTok.id) return false;
    // Waqf form: `[..., longVowel, C]`
    if (units[n - 2] === lastTok.id && isConsonantTokenId(units[n - 1])) {
      return true;
    }
    // Wasl form: `[..., longVowel, C, shortVowel]`
    if (
      n >= 3 &&
      units[n - 3] === lastTok.id &&
      isConsonantTokenId(units[n - 2]) &&
      SHORT_VOWEL_TOKEN_IDS.has(units[n - 1])
    ) {
      return true;
    }
    // Tanwin wasl form: `[..., longVowel, C, shortVowel, ن]`
    if (
      n >= 4 &&
      units[n - 4] === lastTok.id &&
      isConsonantTokenId(units[n - 3]) &&
      SHORT_VOWEL_TOKEN_IDS.has(units[n - 2]) &&
      units[n - 1] === 26
    ) {
      return true;
    }
    return false;
  });
}

function bestMatchForWord(
  unconsumed: readonly TajweedFormerDecodedToken[],
  word: ExpectedStreamWord,
  maxStartOffset: number,
  exactEndOffset?: number,
  timing?: StreamAlignmentTiming,
): WordMatchCandidate | null {
  const candidates: Array<{ units: readonly number[]; isWaqf: boolean }> = [
    { units: word.units, isWaqf: false },
  ];
  if (word.forms) {
    for (const f of word.forms) {
      if (f.units.length > 0) {
        candidates.push({ units: f.units, isWaqf: f.end === "waqf" });
      }
    }
  }

  let best: WordMatchCandidate | null = null;
  const maxStart = Math.min(maxStartOffset, Math.max(0, unconsumed.length - 1));

  for (let start = 0; start <= maxStart; start++) {
    const avail = unconsumed.length - start;
    for (const cand of candidates) {
      const len = cand.units.length;
      if (len === 0) continue;
      const lensToTry: number[] = [];
      if (exactEndOffset !== undefined) {
        const spanLength = exactEndOffset - start;
        if (
          spanLength > 0 &&
          spanLength <= avail &&
          Math.abs(spanLength - len) <= 2
        ) {
          lensToTry.push(spanLength);
        }
      } else {
        if (avail < minimumTokensForWordMatch(len)) continue;
        if (avail >= len) {
          lensToTry.push(len);
          if (len >= 4) lensToTry.push(len - 1);
        }
        if (avail >= len + 1) {
          lensToTry.push(len + 1);
          if (len > 1 && len < 4) lensToTry.push(len - 1);
          if (len >= 6) lensToTry.push(len - 2);
        } else if (avail === len - 1 && len <= 2) {
          lensToTry.push(avail);
        }
      }
      if (lensToTry.length === 0) continue;
      for (const sliceLen of lensToTry) {
        if (
          hasDisallowedInternalPauseGap(
            unconsumed,
            start,
            start + sliceLen,
            timing,
            cand.units,
          )
        ) {
          continue;
        }
        const obsIds = unconsumed
          .slice(start, start + sliceLen)
          .map((t) => t.id);
        const sim = normalizedSimilarity(obsIds, cand.units);
        if (
          !best ||
          sim > best.similarity + 0.005 ||
          (Math.abs(sim - best.similarity) <= 0.005 && start < best.startOffset)
        ) {
          best = {
            similarity: sim,
            startOffset: start,
            endOffset: start + sliceLen,
            matchedWaqfForm: cand.isWaqf,
          };
        }
      }
    }
  }
  return best;
}

function buildAlignedWord(
  word: ExpectedStreamWord,
  tokens: readonly TajweedFormerDecodedToken[],
  absStart: number,
  absEnd: number,
  similarity: number,
  matchedWaqfForm: boolean,
): TajweedFormerAlignedWord {
  const slice = tokens.slice(absStart, absEnd);
  const firstMs = slice[0]?.firstMs ?? 0;
  const lastMs = slice[slice.length - 1]?.lastMs ?? firstMs;
  return {
    surah: word.surah,
    ayah: word.ayah,
    wordIndex: word.wordIndex,
    ref: word.ref,
    location: word.location,
    similarity,
    firstTokenIndex: absStart,
    lastTokenIndex: Math.max(absStart, absEnd - 1),
    firstMs,
    lastMs,
    observedTokens: slice,
    matchedWaqfForm,
  };
}

function matchThresholdForStrictness(
  strictness: MemorizationStrictness,
): number {
  // Keep word tracking responsive in medium/strict (0.64) so a 7-phoneme word
  // with 2 greedy CTC token glitches (5/7 = 0.714, e.g. `عَلَيْهَا`) is still
  // matched and handed to the calibrated CTC LLR judge instead of falsely marked
  // `omitted_word`. Real pronunciation/Tajweed strictness lives in the judge.
  if (strictness === "easy") return 0.62;
  return 0.64;
}

function phraseEvidence(
  words: readonly ExpectedStreamWord[],
  start: number,
  tokens: readonly TajweedFormerDecodedToken[],
  threshold: number,
  maxWords = words.length - start,
  timing?: StreamAlignmentTiming,
): { count: number; score: number; pending: boolean } {
  let offset = 0;
  let count = 0;
  let score = 0;
  for (let i = start; i < words.length && count < maxWords; i++) {
    const remaining = tokens.slice(offset);
    if (remaining.length < minimumTokensForWordMatch(words[i].units.length)) {
      return { count, score, pending: true };
    }
    const match = bestMatchForWord(remaining, words[i], 0, undefined, timing);
    if (!match || match.similarity < threshold) {
      return { count, score, pending: false };
    }
    count++;
    score += match.similarity;
    offset += match.endOffset;
  }
  return { count, score, pending: false };
}

/** Check the word at the boundary of the candidate we would actually commit. */
function consecutiveWordEvidence(
  tokens: readonly TajweedFormerDecodedToken[],
  endOffset: number,
  nextWord: ExpectedStreamWord | undefined,
  threshold: number,
  timing?: StreamAlignmentTiming,
): "confirmed" | "pending" | "rejected" {
  if (!nextWord) return "rejected";
  const longestForm = Math.max(
    nextWord.units.length,
    ...(nextWord.forms?.map(({ units }) => units.length) ?? []),
  );
  const remaining = tokens.slice(endOffset, endOffset + longestForm + 1);
  const next = bestMatchForWord(remaining, nextWord, 0, undefined, timing);
  if (next && next.similarity >= threshold) return "confirmed";
  return remaining.length < longestForm ? "pending" : "rejected";
}

type NoisyLookahead = {
  matches: [WordMatchCandidate, WordMatchCandidate, WordMatchCandidate] | null;
  pending: boolean;
};

/**
 * Recover from an uncertain one-word gap only when three consecutive words
 * support it. Try neighboring cuts around the first greedy boundary so that
 * one word cannot make the next unrecognizable by taking its first token.
 */
function recoverNoisyLookahead(
  tokens: readonly TajweedFormerDecodedToken[],
  words: readonly ExpectedStreamWord[],
  start: number,
  anchor: WordMatchCandidate,
  threshold: number,
  anchorThreshold: number,
  timing?: StreamAlignmentTiming,
): NoisyLookahead {
  const firstWord = words[start];
  const middleWord = words[start + 1];
  const lastWord = words[start + 2];
  if (!middleWord || !lastWord) return { matches: null, pending: false };

  const middleLengths = Array.from(
    new Set(
      [middleWord.units, ...(middleWord.forms?.map(({ units }) => units) ?? [])]
        .flatMap(({ length }) => [
          length - 2,
          length - 1,
          length,
          length + 1,
          length + 2,
        ])
        .filter((length) => length >= 2),
    ),
  );
  const firstTokens = tokens.slice(anchor.startOffset, anchor.endOffset + 1);
  let best: NoisyLookahead["matches"] = null;
  let bestScore = -Infinity;
  let pending = false;
  for (const adjustment of [-1, 0, 1]) {
    const firstEnd = anchor.endOffset + adjustment;
    const first = bestMatchForWord(
      firstTokens,
      firstWord,
      0,
      firstEnd - anchor.startOffset,
      timing,
    );
    if (!first || first.similarity < anchorThreshold) continue;

    for (const length of middleLengths) {
      const middleEnd = firstEnd + length;
      if (middleEnd > tokens.length) continue;
      const middle = bestMatchForWord(
        tokens.slice(firstEnd, middleEnd),
        middleWord,
        0,
        length,
        timing,
      );
      if (!middle || middle.similarity < threshold) continue;

      const confirmation = consecutiveWordEvidence(
        tokens,
        middleEnd,
        lastWord,
        anchorThreshold,
        timing,
      );
      if (confirmation !== "confirmed") {
        pending ||= confirmation === "pending";
        continue;
      }
      const last = bestMatchForWord(
        tokens.slice(middleEnd),
        lastWord,
        0,
        undefined,
        timing,
      );
      if (!last) continue;
      const score = first.similarity + middle.similarity + last.similarity;
      if (score <= bestScore) continue;
      bestScore = score;
      best = [
        { ...first, startOffset: anchor.startOffset, endOffset: firstEnd },
        { ...middle, startOffset: firstEnd, endOffset: middleEnd },
        {
          ...last,
          startOffset: middleEnd,
          endOffset: middleEnd + last.endOffset,
        },
      ];
    }
  }
  return { matches: best, pending };
}

function hasHighConfidenceCurrentWordPrefix(
  tokens: readonly TajweedFormerDecodedToken[],
  word: ExpectedStreamWord,
  lookaheadStartOffset: number,
): boolean {
  if (lookaheadStartOffset <= 0) return false;
  const forms = [
    word.units,
    ...(word.forms?.map((form) => form.units) ?? []),
  ];
  const matchesOnset = (tok: TajweedFormerDecodedToken | undefined) =>
    tok !== undefined &&
    (tok.confidence ?? 0) >= 0.9 &&
    forms.some((units) => units.length > 0 && units[0] === tok.id);
  // A confident canonical onset proves the word was attempted, but not that it
  // was correct; preserve that ambiguity instead of calling it omitted/wrong.
  // Also tolerate a single leftover trailing short vowel from the prior word.
  if (matchesOnset(tokens[0])) return true;
  if (
    lookaheadStartOffset >= 2 &&
    tokens[0] !== undefined &&
    SHORT_VOWEL_TOKEN_IDS.has(tokens[0].id) &&
    matchesOnset(tokens[1])
  ) {
    return true;
  }
  return false;
}

function rewindStartIndex(
  words: readonly ExpectedStreamWord[],
  cursor: number,
): number {
  if (words.length === 0 || cursor <= 0) return 0;
  const currentIndex = Math.min(cursor, words.length - 1);
  let start = currentIndex;
  let priorAyahs = 0;
  let ayahKey = `${words[currentIndex].surah}:${words[currentIndex].ayah}`;

  while (start > 0) {
    const previous = words[start - 1];
    const previousKey = `${previous.surah}:${previous.ayah}`;
    if (previousKey !== ayahKey) {
      priorAyahs += 1;
      if (priorAyahs > MAX_REWIND_PRIOR_AYAHS) break;
      ayahKey = previousKey;
    }
    start -= 1;
  }
  return start;
}

function hasPlausiblePartialRewind(
  words: readonly ExpectedStreamWord[],
  startIndex: number,
  cursor: number,
  tokens: readonly TajweedFormerDecodedToken[],
  rewindEligibleLocations?: ReadonlySet<string>,
): boolean {
  if (tokens.length < 3) return false;
  const observed = tokens.map((token) => token.id);

  for (let idx = cursor - 1; idx >= startIndex; idx--) {
    const word = words[idx];
    if (
      rewindEligibleLocations &&
      !rewindEligibleLocations.has(word.location)
    ) {
      continue;
    }
    const candidates = [
      word.units,
      ...(word.forms?.map((form) => form.units) ?? []),
    ];
    for (const units of candidates) {
      const minimumFullMatchLength = minimumTokensForWordMatch(units.length);
      if (units.length < 3 || observed.length >= minimumFullMatchLength) {
        continue;
      }
      const probeLength = Math.min(observed.length, units.length);
      if (
        normalizedSimilarity(
          observed.slice(0, probeLength),
          units.slice(0, probeLength),
        ) >= 0.72
      ) {
        return true;
      }
    }
  }
  return false;
}

type IneligibleHistoryEvidence =
  | {
      action: "wait";
      startIndex: number;
      resumeIndex?: number | null;
    }
  | {
      action: "discard";
      startIndex: number;
      endOffset: number;
      resumeIndex?: number | null;
      reason?: string;
    };

function isPlausibleWordPrefix(
  tokens: readonly TajweedFormerDecodedToken[],
  word: ExpectedStreamWord,
  minSimilarity = 0.72,
): boolean {
  if (tokens.length === 0) return false;
  const observed = tokens.map((token) => token.id);
  const candidates = [
    word.units,
    ...(word.forms?.map((form) => form.units) ?? []),
  ];
  for (const units of candidates) {
    if (units.length === 0 || observed.length > units.length) continue;
    if (
      normalizedSimilarity(observed, units.slice(0, observed.length)) >=
      minSimilarity
    ) {
      return true;
    }
  }
  return false;
}

function findPausedPrefixLength(
  tokens: readonly TajweedFormerDecodedToken[],
  word: ExpectedStreamWord,
  maxPrefixLength: number,
): number | null {
  const limit = Math.min(tokens.length - 1, maxPrefixLength);
  for (let p = 1; p <= limit; p++) {
    const prevMs = tokens[p - 1]?.lastMs;
    const nextMs = tokens[p]?.firstMs;
    if (
      prevMs !== undefined &&
      nextMs !== undefined &&
      nextMs - prevMs >= INELIGIBLE_HISTORY_SILENCE_MS
    ) {
      const minSim = p <= 3 ? 0.5 : 0.72;
      if (isPlausibleWordPrefix(tokens.slice(0, p), word, minSim)) {
        return p;
      }
      return null;
    }
  }
  return null;
}

function isIneligibleHistoryTimedOut(
  tokens: readonly TajweedFormerDecodedToken[],
  timing?: StreamAlignmentTiming,
): boolean {
  const nowMs = timing?.nowMs;
  const lastSettledMs = tokens[tokens.length - 1]?.lastMs;
  if (nowMs === undefined || lastSettledMs === undefined) return false;
  const elapsedSinceLastToken = nowMs - lastSettledMs;
  return (
    (timing?.isSilence === true &&
      elapsedSinceLastToken >= INELIGIBLE_HISTORY_SILENCE_MS) ||
    elapsedSinceLastToken >= INELIGIBLE_HISTORY_STALL_MS
  );
}

function evaluateIneligibleChain(
  words: readonly ExpectedStreamWord[],
  startIndex: number,
  cursor: number,
  tokens: readonly TajweedFormerDecodedToken[],
  firstEndOffset: number,
  rewindEligibleLocations: ReadonlySet<string>,
  timing: StreamAlignmentTiming | undefined,
  isContinuation: boolean,
): IneligibleHistoryEvidence | null {
  let endOffset = firstEndOffset;
  let matchedWords = 1;
  let matchedEligibleWord = false;
  let pendingNextWord = false;
  let pendingNextIndex = -1;

  for (let nextIndex = startIndex + 1; nextIndex < cursor; nextIndex++) {
    const nextWord = words[nextIndex];
    const remaining = tokens.slice(endOffset);
    if (remaining.length < minimumTokensForWordMatch(nextWord.units.length)) {
      pendingNextWord = true;
      pendingNextIndex = nextIndex;
      break;
    }
    const nextMatch = bestMatchForWord(
      remaining,
      nextWord,
      0,
      undefined,
      timing,
    );
    if (!nextMatch || nextMatch.similarity < 0.78) break;
    endOffset += nextMatch.endOffset;
    matchedWords += 1;
    matchedEligibleWord ||= rewindEligibleLocations.has(nextWord.location);
  }

  const hasEnoughEvidence =
    isContinuation || matchedWords >= 2 || firstEndOffset >= 6;
  if (!hasEnoughEvidence) return null;

  // If an ignored occurrence begins in ineligible history but is still
  // continuing toward an eligible word, wait briefly — bounded by pause/
  // silence, no newer decode, and settled-word progress so stale tokens
  // never stall forever or consume a later continuation/eligible rewind.
  if (pendingNextWord && !matchedEligibleWord) {
    const nextWord =
      pendingNextIndex >= 0 ? words[pendingNextIndex] : undefined;
    const nextWordIsEligible =
      nextWord !== undefined && rewindEligibleLocations.has(nextWord.location);
    const remaining = tokens.slice(endOffset);
    const lastMatchedMs = tokens[endOffset - 1]?.lastMs;
    const firstRemainingMs = remaining[0]?.firstMs;

    if (
      lastMatchedMs !== undefined &&
      firstRemainingMs !== undefined &&
      firstRemainingMs - lastMatchedMs >= INELIGIBLE_HISTORY_SILENCE_MS
    ) {
      return {
        action: "discard",
        startIndex,
        endOffset,
        resumeIndex: null,
        reason: "ineligible_history_discarded_after_pause",
      };
    }

    if (isIneligibleHistoryTimedOut(tokens, timing)) {
      const abandonPendingPrefix =
        remaining.length > 0 &&
        nextWord !== undefined &&
        !nextWordIsEligible &&
        isPlausibleWordPrefix(remaining, nextWord);
      return {
        action: "discard",
        startIndex,
        endOffset: abandonPendingPrefix ? tokens.length : endOffset,
        resumeIndex: null,
        reason: "ineligible_history_discarded_on_silence",
      };
    }

    if (
      isContinuation ||
      matchedWords >= INELIGIBLE_HISTORY_MAX_PENDING_WORDS
    ) {
      return {
        action: "discard",
        startIndex,
        endOffset,
        resumeIndex: nextWordIsEligible ? null : pendingNextIndex,
        reason: "ineligible_history_discarded_progress_bound",
      };
    }

    return { action: "wait", startIndex, resumeIndex: null };
  }

  return {
    action: "discard",
    startIndex,
    endOffset,
    resumeIndex: null,
  };
}

function findIneligibleHistoryEvidence(
  words: readonly ExpectedStreamWord[],
  startIndex: number,
  cursor: number,
  tokens: readonly TajweedFormerDecodedToken[],
  threshold: number,
  rewindEligibleLocations: ReadonlySet<string>,
  timing?: StreamAlignmentTiming,
  resumeIndex: number | null = null,
): IneligibleHistoryEvidence | null {
  if (
    resumeIndex !== null &&
    resumeIndex >= startIndex &&
    resumeIndex < cursor &&
    !rewindEligibleLocations.has(words[resumeIndex].location)
  ) {
    const resumeWord = words[resumeIndex];
    const minLen = minimumTokensForWordMatch(resumeWord.units.length);
    const pausedPrefix = findPausedPrefixLength(tokens, resumeWord, minLen);
    if (pausedPrefix !== null) {
      return {
        action: "discard",
        startIndex: resumeIndex,
        endOffset: pausedPrefix,
        resumeIndex: null,
        reason: "ineligible_history_discarded_after_pause",
      };
    }

    if (tokens.length < minLen) {
      const minSim = tokens.length <= 3 ? 0.5 : 0.72;
      if (
        tokens.length === 0 ||
        isPlausibleWordPrefix(tokens, resumeWord, minSim)
      ) {
        if (isIneligibleHistoryTimedOut(tokens, timing)) {
          return {
            action: "discard",
            startIndex: resumeIndex,
            endOffset: tokens.length,
            resumeIndex: null,
            reason: "ineligible_history_discarded_on_silence",
          };
        }
        return {
          action: "wait",
          startIndex: resumeIndex,
          resumeIndex,
        };
      }
    } else {
      const continued = bestMatchForWord(
        tokens,
        resumeWord,
        0,
        undefined,
        timing,
      );
      if (continued && continued.similarity >= 0.78) {
        const result = evaluateIneligibleChain(
          words,
          resumeIndex,
          cursor,
          tokens,
          continued.endOffset,
          rewindEligibleLocations,
          timing,
          true,
        );
        if (result) return result;
      }
    }
  }

  for (let idx = cursor - 1; idx >= startIndex; idx--) {
    const word = words[idx];
    if (rewindEligibleLocations.has(word.location)) continue;
    const first = bestMatchForWord(tokens, word, 0, undefined, timing);
    if (!first || first.similarity < Math.max(0.9, threshold)) continue;

    const result = evaluateIneligibleChain(
      words,
      idx,
      cursor,
      tokens,
      first.endOffset,
      rewindEligibleLocations,
      timing,
      false,
    );
    if (result) return result;
  }
  return null;
}

/**
 * Advances streaming alignment over newly spoken tokens without ever blindly
 * revealing unrelated words. Holds on wrong/unrelated speech and advances only
 * on genuine phonetic matches or bounded 1–2 word skips.
 */
export function stepLockedWordAlignment(
  state: StreamAlignerState,
  expectedWords: readonly ExpectedStreamWord[],
  tokens: readonly TajweedFormerDecodedToken[],
  strictness: MemorizationStrictness,
  settledTokenCount?: number,
  captureDiagnostics = false,
  rewindEligibleLocations?: ReadonlySet<string>,
  timing?: StreamAlignmentTiming,
  activePageBounds?: ActivePageWordBounds | null,
): {
  nextState: StreamAlignerState;
  events: StreamAlignmentEvent[];
  diagnostic?: StreamAlignmentDiagnostic;
} {
  let cursor = state.cursor;
  let consumedTokens = Math.min(state.consumedTokens, tokens.length);
  let heldLocation = state.heldLocation;
  let ineligibleHistoryIndex = state.ineligibleHistoryIndex ?? null;
  const events: StreamAlignmentEvent[] = [];
  const threshold = matchThresholdForStrictness(strictness);
  const anchorThreshold = Math.max(0.76, threshold + 0.06);
  const eligibleRewindLocations = rewindEligibleLocations
    ? new Set(rewindEligibleLocations)
    : null;
  let trackedPageBounds = activePageBounds ?? null;
  const recordMatchedLocation = (word: ExpectedStreamWord) => {
    if (!eligibleRewindLocations) return;
    if (
      trackedPageBounds &&
      compareWordRef(word.ref, trackedPageBounds.last) > 0
    ) {
      // Forward recitation genuinely crossed off the previous physical page;
      // drop prior-page locations immediately so even a same-chunk utterance
      // cannot rewind back across the page boundary.
      for (const loc of Array.from(eligibleRewindLocations)) {
        const candidate = expectedWords.find((item) => item.location === loc);
        if (
          !candidate ||
          compareWordRef(candidate.ref, trackedPageBounds.last) <= 0
        ) {
          eligibleRewindLocations.delete(loc);
        }
      }
      trackedPageBounds = null;
    }
    eligibleRewindLocations.add(word.location);
  };
  const settledLimit =
    settledTokenCount !== undefined
      ? Math.max(0, Math.min(tokens.length, settledTokenCount))
      : tokens.length;
  const diagnostic: StreamAlignmentDiagnostic | undefined = captureDiagnostics
    ? {
        tokenCount: tokens.length,
        settledLimit,
        threshold,
        anchorThreshold,
        stateBefore: { ...state },
        stateAfter: { ...state },
        events: [],
        iterations: [],
        iterationsTruncated: false,
      }
    : undefined;

  let guard = 0;
  while (
    cursor <= expectedWords.length &&
    expectedWords.length > 0 &&
    guard < 24
  ) {
    guard += 1;
    const unconsumed = tokens.slice(consumedTokens);
    const atEnd = cursor === expectedWords.length;
    const cur = expectedWords[atEnd ? cursor - 1 : cursor];
    if (unconsumed.length < 2) break;

    // 1. Direct match on the current expected word (when already held on wrong
    // speech, scan across the full unconsumed tail so self-recovery matches
    // immediately without being blocked by trailing garbage tokens).
    const directMaxOffset =
      heldLocation === cur.location
        ? Math.min(
            HELD_RECOVERY_KEEP_TAIL,
            Math.max(2, unconsumed.length - Math.max(1, cur.units.length - 1)),
          )
        : 2;
    const directCandidate = atEnd
      ? null
      : bestMatchForWord(unconsumed, cur, directMaxOffset, undefined, timing);
    const settledUnconsumed = tokens.slice(
      consumedTokens,
      Math.max(consumedTokens, settledLimit),
    );
    // A weak match can place an unrelated fragment under the current word,
    // giving the acoustic judge an entirely wrong window. Confirm its boundary
    // with a strong consecutive word before advancing or judging it.
    const weakForwardEvidence =
      directCandidate &&
      directCandidate.similarity >= threshold &&
      directCandidate.similarity < anchorThreshold
        ? directCandidate.endOffset > settledUnconsumed.length
          ? "pending"
          : consecutiveWordEvidence(
              settledUnconsumed,
              directCandidate.endOffset,
              expectedWords[cursor + 1],
              anchorThreshold,
              timing,
            )
        : null;
    const direct =
      weakForwardEvidence === "pending" || weakForwardEvidence === "rejected"
        ? null
        : directCandidate;
    const diagnosticIteration:
      StreamAlignmentDiagnostic["iterations"][number] | undefined =
      diagnostic && diagnostic.iterations.length < MAX_DIAGNOSTIC_ITERATIONS
        ? {
            cursor,
            consumedTokens,
            current: summarizeDiagnosticWord(cur),
            direct: summarizeDiagnosticCandidate(directCandidate, unconsumed),
            lookahead: [],
            decisions: [],
          }
        : undefined;
    if (diagnostic && diagnosticIteration) {
      diagnostic.iterations.push(diagnosticIteration);
    } else if (diagnostic) {
      diagnostic.iterationsTruncated = true;
    }
    const noteDecision = (
      type: StreamAlignmentEvent["type"] | "hold",
      word: ExpectedStreamWord,
      reason: string,
    ) => {
      diagnosticIteration?.decisions.push({
        type,
        location: word.location,
        reason,
      });
    };
    if (
      !atEnd &&
      isPrematureMaddAaredMatch(cur, directCandidate, unconsumed, threshold, timing)
    ) {
      noteDecision("hold", cur, "awaiting_madd_aared_final_consonant");
      break;
    }
    if (direct && direct.similarity >= threshold && direct.startOffset === 0) {
      if (cursor > 0 && direct.similarity >= 0.9) {
        const forward = phraseEvidence(
          expectedWords,
          cursor,
          unconsumed,
          0.78,
          expectedWords.length - cursor,
          timing,
        );
        const rewindStart = rewindStartIndex(expectedWords, cursor);
        let bestIndex = -1;
        let bestEvidence: ReturnType<typeof phraseEvidence> | null = null;
        let ambiguous = false;
        for (let idx = cursor - 1; idx >= rewindStart; idx--) {
          const word = expectedWords[idx];
          if (
            eligibleRewindLocations &&
            !eligibleRewindLocations.has(word.location)
          ) {
            continue;
          }
          const first = bestMatchForWord(unconsumed, word, 0, undefined, timing);
          if (!first || first.similarity < 0.9) continue;
          const candidate = phraseEvidence(
            expectedWords,
            idx,
            unconsumed,
            0.78,
            expectedWords.length - idx,
            timing,
          );
          // When the expected next word already matched directly at offset 0,
          // never jump backward on a single word (e.g. a shared prefix like
          // `شَطْرَ` vs `شَطْرَهُۥ`); require at least two consecutive words
          // strictly beating the forward path.
          if (candidate.count >= 2 && candidate.count > forward.count) {
            if (
              !bestEvidence ||
              candidate.count > bestEvidence.count ||
              (candidate.count === bestEvidence.count &&
                candidate.score > bestEvidence.score + 0.05)
            ) {
              bestIndex = idx;
              bestEvidence = candidate;
            } else if (
              candidate.count === bestEvidence.count &&
              Math.abs(candidate.score - bestEvidence.score) <= 0.05
            ) {
              ambiguous = true;
            }
          }
        }
        if (bestIndex >= 0 && !ambiguous) {
          const word = expectedWords[bestIndex];
          const match = bestMatchForWord(
            unconsumed,
            word,
            0,
            undefined,
            timing,
          )!;
          const absEnd = consumedTokens + match.endOffset;
          events.push({
            type: "retry",
            word,
            aligned: buildAlignedWord(
              word,
              tokens,
              consumedTokens,
              absEnd,
              match.similarity,
              match.matchedWaqfForm,
            ),
          });
          noteDecision("retry", word, "bounded_rewind_won");
          consumedTokens = absEnd;
          cursor = bestIndex + 1;
          heldLocation = null;
          continue;
        }
        if (ambiguous) break;
      }
      const absStart = consumedTokens + direct.startOffset;
      const absEnd = consumedTokens + direct.endOffset;
      events.push({
        type: "match",
        word: cur,
        aligned: buildAlignedWord(
          cur,
          tokens,
          absStart,
          absEnd,
          direct.similarity,
          direct.matchedWaqfForm,
        ),
      });
      recordMatchedLocation(cur);
      noteDecision("match", cur, "direct_match");
      consumedTokens = absEnd;
      cursor += 1;
      heldLocation = null;
      ineligibleHistoryIndex = null;
      continue;
    }

    // 2. Check rewind / self-correction through the current ayah and up to two
    // prior ayahs. Rewinding moves `cursor` back so the repeated phrase is
    // attributed to its original locations and timestamps.
    if (cursor > 0 || (heldLocation === cur.location && trackedPageBounds)) {
      const rewindStart = rewindStartIndex(expectedWords, cursor);
      const maxBack = cursor - rewindStart;
      const rewindThreshold = Math.max(0.78, anchorThreshold);
      let nearRewind: { idx: number; match: WordMatchCandidate } | null = null;

      // 2a. Immediate 1-2 word retry (single word is unambiguous right behind cursor)
      for (let back = 1; back <= Math.min(2, cursor); back++) {
        const idx = cursor - back;
        const prevWord = expectedWords[idx];
        if (
          eligibleRewindLocations &&
          !eligibleRewindLocations.has(prevWord.location)
        ) {
          continue;
        }
        // After a hold, an actual retry may start beyond the stale tail, just
        // like a clean retry of the current word. Require stronger settled
        // evidence for matches found beyond the ordinary two-unit offset.
        const prevMatch = bestMatchForWord(
          unconsumed,
          prevWord,
          heldLocation === cur.location ? directMaxOffset : 2,
          undefined,
          timing,
        );
        if (
          prevMatch &&
          prevMatch.similarity >= rewindThreshold &&
          (prevMatch.startOffset <= 2 ||
            (prevMatch.similarity >= 0.9 &&
              prevMatch.endOffset <= settledUnconsumed.length)) &&
          (!direct ||
            direct.similarity < threshold ||
            prevMatch.startOffset < direct.startOffset) &&
          (prevWord.units.length >= 3 || back === 1)
        ) {
          if (
            !nearRewind ||
            prevMatch.startOffset < nearRewind.match.startOffset
          ) {
            nearRewind = { idx, match: prevMatch };
          }
        }
      }

      // 2b. Deeper rewind (3+ words back, bounded to the current + two prior ayahs):
      // prefer the candidate matching EARLIEST in `unconsumed` (smallest startOffset),
      // requiring a 2-word consecutive phrase match (or a >= 6-unit word when held).
      const rewindMaxOffset =
        heldLocation !== null
          ? Math.min(10, Math.max(2, unconsumed.length - 4))
          : 3;
      let bestRewind: {
        idx: number;
        startOffset: number;
        score: number;
        m1: WordMatchCandidate;
        m2: WordMatchCandidate | null;
      } | null = null;
      let pendingRewind = false;

      for (let back = 3; back <= maxBack; back++) {
        const idx = cursor - back;
        const w1 = expectedWords[idx];
        if (
          eligibleRewindLocations &&
          !eligibleRewindLocations.has(w1.location)
        ) {
          continue;
        }
        const m1 = bestMatchForWord(
          unconsumed,
          w1,
          rewindMaxOffset,
          undefined,
          timing,
        );
        if (!m1 || m1.similarity < rewindThreshold) continue;
        if (
          direct &&
          direct.similarity >= threshold &&
          (m1.startOffset > direct.startOffset ||
            (m1.startOffset === direct.startOffset &&
              m1.similarity <= direct.similarity))
        )
          continue;

        const w2 = expectedWords[idx + 1];
        const after1 = unconsumed.slice(m1.endOffset);
        const m2 =
          w2 &&
          (!eligibleRewindLocations ||
            eligibleRewindLocations.has(w2.location)) &&
          after1.length >= minimumTokensForWordMatch(w2.units.length)
            ? bestMatchForWord(after1, w2, 2, undefined, timing)
            : null;

        if (
          m1.startOffset <= 2 &&
          m1.similarity >= rewindThreshold &&
          w2 &&
          (!eligibleRewindLocations ||
            eligibleRewindLocations.has(w2.location)) &&
          after1.length < minimumTokensForWordMatch(w2.units.length)
        ) {
          pendingRewind = true;
        }

        if (m2 && m2.similarity >= threshold) {
          const score = (m1.similarity + m2.similarity) / 2 + 0.2;
          if (
            !bestRewind ||
            m1.startOffset < bestRewind.startOffset ||
            (m1.startOffset === bestRewind.startOffset &&
              score > bestRewind.score)
          ) {
            bestRewind = { idx, startOffset: m1.startOffset, score, m1, m2 };
          }
          continue;
        }
      }

      if (
        pendingRewind &&
        !bestRewind &&
        nearRewind &&
        nearRewind.match.startOffset > 0
      )
        break;
      if (
        (nearRewind &&
          (!bestRewind ||
            nearRewind.match.startOffset < bestRewind.startOffset)) ||
        (heldLocation === cur.location && trackedPageBounds)
      ) {
        // A previously read word may be the prefix of the current word or
        // a later phrase on this page. Do not commit the short retry while
        // the longer candidate is still arriving.
        const candidateStart = nearRewind?.match.startOffset ?? 0;
        let longerCandidatePending = false;
        let forwardRecovery: {
          index: number;
          startOffset: number;
          matches: WordMatchCandidate[];
        } | null = null;
        let competingRecovery = false;
        const maxFutureIndex = trackedPageBounds
          ? expectedWords.findIndex(
              (word, index) =>
                index >= cursor &&
                compareWordRef(word.ref, trackedPageBounds!.last) > 0,
            )
          : cursor + 1;
        const endIndex =
          maxFutureIndex < 0 ? expectedWords.length : maxFutureIndex;
        const paused =
          timing?.isSilence === true &&
          timing.nowMs !== undefined &&
          timing.silenceStartMs != null &&
          timing.nowMs - timing.silenceStartMs >= 1050;
        for (let index = cursor; index < endIndex; index++) {
          const candidate = expectedWords[index];
          if (index > cursor && !trackedPageBounds) break;
          if (
            trackedPageBounds &&
            compareWordRef(candidate.ref, trackedPageBounds.first) < 0
          )
            continue;
          const forms = [
            candidate.units,
            ...(candidate.forms?.map((form) => form.units) ?? []),
          ];
          const lastStart =
            index > cursor && heldLocation
              ? Math.min(
                  settledUnconsumed.length - 1,
                  candidateStart + HELD_RECOVERY_KEEP_TAIL,
                )
              : candidateStart;
          for (let start = candidateStart; start <= lastStart; start++) {
            // For the current expected word (`index === cursor`), inspect the
            // full `unconsumed` frontier (matching `nearRewind`'s token view)
            // and allow 2-unit prefixes so a short prior word (`مِّن` [25, 32])
            // never steals the opening of a longer expected word (`مِّثۡلِهِۦ`).
            const fragment =
              index === cursor && nearRewind
                ? unconsumed.slice(start)
                : settledUnconsumed.slice(start);
            const minPrefix =
              index === cursor && nearRewind
                ? Math.max(2, nearRewind.match.endOffset - candidateStart)
                : Math.max(
                    3,
                    nearRewind ? nearRewind.match.endOffset - candidateStart : 3,
                  );
            for (const units of forms) {
              const prefixLength = Math.min(fragment.length, units.length);
              if (prefixLength < minPrefix) continue;
              if (
                normalizedSimilarity(
                  fragment.slice(0, prefixLength).map((token) => token.id),
                  units.slice(0, prefixLength),
                ) < FORWARD_RECOVERY_WORD_SIMILARITY
              )
                continue;
              if (fragment.length < units.length) {
                if (start === candidateStart && !paused)
                  longerCandidatePending = true;
                continue;
              }
              if (index === cursor || !heldLocation) continue;
              const matches: WordMatchCandidate[] = [];
              let offset = start;
              for (let step = 0; step < 3 && index + step < endIndex; step++) {
                const match = bestMatchForWord(
                  settledUnconsumed.slice(offset),
                  expectedWords[index + step],
                  0,
                  undefined,
                  timing,
                );
                if (!match || match.similarity < FORWARD_RECOVERY_WORD_SIMILARITY)
                  break;
                matches.push({
                  ...match,
                  startOffset: offset,
                  endOffset: offset + match.endOffset,
                });
                offset += match.endOffset;
              }
              const meanSim =
                matches.length === 3
                  ? (matches[0].similarity +
                      matches[1].similarity +
                      matches[2].similarity) /
                    3
                  : 0;
              if (
                matches.length === 3 &&
                meanSim >= FORWARD_RECOVERY_MEAN_SIMILARITY
              ) {
                if (forwardRecovery && forwardRecovery.index !== index) {
                  competingRecovery = true;
                } else if (
                  !forwardRecovery ||
                  start < forwardRecovery.startOffset
                ) {
                  forwardRecovery = { index, startOffset: start, matches };
                }
              } else if (
                start === candidateStart &&
                matches.length > 0 &&
                !paused &&
                settledUnconsumed.length - candidateStart < 48
              ) {
                // The longer word already differs from the near retry. Retain
                // a bounded window for a repetition and following words.
                longerCandidatePending = true;
              }
            }
          }
        }
        if (
          forwardRecovery &&
          !competingRecovery &&
          (!bestRewind ||
            forwardRecovery.startOffset <= bestRewind.startOffset + 2)
        ) {
          const recoveryStart = forwardRecovery.index;
          for (let step = 0; step < forwardRecovery.matches.length; step++) {
            const match = forwardRecovery.matches[step];
            const recovered = expectedWords[recoveryStart + step];
            events.push({
              type: "match",
              word: recovered,
              aligned: buildAlignedWord(
                recovered,
                tokens,
                consumedTokens + match.startOffset,
                consumedTokens + match.endOffset,
                match.similarity,
                match.matchedWaqfForm,
              ),
              ...(step === 0
                ? { unverifiedBefore: cur, forwardRecovery: true }
                : {}),
            });
            recordMatchedLocation(recovered);
            noteDecision("match", recovered, "same_page_forward_recovery");
          }
          consumedTokens += forwardRecovery.matches[2].endOffset;
          cursor = recoveryStart + 3;
          heldLocation = null;
          ineligibleHistoryIndex = null;
          continue;
        }
        if (
          !bestRewind &&
          (longerCandidatePending || competingRecovery)
        ) {
          noteDecision("hold", cur, "forward_phrase_awaiting_evidence");
          break;
        }
        if (
          nearRewind &&
          (!bestRewind ||
            nearRewind.match.startOffset < bestRewind.startOffset)
        ) {
          const word = expectedWords[nearRewind.idx];
          const absStart = consumedTokens + nearRewind.match.startOffset;
          const absEnd = consumedTokens + nearRewind.match.endOffset;
          events.push({
            type: "retry",
            word,
            aligned: buildAlignedWord(
              word,
              tokens,
              absStart,
              absEnd,
              nearRewind.match.similarity,
              nearRewind.match.matchedWaqfForm,
            ),
          });
          noteDecision("retry", word, "near_rewind_won");
          consumedTokens = absEnd;
          cursor = nearRewind.idx + 1;
          heldLocation = null;
          ineligibleHistoryIndex = null;
          continue;
        }
      }

      if (bestRewind) {
        const w1 = expectedWords[bestRewind.idx];
        const absStart1 = consumedTokens + bestRewind.m1.startOffset;
        const absEnd1 = consumedTokens + bestRewind.m1.endOffset;
        events.push({
          type: "retry",
          word: w1,
          aligned: buildAlignedWord(
            w1,
            tokens,
            absStart1,
            absEnd1,
            bestRewind.m1.similarity,
            bestRewind.m1.matchedWaqfForm,
          ),
        });
        noteDecision("retry", w1, "deep_rewind_won");
        if (bestRewind.m2) {
          const w2 = expectedWords[bestRewind.idx + 1];
          const absStart2 = absEnd1 + bestRewind.m2.startOffset;
          const absEnd2 = absEnd1 + bestRewind.m2.endOffset;
          events.push({
            type: "retry",
            word: w2,
            aligned: buildAlignedWord(
              w2,
              tokens,
              absStart2,
              absEnd2,
              bestRewind.m2.similarity,
              bestRewind.m2.matchedWaqfForm,
            ),
          });
          noteDecision("retry", w2, "deep_rewind_consecutive_match");
          consumedTokens = absEnd2;
          cursor = bestRewind.idx + 2;
        } else {
          consumedTokens = absEnd1;
          cursor = bestRewind.idx + 1;
        }
        heldLocation = null;
        ineligibleHistoryIndex = null;
        continue;
      }
      if (pendingRewind) break;

      if (
        hasPlausiblePartialRewind(
          expectedWords,
          rewindStart,
          cursor,
          settledUnconsumed,
          eligibleRewindLocations ?? undefined,
        )
      ) {
        break;
      }

      if (eligibleRewindLocations) {
        const ineligibleHistory = findIneligibleHistoryEvidence(
          expectedWords,
          rewindStart,
          cursor,
          settledUnconsumed,
          rewindThreshold,
          eligibleRewindLocations,
          timing,
          ineligibleHistoryIndex,
        );
        if (ineligibleHistory?.action === "wait") {
          ineligibleHistoryIndex = ineligibleHistory.resumeIndex ?? null;
          noteDecision(
            "hold",
            expectedWords[ineligibleHistory.startIndex],
            "ineligible_history_awaiting_boundary",
          );
          break;
        }
        if (ineligibleHistory?.action === "discard") {
          ineligibleHistoryIndex = ineligibleHistory.resumeIndex ?? null;
          noteDecision(
            "hold",
            expectedWords[ineligibleHistory.startIndex],
            ineligibleHistory.reason ?? "ineligible_history_discarded",
          );
          consumedTokens += ineligibleHistory.endOffset;
          continue;
        }
        ineligibleHistoryIndex = null;
      }
    }

    if (direct && direct.similarity >= threshold) {
      const absStart = consumedTokens + direct.startOffset;
      const absEnd = consumedTokens + direct.endOffset;
      events.push({
        type: "match",
        word: cur,
        aligned: buildAlignedWord(
          cur,
          tokens,
          absStart,
          absEnd,
          direct.similarity,
          direct.matchedWaqfForm,
        ),
      });
      recordMatchedLocation(cur);
      noteDecision("match", cur, "offset_direct_match");
      consumedTokens = absEnd;
      cursor += 1;
      heldLocation = null;
      ineligibleHistoryIndex = null;
      continue;
    }

    if (atEnd) break;

    // 3. Lookahead for 1-2 skipped/replaced words or 3+ skipped passage
    // Only evaluate settled tokens so an in-flight half-spoken word never
    // prematurely fires omitted_word or wrong_word.
    const maxLookaheadOffset = Math.min(
      Math.max(0, settledUnconsumed.length - 2),
      cur.units.length + 8,
    );
    let anchored = false;
    let awaitingLookaheadConfirmation = false;
    for (let k = 1; k <= 3 && cursor + k < expectedWords.length; k++) {
      const ahead = expectedWords[cursor + k];
      if (settledUnconsumed.length < ahead.units.length) {
        diagnosticIteration?.lookahead.push({
          distance: k,
          expected: summarizeDiagnosticWord(ahead),
          candidate: null,
          status: "insufficient_tokens",
        });
        continue;
      }
      const aheadMatch = bestMatchForWord(
        settledUnconsumed,
        ahead,
        Math.max(0, maxLookaheadOffset),
        undefined,
        timing,
      );
      const confirmation =
        aheadMatch &&
        aheadMatch.similarity >= anchorThreshold &&
        ahead.units.length >= 2
          ? consecutiveWordEvidence(
              settledUnconsumed,
              aheadMatch.endOffset,
              expectedWords[cursor + k + 1],
              threshold,
              timing,
            )
          : null;
      diagnosticIteration?.lookahead.push({
        distance: k,
        expected: summarizeDiagnosticWord(ahead),
        candidate: summarizeDiagnosticCandidate(aheadMatch, settledUnconsumed),
        status:
          confirmation === "confirmed"
            ? "anchor"
            : confirmation === "pending"
              ? "awaiting_confirmation"
              : "below_threshold",
      });
      if (
        k === 1 &&
        aheadMatch &&
        confirmation &&
        confirmation !== "confirmed"
      ) {
        const recovery = recoverNoisyLookahead(
          settledUnconsumed,
          expectedWords,
          cursor + 1,
          aheadMatch,
          threshold,
          anchorThreshold,
          timing,
        );
        if (recovery.matches) {
          for (let index = 0; index < recovery.matches.length; index++) {
            const match = recovery.matches[index];
            const word = expectedWords[cursor + 1 + index];
            const aligned = buildAlignedWord(
              word,
              tokens,
              consumedTokens + match.startOffset,
              consumedTokens + match.endOffset,
              match.similarity,
              match.matchedWaqfForm,
            );
            if (index < 2) aligned.acousticEvidence = "uncertain";
            events.push({
              type: "match",
              word,
              aligned,
              ...(index === 0 ? { unverifiedBefore: cur } : {}),
            });
            recordMatchedLocation(word);
            noteDecision(
              "match",
              word,
              "consecutive_recovery_after_unverified_word",
            );
          }
          consumedTokens += recovery.matches[2].endOffset;
          cursor += 4;
          heldLocation = null;
          anchored = true;
          break;
        }
        // Let a plausible nearby path finish before considering a farther skip.
        if (recovery.pending) {
          awaitingLookaheadConfirmation = true;
          break;
        }
      }
      if (confirmation === "pending") awaitingLookaheadConfirmation = true;
      if (aheadMatch && confirmation === "confirmed") {
        if (k >= 3) {
          if (heldLocation !== cur.location) {
            events.push({ type: "skipped_passage", word: cur });
            noteDecision(
              "skipped_passage",
              cur,
              "lookahead_anchor_three_or_more_words_ahead",
            );
            heldLocation = cur.location;
          }
          // Trim stale tokens so retrying the skipped section matches immediately
          consumedTokens = Math.max(consumedTokens, settledLimit - 6);
          anchored = true;
          break;
        }

        // k is 1 or 2: distinguish clearly localized omissions/replacements
        // from ambiguous spans lacking reliable word-boundary evidence.
        const spokeBeforeAnchor =
          aheadMatch.startOffset >= Math.max(2, cur.units.length - 1);
        const uncertainCurrentWord = hasHighConfidenceCurrentWordPrefix(
          settledUnconsumed,
          cur,
          aheadMatch.startOffset,
        );
        const uncertainSecondWord =
          k === 2 &&
          hasHighConfidenceCurrentWordPrefix(
            settledUnconsumed,
            expectedWords[cursor + 1],
            aheadMatch.startOffset,
          );
        const ambiguousMultiWordGap =
          k >= 2 &&
          (aheadMatch.startOffset >= 2 ||
            uncertainCurrentWord ||
            uncertainSecondWord);
        const unverifiedBeforeWords: ExpectedStreamWord[] = [];
        for (let s = 0; s < k; s++) {
          const missed = expectedWords[cursor + s];
          if (ambiguousMultiWordGap) {
            unverifiedBeforeWords.push(missed);
            noteDecision(
              "hold",
              missed,
              "ambiguous_multi_word_gap_preserved_as_uncertain",
            );
          } else if (s === 0 && uncertainCurrentWord) {
            unverifiedBeforeWords.push(missed);
            noteDecision(
              "hold",
              missed,
              "current_word_prefix_preserved_as_uncertain",
            );
          } else if (s === 0 && spokeBeforeAnchor) {
            events.push({ type: "wrong", word: missed, hold: false });
            noteDecision(
              "wrong",
              missed,
              "settled_tokens_preceded_lookahead_anchor",
            );
          } else if (
            state.hasMatched ||
            events.some((e) => e.type === "match" || e.type === "retry")
          ) {
            events.push({ type: "omitted", word: missed });
            noteDecision(
              "omitted",
              missed,
              "lookahead_anchor_after_prior_match_without_spoken_prefix",
            );
          }
          // Otherwise the opening words never decoded after a late lock, which
          // is not evidence that the reciter left them out.
        }
        const absStart = consumedTokens + aheadMatch.startOffset;
        const absEnd = consumedTokens + aheadMatch.endOffset;
        events.push({
          type: "match",
          word: ahead,
          aligned: buildAlignedWord(
            ahead,
            tokens,
            absStart,
            absEnd,
            aheadMatch.similarity,
            aheadMatch.matchedWaqfForm,
          ),
          ...(unverifiedBeforeWords.length > 0
            ? {
                unverifiedBefore: unverifiedBeforeWords[0],
                unverifiedBeforeWords,
              }
            : {}),
        });
        recordMatchedLocation(ahead);
        noteDecision("match", ahead, "lookahead_anchor");
        consumedTokens = absEnd;
        cursor += k + 1;
        heldLocation = null;
        anchored = true;
        break;
      }
    }
    if (anchored) {
      if (heldLocation !== null) break;
      continue;
    }
    if (awaitingLookaheadConfirmation || weakForwardEvidence === "pending") {
      noteDecision(
        "hold",
        cur,
        awaitingLookaheadConfirmation
          ? "lookahead_awaiting_consecutive_word"
          : "weak_match_awaiting_consecutive_word",
      );
      break;
    }

    // 4. Unrelated / wrong speech (evaluated only on settled tokens): hold at
    // current word, emit ONE wrong_word, and keep a bounded sliding tail large
    // enough for 3-word same-page recovery when page bounds are available.
    const wrongTriggerLen = Math.max(6, cur.units.length + 4);
    if (settledUnconsumed.length >= wrongTriggerLen) {
      if (heldLocation !== cur.location) {
        events.push({ type: "wrong", word: cur, hold: true });
        noteDecision("wrong", cur, "settled_unrelated_speech_threshold");
        heldLocation = cur.location;
      }
      const keepTail = trackedPageBounds
        ? HELD_RECOVERY_KEEP_TAIL
        : Math.min(8, Math.max(4, cur.units.length));
      if (settledUnconsumed.length > keepTail + 2) {
        consumedTokens = settledLimit - keepTail;
      }
    }
    break;
  }

  const nextState: StreamAlignerState = {
    cursor,
    consumedTokens,
    heldLocation,
    hasMatched:
      state.hasMatched ||
      events.some((e) => e.type === "match" || e.type === "retry"),
    ...(ineligibleHistoryIndex !== null ? { ineligibleHistoryIndex } : {}),
  };
  if (diagnostic) {
    diagnostic.stateAfter = { ...nextState };
    diagnostic.events = events.map((event) => ({
      type: event.type,
      location: event.word.location,
    }));
  }
  return {
    nextState,
    events,
    diagnostic,
  };
}
