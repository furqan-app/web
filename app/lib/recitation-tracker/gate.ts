import type {
  ActiveMistake,
  GateEvent,
  MemorizationErrorClass,
  MistakeClass,
  RawCheckerUpdate,
  RawPositionUpdate,
  WordRef,
} from "@/app/lib/recitation-tracker/types";
import {
  compareWordRef,
  formatVerseKey,
  formatWordLocation,
  mapTilawaWordToFurqanRef,
} from "@/app/lib/recitation-tracker/word-map";

/**
 * Maximum Phoneme Error Rate (25%) allowed on a locked retry of a blocked word:
 * filters partial misfits while forgiving minor microphone/background noise.
 */
const CLEAN_RETRY_MAX_PER = 0.25;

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

export type RevealGateSnapshot = {
  revealedUpTo: WordRef | null;
  blockedError: ActiveMistake | null;
  hintedLocations: ReadonlySet<string>;
};

/**
 * Pure state machine implementing Tarteel-style word reveal gating:
 * holds forward word reveals whenever a memorization mistake is confirmed
 * until the reciter self-corrects, retries cleanly, or triggers a hint.
 */
export class RevealGate {
  private revealedUpTo: WordRef | null = null;
  private blockedError: ActiveMistake | null = null;
  private hintedLocations = new Set<string>();

  getSnapshot(): RevealGateSnapshot {
    return {
      revealedUpTo: this.revealedUpTo,
      blockedError: this.blockedError,
      hintedLocations: new Set(this.hintedLocations),
    };
  }

  handlePosition(update: RawPositionUpdate): GateEvent[] {
    if (update.state !== "locked" || !update.word) {
      return [];
    }

    const best = mapTilawaWordToFurqanRef(update.word);
    const spanStart = mapTilawaWordToFurqanRef(update.spanStart ?? update.word);

    if (this.blockedError !== null) {
      const cmp = compareWordRef(best, this.blockedError.ref);
      const isCleanRetry =
        cmp === 0 &&
        !update.hold &&
        (update.per === undefined || update.per < CLEAN_RETRY_MAX_PER);

      if (!isCleanRetry) {
        return [];
      }

      const resolvedError = this.blockedError;
      this.blockedError = null;
      this.advanceRevealedUpTo(best);

      return [
        {
          type: "resolve",
          id: resolvedError.id,
          location: resolvedError.location,
          reason: "retry",
        },
        {
          type: "reveal",
          location: formatWordLocation(best),
          ref: best,
          spanStart: formatWordLocation(spanStart),
          verseKey: formatVerseKey(best),
        },
      ];
    }

    if (
      this.revealedUpTo === null ||
      compareWordRef(best, this.revealedUpTo) > 0
    ) {
      this.revealedUpTo = best;
      return [
        {
          type: "reveal",
          location: formatWordLocation(best),
          ref: best,
          spanStart: formatWordLocation(spanStart),
          verseKey: formatVerseKey(best),
        },
      ];
    }

    return [];
  }

  handleChecker(update: RawCheckerUpdate): GateEvent[] {
    if (!isMemorizationErrorClass(update.errorClass)) {
      return [];
    }

    const ref = mapTilawaWordToFurqanRef(update.location);
    const location = formatWordLocation(ref);
    const mistake: ActiveMistake = {
      id: update.id,
      errorClass: update.errorClass,
      location,
      ref,
      expected: update.expected,
      observed: update.observed,
      confidence: update.confidence,
    };

    switch (update.state) {
      case "suspected": {
        return [{ type: "suspected", mistake }];
      }
      case "confirmed": {
        if (
          this.blockedError === null ||
          compareWordRef(ref, this.blockedError.ref) < 0
        ) {
          this.blockedError = mistake;
        }
        return [{ type: "error", mistake }];
      }
      case "resolved": {
        if (
          this.blockedError !== null &&
          (this.blockedError.id === update.id ||
            this.blockedError.location === location)
        ) {
          this.blockedError = null;
          return [
            {
              type: "resolve",
              id: update.id,
              location,
              reason: "self-corrected",
            },
          ];
        }
        return [];
      }
      case "uncertain": {
        if (this.blockedError !== null && this.blockedError.id === update.id) {
          this.blockedError = null;
          return [
            {
              type: "resolve",
              id: update.id,
              location,
              reason: "uncertain",
            },
          ];
        }
        return [];
      }
    }
  }

  revealHint(): GateEvent[] {
    if (this.blockedError === null) {
      return [];
    }
    const err = this.blockedError;
    this.hintedLocations.add(err.location);
    this.blockedError = null;
    this.advanceRevealedUpTo(err.ref);

    return [
      {
        type: "resolve",
        id: err.id,
        location: err.location,
        reason: "hint",
      },
      {
        type: "reveal",
        location: err.location,
        ref: err.ref,
        spanStart: err.location,
        verseKey: formatVerseKey(err.ref),
        hinted: true,
      },
    ];
  }

  reset(): GateEvent[] {
    this.revealedUpTo = null;
    this.blockedError = null;
    this.hintedLocations.clear();
    return [{ type: "reset" }];
  }

  private advanceRevealedUpTo(ref: WordRef) {
    if (
      this.revealedUpTo === null ||
      compareWordRef(ref, this.revealedUpTo) > 0
    ) {
      this.revealedUpTo = ref;
    }
  }
}
