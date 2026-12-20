import {
  DEFAULT_MEMORIZATION_STRICTNESS,
  type ActiveMistake,
  type GateEvent,
  type MemorizationErrorClass,
  type MemorizationStrictness,
  type MistakeClass,
  type RawCheckerUpdate,
  type RawPositionUpdate,
  type RevealStrategy,
  type WordRef,
} from "@/app/lib/recitation-tracker/types";
import {
  compareWordRef,
  formatVerseKey,
  formatWordLocation,
  mapTilawaWordToFurqanRef,
} from "@/app/lib/recitation-tracker/word-map";

/**
 * Maximum Phoneme Error Rate (35%) allowed on a locked retry of a blocked word,
 * aligned with `@tilawa/core` local tracker's `maxPer = 0.35` lock cutoff.
 */
const CLEAN_RETRY_MAX_PER = 0.35;

/**
 * Maximum recent normalized acoustic cost when resolving a red-marked word on
 * a rewind/retry pass (aligned with `@tilawa/core` `MISFIT_MAX_COST = 0.35`).
 */
const CLEAN_RETRY_MAX_COST = 0.35;

/**
 * Tighter cost ceiling when recovering a red-marked word in place without
 * cursor movement onto a new word.
 */
const CLEAN_RETRY_IN_PLACE_MAX_COST = 0.24;

/** Maximum PER allowed for immediate reveal under `quality-gated` strategy. */
const QUALITY_GATE_MAX_PER = 0.25;

/** Rising-edge cost jump that stages a word for confirmation instead of immediate reveal. */
const QUALITY_GATE_RISING_DELTA = 0.05;

/** Minimum fraction of `maxImmediateRevealCost` required before a rising-edge delta stages a word. */
const QUALITY_GATE_RISING_FLOOR_RATIO = 0.6;

export type AcousticSpikeThreshold = {
  minCost: number;
  minDelta: number;
  /** Optional sharper jump from a clean baseline (e.g. 0 -> 0.22 on a single wrong word). */
  sharpMinCost?: number;
  sharpMinDelta?: number;
};

export type StrictnessProfile = {
  minConfidence: number;
  maxImmediateRevealCost: number;
  acousticSpike: AcousticSpikeThreshold | null;
  markOnHoldAtWord: boolean;
  promoteSuspectedOnAdvance: boolean;
};

const STRICTNESS_PROFILES: Record<MemorizationStrictness, StrictnessProfile> = {
  easy: {
    minConfidence: 0.6,
    maxImmediateRevealCost: 0.32,
    acousticSpike: null,
    markOnHoldAtWord: false,
    promoteSuspectedOnAdvance: false,
  },
  medium: {
    minConfidence: 0.5,
    maxImmediateRevealCost: 0.26,
    acousticSpike: { minCost: 0.36, minDelta: 0.08 },
    markOnHoldAtWord: false,
    promoteSuspectedOnAdvance: false,
  },
  strict: {
    minConfidence: 0.42,
    maxImmediateRevealCost: 0.22,
    acousticSpike: {
      minCost: 0.29,
      minDelta: 0.06,
      sharpMinCost: 0.2,
      sharpMinDelta: 0.16,
    },
    markOnHoldAtWord: true,
    promoteSuspectedOnAdvance: true,
  },
};

/** Returns the calibration thresholds active for a given memorization strictness level. */
export function getStrictnessProfile(
  level: MemorizationStrictness,
): StrictnessProfile {
  return STRICTNESS_PROFILES[level];
}

function decrementRefBefore(ref: WordRef): WordRef | null {
  if (ref.word > 1) {
    return { surah: ref.surah, ayah: ref.ayah, word: ref.word - 1 };
  }
  if (ref.ayah > 1) {
    return {
      surah: ref.surah,
      ayah: ref.ayah - 1,
      word: Number.MAX_SAFE_INTEGER,
    };
  }
  if (ref.surah > 1) {
    return {
      surah: ref.surah - 1,
      ayah: Number.MAX_SAFE_INTEGER,
      word: Number.MAX_SAFE_INTEGER,
    };
  }
  return null;
}

const MEMORIZATION_ERROR_CLASSES: ReadonlySet<MemorizationErrorClass> =
  new Set<MemorizationErrorClass>([
    "wrong_word",
    "omitted_word",
    "added_word",
    "skipped_passage",
  ]);

/** Type guard scoping RevealGate blocking to memorization errors only (ADR 0080). */
export function isMemorizationErrorClass(
  errorClass: MistakeClass,
): errorClass is MemorizationErrorClass {
  return MEMORIZATION_ERROR_CLASSES.has(errorClass as MemorizationErrorClass);
}

export type ActivePageWordBounds = {
  first: WordRef;
  last: WordRef;
};

export type RevealGateOptions = {
  hasWord?: (ref: WordRef) => boolean;
  getActiveWordBounds?: () => ActivePageWordBounds | null;
  /**
   * When true (and `revealStrategy` is omitted), holds back revealing the
   * leading locked word until either the next clean word begins or
   * `flushPendingReveal()` fires after a pause.
   */
  confirmWordBeforeReveal?: boolean;
  /**
   * Controls when a locked word is revealed: `"immediate"` reveals all clean
   * locked words, `"confirm-all"` stages every leading word, and
   * `"quality-gated"` reveals immediately unless acoustic/PER metrics look dubious.
   */
  revealStrategy?: RevealStrategy;
  strictness?: MemorizationStrictness;
  /** Maps engine-native word refs to Furqan QDC refs (defaults to Tilawa). */
  wordMapper?: (ref: WordRef) => WordRef;
  /** Maximum prior ayahs behind `revealedUpTo` still accepted for active error updates. */
  maxRewindAyahs?: number;
};

type StagedReveal = {
  ref: WordRef;
  spanStart: WordRef;
};

export type RevealGateSnapshot = {
  revealedUpTo: WordRef | null;
  blockedError: ActiveMistake | null;
  hintedLocations: ReadonlySet<string>;
};

/**
 * Pure state machine implementing Tarteel-style word reveal gating:
 * holds forward word reveals whenever a memorization mistake or skipped
 * passage occurs until the reciter self-corrects, retries cleanly, or triggers a hint.
 */
export class RevealGate {
  private readonly hasWord?: (ref: WordRef) => boolean;
  private readonly getActiveWordBounds?: () => ActivePageWordBounds | null;
  private readonly revealStrategy: RevealStrategy;
  private readonly mapWord: (ref: WordRef) => WordRef;
  private readonly maxRewindAyahs: number;
  private strictness: MemorizationStrictness;
  private revealedUpTo: WordRef | null = null;
  private blockedError: ActiveMistake | null = null;
  private pendingReveal: StagedReveal | null = null;
  private deferredWhileSuspected: StagedReveal | null = null;
  private suspectedErrors = new Map<string, ActiveMistake>();
  private lastCursorLocation: string | null = null;
  private lastLockedSpanStart: WordRef | null = null;
  private blockedAtSpanStart: WordRef | null = null;
  private sawRewindWhileBlocked = false;
  private sawUnlockBreakWhileBlocked = false;
  private skipSeq = 0;
  private omitSeq = 0;
  private acousticSeq = 0;
  private lastPositionRef: WordRef | null = null;
  private prevWordCost: number | null = null;
  private hintedLocations = new Set<string>();
  private markedErrors = new Map<string, Map<string, ActiveMistake>>();
  private markedErrorRewound = new Set<string>();
  private hasAnchoredToVisiblePage = false;

  constructor(options: RevealGateOptions = {}) {
    this.hasWord = options.hasWord;
    this.getActiveWordBounds = options.getActiveWordBounds;
    this.revealStrategy =
      options.revealStrategy ??
      (options.confirmWordBeforeReveal ? "confirm-all" : "immediate");
    this.strictness = options.strictness ?? DEFAULT_MEMORIZATION_STRICTNESS;
    this.mapWord = options.wordMapper ?? mapTilawaWordToFurqanRef;
    this.maxRewindAyahs = options.maxRewindAyahs ?? 1;
  }

  getStrictness(): MemorizationStrictness {
    return this.strictness;
  }

  /** Switches active memorization strictness live without restarting the session or losing revealed progress. */
  setStrictness(level: MemorizationStrictness): void {
    this.strictness = level;
  }

  getSnapshot(): RevealGateSnapshot {
    return {
      revealedUpTo: this.revealedUpTo,
      blockedError: this.blockedError,
      hintedLocations: new Set(this.hintedLocations),
    };
  }

  hasPendingReveal(): boolean {
    return this.pendingReveal !== null;
  }

  hasSuspectedErrors(): boolean {
    return this.suspectedErrors.size > 0;
  }

  promoteSuspectedErrors(): GateEvent[] {
    this.pruneStaleSuspectedErrors();
    if (this.blockedError !== null || this.suspectedErrors.size === 0) {
      return [];
    }

    const pending: ActiveMistake[] = [];
    this.suspectedErrors.forEach((err) => pending.push(err));
    pending.sort((a, b) => compareWordRef(a.ref, b.ref));
    this.suspectedErrors.clear();

    const events: GateEvent[] = [];
    for (const mistake of pending) {
      if (
        mistake.errorClass === "skipped_passage" &&
        this.isAtSkippedPassageFrontier(mistake.ref)
      ) {
        this.pendingReveal = null;
        this.deferredWhileSuspected = null;
        this.lastCursorLocation = null;
        if (
          this.revealedUpTo !== null &&
          compareWordRef(this.revealedUpTo, mistake.ref) >= 0
        ) {
          this.revealedUpTo = decrementRefBefore(mistake.ref);
        }
        this.setBlockedError(mistake);
        events.push({ type: "error", mistake });
        return events;
      }
      events.push(...this.recordWordMistake(mistake));
    }

    if (this.deferredWhileSuspected !== null && this.blockedError === null) {
      const deferred = this.deferredWhileSuspected;
      this.deferredWhileSuspected = null;
      if (
        this.revealedUpTo === null ||
        compareWordRef(deferred.ref, this.revealedUpTo) > 0
      ) {
        if (this.revealStrategy === "confirm-all") {
          this.pendingReveal = deferred;
        } else {
          events.push(...this.commitReveal(deferred.ref, deferred.spanStart));
        }
      }
    }

    return events;
  }

  flushPendingReveal(): GateEvent[] {
    if (this.blockedError !== null || this.pendingReveal === null) {
      return [];
    }
    const staged = this.pendingReveal;
    this.pendingReveal = null;

    if (this.hasSuspectedAtOrBefore(staged.ref)) {
      this.deferredWhileSuspected = staged;
      return [];
    }

    return this.commitReveal(staged.ref, staged.spanStart);
  }

  handlePosition(update: RawPositionUpdate): GateEvent[] {
    if (update.state !== "locked" || !update.word) {
      if (this.blockedError !== null) {
        this.sawUnlockBreakWhileBlocked = true;
      }
      return [];
    }

    const best = this.mapWord(update.word);
    let spanStart = this.mapWord(update.spanStart ?? update.word);
    const bounds = this.getActiveWordBounds?.() ?? null;
    if (bounds !== null) {
      if (this.hasAnchoredToVisiblePage) {
        if (!this.isWordAllowedByActiveBounds(best, bounds)) {
          return [];
        }
        if (
          compareWordRef(spanStart, bounds.first) < 0 &&
          compareWordRef(best, bounds.first) >= 0
        ) {
          spanStart = bounds.first;
        }
      } else if (this.isInsideBounds(best, bounds)) {
        this.hasAnchoredToVisiblePage = true;
        if (compareWordRef(spanStart, bounds.first) < 0) {
          spanStart = bounds.first;
        }
      }
    }

    if (this.blockedError !== null) {
      this.pendingReveal = null;
      this.deferredWhileSuspected = null;

      if (update.hold) {
        this.sawUnlockBreakWhileBlocked = true;
        this.lastLockedSpanStart = spanStart;
        this.recordPositionSample(best, update.cost);
        return [];
      }

      const prevPos = this.lastPositionRef;
      const prevCost = this.prevWordCost;
      const cmpBest = compareWordRef(best, this.blockedError.ref);
      const perOk =
        update.per === undefined || update.per <= CLEAN_RETRY_MAX_PER;

      if (cmpBest < 0) {
        this.sawRewindWhileBlocked = true;
        this.lastLockedSpanStart = spanStart;
        this.markErrorsRewoundIfBefore(best, prevPos);
        const rewindEvents: GateEvent[] = [];
        if (perOk) {
          rewindEvents.push(
            ...this.resolveMarkedErrorsInPass(
              prevPos,
              prevCost,
              spanStart,
              best,
              update,
              false,
            ),
          );
          rewindEvents.push(...this.emitCursor(best));
        }
        this.recordPositionSample(best, update.cost);
        return rewindEvents;
      }

      const cmpSpanStart = compareWordRef(spanStart, this.blockedError.ref);
      const isExactHit = cmpBest === 0;
      const spanChanged =
        this.blockedAtSpanStart === null ||
        compareWordRef(spanStart, this.blockedAtSpanStart) !== 0;
      const hasRetryTransition =
        this.sawRewindWhileBlocked ||
        this.sawUnlockBreakWhileBlocked ||
        spanChanged;
      const coversBlocked = cmpSpanStart <= 0 && cmpBest > 0;
      const withinRetryRange =
        best.surah === this.blockedError.ref.surah &&
        best.ayah <= this.blockedError.ref.ayah + 1;
      const isSpanRetry =
        coversBlocked &&
        withinRetryRange &&
        (hasRetryTransition ||
          this.blockedError.errorClass === "skipped_passage");
      const isNearRelockRetry =
        this.blockedError.errorClass === "skipped_passage" &&
        (this.sawRewindWhileBlocked || this.sawUnlockBreakWhileBlocked) &&
        this.isNearBlockedRelock(this.blockedError.ref, spanStart, best);
      const isForwardRecoveryUnblock =
        update.clearBlockedOnForwardRecovery === true &&
        this.blockedError.errorClass === "skipped_passage" &&
        cmpBest > 0;

      if (
        !perOk ||
        (!isExactHit &&
          !isSpanRetry &&
          !isNearRelockRetry &&
          !isForwardRecoveryUnblock)
      ) {
        this.lastLockedSpanStart = spanStart;
        this.recordPositionSample(best, update.cost);
        return [];
      }

      const resolvedError = this.blockedError;
      this.clearBlockedError();
      this.pruneSuspectedAtOrBefore(best);
      this.lastLockedSpanStart = spanStart;

      if (isForwardRecoveryUnblock) {
        this.recordPositionSample(best, update.cost);
        return [
          {
            type: "resolve",
            id: resolvedError.id,
            location: resolvedError.location,
            reason: "uncertain",
            severity: resolvedError.severity ?? "major",
          },
          ...this.commitReveal(best, spanStart),
        ];
      }

      const resolvedMarked = this.resolveMarkedErrorsInPass(
        prevPos,
        prevCost,
        spanStart,
        best,
        update,
        false,
        resolvedError.ref,
      );
      this.recordPositionSample(best, update.cost);

      return [
        {
          type: "resolve",
          id: resolvedError.id,
          location: resolvedError.location,
          reason: "retry",
          severity: resolvedError.severity ?? "major",
        },
        ...resolvedMarked,
        ...this.commitReveal(best, spanStart),
      ];
    }

    this.lastLockedSpanStart = spanStart;

    const profile = getStrictnessProfile(this.strictness);
    const bestLocation = formatWordLocation(best);
    const prevPos = this.lastPositionRef;
    const prevCost = this.prevWordCost;

    if (update.hold) {
      const holdEvents: GateEvent[] = [];
      if (
        profile.markOnHoldAtWord &&
        (this.revealedUpTo === null ||
          compareWordRef(best, this.revealedUpTo) > 0) &&
        !this.markedErrors.has(bestLocation)
      ) {
        const mistake: ActiveMistake = {
          id: `hold:${bestLocation}#${++this.acousticSeq}`,
          errorClass: "wrong_word",
          location: bestLocation,
          ref: best,
          confidence: 0.5,
        };
        holdEvents.push(...this.commitReveal(best, spanStart));
        holdEvents.push(...this.recordWordMistake(mistake));
      }
      this.recordPositionSample(best, update.cost);
      return holdEvents;
    }

    const events: GateEvent[] = [];
    const preExistingMarkedLocations = new Set(this.markedErrors.keys());

    if (
      this.revealStrategy !== "immediate" &&
      this.pendingReveal !== null &&
      compareWordRef(best, this.pendingReveal.ref) > 0 &&
      !this.hasSuspectedAtOrBefore(this.pendingReveal.ref)
    ) {
      const committed = this.pendingReveal;
      this.pendingReveal = null;
      events.push(...this.commitReveal(committed.ref, committed.spanStart));
    }

    const effectiveFrontier = this.pendingReveal?.ref ?? this.revealedUpTo;
    const isFreshPageLanding =
      bounds !== null &&
      effectiveFrontier !== null &&
      compareWordRef(effectiveFrontier, bounds.first) < 0 &&
      best.surah === bounds.first.surah &&
      best.ayah === bounds.first.ayah;
    if (
      !update.skipGapDetection &&
      effectiveFrontier !== null &&
      !isFreshPageLanding &&
      compareWordRef(best, effectiveFrontier) > 0
    ) {
      const gap = this.detectGap(effectiveFrontier, spanStart, best);
      if (gap.kind === "skipped_passage") {
        const location = formatWordLocation(gap.ref);
        const mistake: ActiveMistake = {
          id: `skip:${location}#${++this.skipSeq}`,
          errorClass: "skipped_passage",
          location,
          ref: gap.ref,
          confidence: 1,
        };
        this.pendingReveal = null;
        this.deferredWhileSuspected = null;
        this.setBlockedError(mistake);
        events.push({ type: "error", mistake });
        return events;
      }
      if (gap.kind === "omitted_words") {
        for (const omittedRef of gap.refs) {
          const location = formatWordLocation(omittedRef);
          const mistake: ActiveMistake = {
            id: `omit:${location}#${++this.omitSeq}`,
            errorClass: "omitted_word",
            location,
            ref: omittedRef,
            confidence: 1,
          };
          events.push(...this.recordWordMistake(mistake));
        }
      }
    }

    events.push(...this.clearExpiredSuspectedErrors(best));

    const spikeCfg = profile.acousticSpike;
    const isFrontierForwardWord =
      this.revealedUpTo === null ||
      compareWordRef(best, this.revealedUpTo) > 0 ||
      (this.pendingReveal !== null &&
        compareWordRef(best, this.pendingReveal.ref) >= 0);
    const costDelta =
      update.cost !== undefined && prevCost !== null
        ? update.cost - prevCost
        : null;
    const isClassicAcousticSpike =
      spikeCfg !== null &&
      update.cost !== undefined &&
      costDelta !== null &&
      update.cost >= spikeCfg.minCost &&
      costDelta >= spikeCfg.minDelta;
    const isSharpAcousticSpike =
      !isClassicAcousticSpike &&
      spikeCfg !== null &&
      spikeCfg.sharpMinCost !== undefined &&
      spikeCfg.sharpMinDelta !== undefined &&
      update.cost !== undefined &&
      costDelta !== null &&
      update.cost >= spikeCfg.sharpMinCost &&
      costDelta >= spikeCfg.sharpMinDelta;
    // In @tilawa/core, a single substituted word often keeps rolling cost at 0
    // until the next matching word anchors the alignment, so a sharp jump from
    // a clean baseline (e.g. 0 -> 0.219) belongs to the immediately preceding word.
    const isPrevImmediateWord =
      prevPos !== null &&
      ((prevPos.surah === best.surah &&
        prevPos.ayah === best.ayah &&
        prevPos.word === best.word - 1) ||
        (best.word === 1 &&
          prevPos.surah === best.surah &&
          prevPos.ayah === best.ayah - 1) ||
        (best.ayah === 1 &&
          best.word === 1 &&
          prevPos.surah === best.surah - 1));
    const spikeTargetRef =
      isSharpAcousticSpike && isPrevImmediateWord ? prevPos : best;
    const spikeTargetLocation = formatWordLocation(spikeTargetRef);
    const isAcousticSpike =
      (isClassicAcousticSpike || isSharpAcousticSpike) &&
      isFrontierForwardWord &&
      !this.markedErrors.has(spikeTargetLocation);

    this.markErrorsRewoundIfBefore(best, prevPos);

    events.push(
      ...this.resolveMarkedErrorsInPass(
        prevPos,
        prevCost,
        spanStart,
        best,
        update,
        isAcousticSpike,
        undefined,
        preExistingMarkedLocations,
      ),
    );

    if (this.hasSuspectedAtOrBefore(best)) {
      if (
        this.revealedUpTo === null ||
        compareWordRef(best, this.revealedUpTo) > 0
      ) {
        this.deferredWhileSuspected = { ref: best, spanStart };
      }
      this.recordPositionSample(best, update.cost);
      return events;
    }

    if (isAcousticSpike) {
      const mistake: ActiveMistake = {
        id: `acoustic:${spikeTargetLocation}#${++this.acousticSeq}`,
        errorClass: "wrong_word",
        location: spikeTargetLocation,
        ref: spikeTargetRef,
        confidence: Math.max(0.5, Math.min(0.95, 1 - (update.cost ?? 0.35))),
      };
      events.push(...this.commitReveal(best, spanStart));
      events.push(...this.recordWordMistake(mistake));
      this.recordPositionSample(best, update.cost);
      return events;
    }

    if (
      this.revealedUpTo !== null &&
      compareWordRef(best, this.revealedUpTo) <= 0
    ) {
      events.push(...this.emitCursor(best));
      this.recordPositionSample(best, update.cost);
      return events;
    }

    const perSuspicious =
      update.per !== undefined && update.per > QUALITY_GATE_MAX_PER;
    const risingCostFloor =
      profile.maxImmediateRevealCost * QUALITY_GATE_RISING_FLOOR_RATIO;
    const costSuspicious =
      update.cost !== undefined &&
      (update.cost > profile.maxImmediateRevealCost ||
        (prevCost !== null &&
          update.cost >= risingCostFloor &&
          update.cost - prevCost >= QUALITY_GATE_RISING_DELTA));
    const shouldStage =
      this.revealStrategy === "confirm-all" ||
      (this.revealStrategy === "quality-gated" &&
        (perSuspicious || costSuspicious));

    if (!shouldStage) {
      events.push(...this.commitReveal(best, spanStart));
      this.recordPositionSample(best, update.cost);
      return events;
    }

    if (
      this.revealedUpTo === null ||
      compareWordRef(best, this.revealedUpTo) > 0
    ) {
      if (this.pendingReveal === null && best.word > 1) {
        const prevInAyah: WordRef = {
          surah: best.surah,
          ayah: best.ayah,
          word: best.word - 1,
        };
        if (
          compareWordRef(spanStart, prevInAyah) <= 0 &&
          (this.revealedUpTo === null ||
            compareWordRef(prevInAyah, this.revealedUpTo) > 0) &&
          !this.hasSuspectedAtOrBefore(prevInAyah)
        ) {
          events.push(...this.commitReveal(prevInAyah, spanStart));
        }
      }
      this.pendingReveal = { ref: best, spanStart };
    }

    this.recordPositionSample(best, update.cost);
    return events;
  }

  handleChecker(update: RawCheckerUpdate): GateEvent[] {
    const ref = this.mapWord(update.location);
    const bounds = this.getActiveWordBounds?.() ?? null;
    if (
      bounds !== null &&
      this.hasAnchoredToVisiblePage &&
      !this.isWordAllowedByActiveBounds(ref, bounds)
    ) {
      return [];
    }
    const location = formatWordLocation(ref);
    const profile = getStrictnessProfile(this.strictness);
    if (
      update.errorClass !== "skipped_passage" &&
      (update.state === "suspected" || update.state === "confirmed") &&
      update.confidence < profile.minConfidence
    ) {
      if (update.state === "confirmed") {
        this.deleteSuspectedMatching(update.id, location);
      }
      return [];
    }
    const mistake: ActiveMistake = {
      id: update.id,
      errorClass: update.errorClass,
      location,
      ref,
      expected: update.expected,
      observed: update.observed,
      confidence: update.confidence,
      severity: update.severity,
      detail: update.detail,
    };

    switch (update.state) {
      case "suspected": {
        if (
          !this.isWithinActiveErrorWindow(ref) ||
          (mistake.errorClass !== "skipped_passage" &&
            !this.isWithinForwardErrorWindow(ref))
        ) {
          return [];
        }
        this.suspectedErrors.set(update.id, mistake);
        if (
          this.pendingReveal !== null &&
          compareWordRef(this.pendingReveal.ref, ref) >= 0
        ) {
          this.deferredWhileSuspected = this.pendingReveal;
          this.pendingReveal = null;
        }
        return [{ type: "suspected", mistake }];
      }
      case "confirmed": {
        if (
          !this.isWithinActiveErrorWindow(ref) ||
          (mistake.errorClass !== "skipped_passage" &&
            !this.isWithinForwardErrorWindow(ref))
        ) {
          this.deleteSuspectedMatching(update.id, location);
          return [];
        }
        this.deleteSuspectedMatching(update.id, location);
        if (
          this.blockedError !== null &&
          compareWordRef(ref, this.blockedError.ref) > 0
        ) {
          // Keep DOM and gate synchronized on the earliest blocking word.
          return [];
        }
        if (
          mistake.errorClass === "skipped_passage" &&
          this.isAtSkippedPassageFrontier(ref)
        ) {
          this.pendingReveal = null;
          this.deferredWhileSuspected = null;
          this.lastCursorLocation = null;
          if (
            this.revealedUpTo !== null &&
            compareWordRef(this.revealedUpTo, ref) >= 0
          ) {
            this.revealedUpTo = decrementRefBefore(ref);
          }
          this.setBlockedError(mistake);
          return [{ type: "error", mistake }];
        }
        const events = this.recordWordMistake(mistake);
        if (
          this.deferredWhileSuspected !== null &&
          this.suspectedErrors.size === 0 &&
          this.blockedError === null
        ) {
          const deferred = this.deferredWhileSuspected;
          this.deferredWhileSuspected = null;
          if (compareWordRef(deferred.ref, ref) > 0) {
            if (this.revealStrategy === "confirm-all") {
              this.pendingReveal = deferred;
            } else {
              events.push(...this.commitReveal(deferred.ref, deferred.spanStart));
            }
          }
        }
        return events;
      }
      case "resolved": {
        const hadSuspected = this.deleteSuspectedMatching(update.id, location);
        if (
          this.blockedError !== null &&
          (this.blockedError.id === update.id ||
            this.blockedError.location === location)
        ) {
          const blockedSeverity = this.blockedError.severity ?? "major";
          this.clearBlockedError();
          return [
            {
              type: "resolve",
              id: update.id,
              location,
              reason: "self-corrected",
              severity: blockedSeverity,
            },
          ];
        }
        let resolvedMarkedLocation: string | null = null;
        let resolvedMarkedId = update.id;
        let resolvedMarkedSeverity: "major" | "tajweed" | undefined =
          update.severity;
        const exactBucket = this.markedErrors.get(location);
        if (exactBucket?.has(update.id)) {
          const entry = exactBucket.get(update.id);
          resolvedMarkedLocation = location;
          resolvedMarkedSeverity = entry?.severity ?? update.severity ?? "major";
          exactBucket.delete(update.id);
          if (exactBucket.size === 0) {
            this.markedErrors.delete(location);
            this.markedErrorRewound.delete(location);
          }
        } else {
          this.markedErrors.forEach((bucket, key) => {
            if (!resolvedMarkedLocation && bucket.has(update.id)) {
              const entry = bucket.get(update.id);
              resolvedMarkedLocation = key;
              resolvedMarkedSeverity =
                entry?.severity ?? update.severity ?? "major";
              bucket.delete(update.id);
              if (bucket.size === 0) {
                this.markedErrors.delete(key);
                this.markedErrorRewound.delete(key);
              }
            }
          });
          if (
            resolvedMarkedLocation === null &&
            exactBucket &&
            exactBucket.size === 1
          ) {
            const onlyEntry = exactBucket.values().next().value as
              | ActiveMistake
              | undefined;
            resolvedMarkedLocation = location;
            resolvedMarkedId = onlyEntry?.id ?? update.id;
            resolvedMarkedSeverity =
              onlyEntry?.severity ?? update.severity ?? "major";
            this.markedErrors.delete(location);
            this.markedErrorRewound.delete(location);
          }
        }
        if (resolvedMarkedLocation !== null) {
          return [
            {
              type: "resolve",
              id: resolvedMarkedId,
              location: resolvedMarkedLocation,
              reason: "self-corrected",
              ...(resolvedMarkedSeverity
                ? { severity: resolvedMarkedSeverity }
                : {}),
            },
          ];
        }
        if (
          hadSuspected &&
          this.blockedError === null &&
          this.suspectedErrors.size === 0
        ) {
          const deferred = this.deferredWhileSuspected;
          this.deferredWhileSuspected = null;
          if (deferred) {
            return this.commitReveal(deferred.ref, deferred.spanStart);
          }
          return this.commitReveal(ref, ref);
        }
        return [];
      }
      case "uncertain": {
        const hadSuspected = this.deleteSuspectedMatching(update.id, location);
        if (this.blockedError !== null && this.blockedError.id === update.id) {
          const blockedSeverity = this.blockedError.severity ?? "major";
          this.clearBlockedError();
          return [
            {
              type: "resolve",
              id: update.id,
              location,
              reason: "uncertain",
              severity: blockedSeverity,
            },
          ];
        }
        let uncertainMarkedLocation: string | null = null;
        let uncertainMarkedSeverity: "major" | "tajweed" | undefined =
          update.severity;
        this.markedErrors.forEach((bucket, key) => {
          if (!uncertainMarkedLocation && bucket.has(update.id)) {
            const entry = bucket.get(update.id);
            uncertainMarkedLocation = key;
            uncertainMarkedSeverity =
              entry?.severity ?? update.severity ?? "major";
            bucket.delete(update.id);
            if (bucket.size === 0) {
              this.markedErrors.delete(key);
              this.markedErrorRewound.delete(key);
            }
          }
        });
        if (uncertainMarkedLocation !== null) {
          return [
            {
              type: "resolve",
              id: update.id,
              location: uncertainMarkedLocation,
              reason: "uncertain",
              ...(uncertainMarkedSeverity
                ? { severity: uncertainMarkedSeverity }
                : {}),
            },
          ];
        }
        if (
          hadSuspected &&
          this.blockedError === null &&
          this.suspectedErrors.size === 0 &&
          this.deferredWhileSuspected !== null
        ) {
          const deferred = this.deferredWhileSuspected;
          this.deferredWhileSuspected = null;
          if (this.revealStrategy === "confirm-all") {
            this.pendingReveal = deferred;
            return [];
          }
          return this.commitReveal(deferred.ref, deferred.spanStart);
        }
        return [];
      }
    }
  }

  revealHint(fallbackNextRef?: WordRef): GateEvent[] {
    if (this.blockedError === null) {
      if (!fallbackNextRef) {
        return [];
      }
      const prevRevealed = this.revealedUpTo;
      const effectiveSpanStart = this.computeBridgedSpanStart(
        prevRevealed,
        fallbackNextRef,
        fallbackNextRef,
      );
      const location = formatWordLocation(fallbackNextRef);
      this.hintedLocations.add(location);
      this.pendingReveal = null;
      this.deferredWhileSuspected = null;
      this.pruneSuspectedAtOrBefore(fallbackNextRef);
      this.advanceRevealedUpTo(fallbackNextRef);
      return [
        {
          type: "reveal",
          location,
          ref: fallbackNextRef,
          spanStart: formatWordLocation(effectiveSpanStart),
          verseKey: formatVerseKey(fallbackNextRef),
          hinted: true,
        },
      ];
    }
    const err = this.blockedError;
    const prevRevealed = this.revealedUpTo;
    const effectiveSpanStart = this.computeBridgedSpanStart(
      prevRevealed,
      err.ref,
      err.ref,
    );
    this.hintedLocations.add(err.location);
    this.clearBlockedError();
    this.pendingReveal = null;
    this.deferredWhileSuspected = null;
    this.deleteSuspectedMatching(err.id, err.location);
    this.pruneSuspectedAtOrBefore(err.ref);
    this.advanceRevealedUpTo(err.ref);

    return [
      {
        type: "resolve",
        id: err.id,
        location: err.location,
        reason: "hint",
        severity: err.severity ?? "major",
      },
      {
        type: "reveal",
        location: err.location,
        ref: err.ref,
        spanStart: formatWordLocation(effectiveSpanStart),
        verseKey: formatVerseKey(err.ref),
        hinted: true,
      },
    ];
  }

  reset(): GateEvent[] {
    this.revealedUpTo = null;
    this.clearBlockedError();
    this.pendingReveal = null;
    this.deferredWhileSuspected = null;
    this.suspectedErrors.clear();
    this.lastCursorLocation = null;
    this.lastLockedSpanStart = null;
    this.skipSeq = 0;
    this.omitSeq = 0;
    this.acousticSeq = 0;
    this.lastPositionRef = null;
    this.prevWordCost = null;
    this.hintedLocations.clear();
    this.markedErrors.clear();
    this.markedErrorRewound.clear();
    this.hasAnchoredToVisiblePage = false;
    return [{ type: "reset" }];
  }

  private recordPositionSample(ref: WordRef, cost?: number): void {
    this.lastPositionRef = ref;
    if (cost !== undefined) {
      this.prevWordCost = cost;
    }
  }

  private isPastSuspectedConfirmationWindow(
    suspected: WordRef,
    current: WordRef,
  ): boolean {
    if (current.surah > suspected.surah) {
      return true;
    }
    if (current.surah === suspected.surah && current.ayah > suspected.ayah + 1) {
      return true;
    }
    if (
      current.surah === suspected.surah &&
      current.ayah === suspected.ayah + 1
    ) {
      return current.word >= 2;
    }
    if (current.surah === suspected.surah && current.ayah === suspected.ayah) {
      return current.word - suspected.word >= 2;
    }
    return false;
  }

  private clearExpiredSuspectedErrors(current: WordRef): GateEvent[] {
    const profile = getStrictnessProfile(this.strictness);
    const events: GateEvent[] = [];
    const expired: ActiveMistake[] = [];
    this.suspectedErrors.forEach((err, key) => {
      if (this.isPastSuspectedConfirmationWindow(err.ref, current)) {
        this.suspectedErrors.delete(key);
        expired.push(err);
      }
    });
    if (profile.promoteSuspectedOnAdvance && expired.length > 0) {
      expired.sort((a, b) => compareWordRef(a.ref, b.ref));
      for (const err of expired) {
        if (
          err.errorClass !== "skipped_passage" &&
          err.confidence >= profile.minConfidence &&
          !this.markedErrors.has(err.location)
        ) {
          events.push(...this.recordWordMistake(err));
        }
      }
    }
    return events;
  }

  private recordWordMistake(mistake: ActiveMistake): GateEvent[] {
    let bucket = this.markedErrors.get(mistake.location);
    if (!bucket) {
      bucket = new Map<string, ActiveMistake>();
      this.markedErrors.set(mistake.location, bucket);
    }
    bucket.set(mistake.id, mistake);
    this.markedErrorRewound.delete(mistake.location);
    this.advanceRevealedUpTo(mistake.ref);
    if (
      this.pendingReveal !== null &&
      compareWordRef(this.pendingReveal.ref, mistake.ref) <= 0
    ) {
      this.pendingReveal = null;
    }
    if (this.lastCursorLocation === mistake.location) {
      this.lastCursorLocation = null;
    }
    return [{ type: "error", mistake }];
  }

  private emitCursor(ref: WordRef): GateEvent[] {
    const location = formatWordLocation(ref);
    if (this.lastCursorLocation === location) {
      return [];
    }
    this.lastCursorLocation = location;
    return [{ type: "cursor", location, ref }];
  }

  private computeBridgedSpanStart(
    prevRevealed: WordRef | null,
    ref: WordRef,
    spanStart: WordRef,
  ): WordRef {
    if (prevRevealed === null) {
      // Initial lock acquisition can land on word 2 or 3 of the opening ayah;
      // snap back to word 1 so the opening word(s) are never left blank.
      if (spanStart.word > 1 && spanStart.word <= 3) {
        const ayahStart: WordRef = {
          surah: spanStart.surah,
          ayah: spanStart.ayah,
          word: 1,
        };
        const bounds = this.getActiveWordBounds?.() ?? null;
        if (bounds === null || compareWordRef(ayahStart, bounds.first) >= 0) {
          return ayahStart;
        }
      }
      return spanStart;
    }
    const isForwardProgression =
      ref.surah === prevRevealed.surah ||
      (ref.surah === prevRevealed.surah + 1 && ref.ayah === 1);
    if (isForwardProgression && compareWordRef(spanStart, prevRevealed) > 0) {
      return prevRevealed;
    }
    return spanStart;
  }

  private commitReveal(ref: WordRef, spanStart: WordRef): GateEvent[] {
    if (
      this.revealedUpTo === null ||
      compareWordRef(ref, this.revealedUpTo) > 0
    ) {
      const effectiveSpanStart = this.computeBridgedSpanStart(
        this.revealedUpTo,
        ref,
        spanStart,
      );
      this.revealedUpTo = ref;
      this.pruneStaleSuspectedErrors();
      const location = formatWordLocation(ref);
      this.lastCursorLocation = location;
      return [
        {
          type: "reveal",
          location,
          ref,
          spanStart: formatWordLocation(effectiveSpanStart),
          verseKey: formatVerseKey(ref),
        },
      ];
    }
    return [];
  }

  private pruneSuspectedAtOrBefore(ref: WordRef): void {
    this.suspectedErrors.forEach((err, key) => {
      if (compareWordRef(err.ref, ref) <= 0) {
        this.suspectedErrors.delete(key);
      }
    });
  }

  private markErrorsRewoundIfBefore(
    best: WordRef,
    prevPos: WordRef | null,
  ): void {
    if (this.markedErrors.size === 0) return;
    // Require genuine backward movement (not a duplicate frame at the same word).
    if (prevPos !== null && compareWordRef(best, prevPos) >= 0) return;
    this.markedErrors.forEach((bucket, loc) => {
      const sample = bucket.values().next().value as ActiveMistake | undefined;
      if (sample && compareWordRef(best, sample.ref) < 0) {
        this.markedErrorRewound.add(loc);
      }
    });
  }

  private isLocalPassAcross(
    prevPos: WordRef,
    errRef: WordRef,
    best: WordRef,
  ): boolean {
    const prevNear =
      (prevPos.surah === errRef.surah &&
        prevPos.ayah === errRef.ayah &&
        errRef.word - prevPos.word <= 2) ||
      (prevPos.surah === errRef.surah &&
        prevPos.ayah === errRef.ayah - 1 &&
        errRef.word <= 2);
    const bestNear =
      (best.surah === errRef.surah &&
        best.ayah === errRef.ayah &&
        best.word - errRef.word <= 2) ||
      (best.surah === errRef.surah &&
        best.ayah === errRef.ayah + 1 &&
        best.word <= 2);
    return prevNear && bestNear;
  }

  private isImmediateBackstepFrom(prevPos: WordRef, errRef: WordRef): boolean {
    if (compareWordRef(prevPos, errRef) <= 0) return false;
    if (prevPos.surah === errRef.surah && prevPos.ayah === errRef.ayah) {
      return prevPos.word - errRef.word <= 2;
    }
    return (
      prevPos.surah === errRef.surah &&
      prevPos.ayah === errRef.ayah + 1 &&
      prevPos.word <= 2
    );
  }

  private resolveMarkedErrorsInPass(
    prevPos: WordRef | null,
    prevCost: number | null,
    spanStart: WordRef,
    best: WordRef,
    update: RawPositionUpdate,
    isAcousticSpike: boolean,
    forceIncludeRangeStart?: WordRef,
    allowedLocations?: ReadonlySet<string>,
  ): GateEvent[] {
    if (isAcousticSpike || this.markedErrors.size === 0) {
      return [];
    }
    const perOk =
      update.per === undefined || update.per <= CLEAN_RETRY_MAX_PER;
    if (!perOk) {
      return [];
    }
    const costClean =
      update.cost === undefined || update.cost <= CLEAN_RETRY_MAX_COST;
    const resolved: GateEvent[] = [];

    const entries: [string, ActiveMistake][] = [];
    this.markedErrors.forEach((bucket, loc) => {
      if (!allowedLocations || allowedLocations.has(loc)) {
        bucket.forEach((err) => entries.push([loc, err]));
      }
    });
    entries.sort((a, b) => compareWordRef(a[1].ref, b[1].ref));

    const deleteSingleMarkedError = (loc: string, id: string) => {
      const bucket = this.markedErrors.get(loc);
      if (!bucket) return;
      bucket.delete(id);
      if (bucket.size === 0) {
        this.markedErrors.delete(loc);
        this.markedErrorRewound.delete(loc);
      }
    };

    for (const [loc, err] of entries) {
      const isPronunciationOrTajweed =
        (err.errorClass !== "wrong_word" &&
          err.errorClass !== "omitted_word" &&
          err.errorClass !== "added_word" &&
          err.errorClass !== "skipped_passage") ||
        (err.detail !== undefined &&
          err.detail.ruleKey !== "wrong_word" &&
          err.detail.ruleKey !== "omitted_word" &&
          err.detail.ruleKey !== "added_word" &&
          err.detail.ruleKey !== "skipped_passage");
      if (update.deferPronunciationResolution && isPronunciationOrTajweed) {
        continue;
      }
      const cmpBest = compareWordRef(best, err.ref);
      if (cmpBest === 0) {
        const rewoundOntoWord =
          prevPos !== null &&
          (this.isImmediateBackstepFrom(prevPos, err.ref) ||
            (compareWordRef(prevPos, err.ref) < 0 &&
              (this.markedErrorRewound.has(loc) ||
                err.errorClass === "omitted_word")));
        const recoveredInPlace =
          prevPos !== null &&
          compareWordRef(best, prevPos) === 0 &&
          update.cost !== undefined &&
          update.cost <= CLEAN_RETRY_IN_PLACE_MAX_COST &&
          prevCost !== null &&
          prevCost > CLEAN_RETRY_IN_PLACE_MAX_COST;
        if (
          (rewoundOntoWord && costClean) ||
          recoveredInPlace ||
          forceIncludeRangeStart !== undefined
        ) {
          deleteSingleMarkedError(loc, err.id);
          resolved.push({
            type: "resolve",
            id: err.id,
            location: loc,
            reason: "retry",
            severity: err.severity ?? "major",
          });
        }
        continue;
      }

      if (cmpBest > 0 && costClean) {
        const traversedFromPrev =
          this.markedErrorRewound.has(loc) &&
          prevPos !== null &&
          compareWordRef(prevPos, err.ref) < 0 &&
          compareWordRef(spanStart, err.ref) <= 0 &&
          this.isLocalPassAcross(prevPos, err.ref, best);
        const coveredByUnblock =
          forceIncludeRangeStart !== undefined &&
          compareWordRef(forceIncludeRangeStart, err.ref) <= 0;
        if (traversedFromPrev || coveredByUnblock) {
          deleteSingleMarkedError(loc, err.id);
          resolved.push({
            type: "resolve",
            id: err.id,
            location: loc,
            reason: "retry",
            severity: err.severity ?? "major",
          });
        }
      }
    }

    return resolved;
  }

  private isNearBlockedRelock(
    blocked: WordRef,
    spanStart: WordRef,
    best: WordRef,
  ): boolean {
    if (best.surah !== blocked.surah || spanStart.surah !== blocked.surah) {
      return false;
    }
    if (spanStart.ayah === blocked.ayah && best.ayah <= blocked.ayah + 1) {
      return (
        spanStart.word > blocked.word &&
        spanStart.word <= blocked.word + 2 &&
        (best.ayah === blocked.ayah || best.word <= 2)
      );
    }
    if (
      spanStart.ayah === blocked.ayah + 1 &&
      best.ayah === blocked.ayah + 1 &&
      spanStart.word <= 2 &&
      best.word <= 3
    ) {
      const tailWordsAfterBlocked =
        (this.hasWord?.({
          surah: blocked.surah,
          ayah: blocked.ayah,
          word: blocked.word + 1,
        })
          ? 1
          : 0) +
        (this.hasWord?.({
          surah: blocked.surah,
          ayah: blocked.ayah,
          word: blocked.word + 2,
        })
          ? 1
          : 0);
      return tailWordsAfterBlocked + spanStart.word <= 2;
    }
    return false;
  }

  private hasSuspectedAtOrBefore(ref: WordRef): boolean {
    let found = false;
    this.suspectedErrors.forEach((err) => {
      if (!found && compareWordRef(err.ref, ref) <= 0) {
        found = true;
      }
    });
    return found;
  }

  private deleteSuspectedMatching(id: string, location: string): boolean {
    let removed = this.suspectedErrors.delete(id);
    this.suspectedErrors.forEach((err, key) => {
      if (err.location === location) {
        this.suspectedErrors.delete(key);
        removed = true;
      }
    });
    return removed;
  }

  private setBlockedError(mistake: ActiveMistake): void {
    this.blockedError = mistake;
    this.blockedAtSpanStart = this.lastLockedSpanStart;
    this.sawRewindWhileBlocked = false;
    this.sawUnlockBreakWhileBlocked = false;
  }

  private clearBlockedError(): void {
    this.blockedError = null;
    this.blockedAtSpanStart = null;
    this.sawRewindWhileBlocked = false;
    this.sawUnlockBreakWhileBlocked = false;
  }

  private nextUnrevealedRefAfter(ref: WordRef, fallback: WordRef): WordRef {
    if (ref.word < Number.MAX_SAFE_INTEGER) {
      const nextInSameAyah: WordRef = {
        surah: ref.surah,
        ayah: ref.ayah,
        word: ref.word + 1,
      };
      if (this.hasWord?.(nextInSameAyah) === true) {
        return nextInSameAyah;
      }
    }
    return fallback;
  }

  private detectGap(
    revealedUpTo: WordRef,
    spanStart: WordRef,
    best: WordRef,
  ):
    | { kind: "none" }
    | { kind: "omitted_words"; refs: WordRef[] }
    | { kind: "skipped_passage"; ref: WordRef } {
    if (best.surah === revealedUpTo.surah && best.ayah > revealedUpTo.ayah + 1) {
      return {
        kind: "skipped_passage",
        ref: this.nextUnrevealedRefAfter(revealedUpTo, {
          surah: revealedUpTo.surah,
          ayah: revealedUpTo.ayah + 1,
          word: 1,
        }),
      };
    }

    if (best.surah === revealedUpTo.surah + 1 && best.ayah > 1) {
      return {
        kind: "skipped_passage",
        ref: this.nextUnrevealedRefAfter(revealedUpTo, {
          surah: best.surah,
          ayah: 1,
          word: 1,
        }),
      };
    }

    if (best.surah > revealedUpTo.surah + 1) {
      return {
        kind: "skipped_passage",
        ref: this.nextUnrevealedRefAfter(revealedUpTo, {
          surah: revealedUpTo.surah + 1,
          ayah: 1,
          word: 1,
        }),
      };
    }

    if (
      spanStart.surah === revealedUpTo.surah &&
      spanStart.ayah === revealedUpTo.ayah &&
      spanStart.word > revealedUpTo.word + 1
    ) {
      const missingCount = spanStart.word - revealedUpTo.word - 1;
      if (missingCount >= 3) {
        return {
          kind: "skipped_passage",
          ref: {
            surah: revealedUpTo.surah,
            ayah: revealedUpTo.ayah,
            word: revealedUpTo.word + 1,
          },
        };
      }
      const refs: WordRef[] = [];
      for (let w = revealedUpTo.word + 1; w < spanStart.word; w++) {
        refs.push({
          surah: revealedUpTo.surah,
          ayah: revealedUpTo.ayah,
          word: w,
        });
      }
      return { kind: "omitted_words", refs };
    }

    if (
      spanStart.surah === revealedUpTo.surah &&
      spanStart.ayah === revealedUpTo.ayah + 1
    ) {
      const tailMissing: WordRef[] = [];
      if (revealedUpTo.word < Number.MAX_SAFE_INTEGER) {
        for (let k = 1; k <= 3; k++) {
          const candidate: WordRef = {
            surah: revealedUpTo.surah,
            ayah: revealedUpTo.ayah,
            word: revealedUpTo.word + k,
          };
          if (this.hasWord?.(candidate) === true) {
            tailMissing.push(candidate);
          } else {
            break;
          }
        }
      }
      const headMissing: WordRef[] = [];
      for (let w = 1; w < spanStart.word; w++) {
        headMissing.push({
          surah: spanStart.surah,
          ayah: spanStart.ayah,
          word: w,
        });
      }
      const missing = [...tailMissing, ...headMissing];
      if (missing.length === 0) {
        return { kind: "none" };
      }
      if (missing.length >= 3) {
        return { kind: "skipped_passage", ref: missing[0] };
      }
      return { kind: "omitted_words", refs: missing };
    }

    return { kind: "none" };
  }

  private isSequentialNextWord(anchor: WordRef, candidate: WordRef): boolean {
    if (candidate.surah === anchor.surah && candidate.ayah === anchor.ayah) {
      return candidate.word > anchor.word && candidate.word <= anchor.word + 3;
    }
    if (candidate.surah === anchor.surah && candidate.ayah === anchor.ayah + 1) {
      return candidate.word >= 1 && candidate.word <= 4;
    }
    if (candidate.surah === anchor.surah + 1 && candidate.ayah === 1) {
      return candidate.word >= 1 && candidate.word <= 4;
    }
    return false;
  }

  private isInsideBounds(
    ref: WordRef,
    bounds: ActivePageWordBounds,
  ): boolean {
    return (
      compareWordRef(ref, bounds.first) >= 0 &&
      compareWordRef(ref, bounds.last) <= 0
    );
  }

  private isWordAllowedByActiveBounds(
    ref: WordRef,
    bounds: ActivePageWordBounds,
  ): boolean {
    if (compareWordRef(ref, bounds.first) < 0) {
      return false;
    }
    if (compareWordRef(ref, bounds.last) <= 0) {
      return true;
    }
    if (
      this.blockedError !== null ||
      this.hasSuspectedAtOrBefore(bounds.last)
    ) {
      return false;
    }
    const frontier = this.pendingReveal?.ref ?? this.revealedUpTo;
    if (frontier === null) {
      return false;
    }
    if (compareWordRef(frontier, bounds.last) > 0) {
      return (
        this.isSequentialNextWord(frontier, ref) ||
        compareWordRef(ref, frontier) <= 0
      );
    }
    if (
      frontier.surah === bounds.last.surah &&
      frontier.ayah === bounds.last.ayah &&
      frontier.word >= Math.max(1, bounds.last.word - 1)
    ) {
      return this.isSequentialNextWord(bounds.last, ref);
    }
    return false;
  }

  private isAtSkippedPassageFrontier(ref: WordRef): boolean {
    if (
      this.revealedUpTo === null ||
      compareWordRef(ref, this.revealedUpTo) >= 0
    ) {
      return true;
    }
    if (ref.surah !== this.revealedUpTo.surah) {
      return false;
    }
    if (ref.ayah === this.revealedUpTo.ayah) {
      return this.revealedUpTo.word - ref.word <= 1;
    }
    return (
      ref.ayah === this.revealedUpTo.ayah - 1 && this.revealedUpTo.word === 1
    );
  }

  private isWithinActiveErrorWindow(ref: WordRef): boolean {
    if (
      this.revealedUpTo === null ||
      compareWordRef(ref, this.revealedUpTo) >= 0
    ) {
      return true;
    }
    return (
      ref.surah === this.revealedUpTo.surah &&
      this.revealedUpTo.ayah - ref.ayah <= this.maxRewindAyahs
    );
  }

  private isWithinForwardErrorWindow(ref: WordRef): boolean {
    const frontier = this.pendingReveal?.ref ?? this.revealedUpTo;
    if (frontier === null || compareWordRef(ref, frontier) <= 0) {
      return true;
    }
    if (ref.surah === frontier.surah && ref.ayah === frontier.ayah) {
      return ref.word <= frontier.word + 2;
    }
    if (ref.surah === frontier.surah && ref.ayah === frontier.ayah + 1) {
      return ref.word <= 2;
    }
    if (ref.surah === frontier.surah + 1 && ref.ayah === 1) {
      return ref.word <= 2;
    }
    return false;
  }

  private pruneStaleSuspectedErrors(): void {
    this.suspectedErrors.forEach((err, key) => {
      if (!this.isWithinActiveErrorWindow(err.ref)) {
        this.suspectedErrors.delete(key);
      }
    });
  }

  private advanceRevealedUpTo(ref: WordRef) {
    if (
      this.revealedUpTo === null ||
      compareWordRef(ref, this.revealedUpTo) > 0
    ) {
      this.revealedUpTo = ref;
      this.pruneStaleSuspectedErrors();
    }
  }
}
