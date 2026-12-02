import { describe, expect, it } from "vitest";
import { RevealGate } from "./gate";

describe("RevealGate", () => {
  it("ignores non-locked tracker states (acquiring, ambiguous, lost)", () => {
    const gate = new RevealGate();

    for (const state of ["acquiring", "ambiguous", "lost"] as const) {
      expect(
        gate.handlePosition({
          state,
          word: { surah: 2, ayah: 2, word: 1 },
          spanStart: { surah: 2, ayah: 2, word: 1 },
        }),
      ).toEqual([]);
    }

    expect(gate.getSnapshot().revealedUpTo).toBeNull();
  });

  it("reveals locked words monotonically and deduplicates merged words (8:6)", () => {
    const gate = new RevealGate();

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 8, ayah: 6, word: 4 },
        spanStart: { surah: 8, ayah: 6, word: 1 },
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "8:6:4",
        ref: { surah: 8, ayah: 6, word: 4 },
        spanStart: "8:6:1",
        verseKey: "8:6",
      },
    ]);

    // Tilawa word 5 in 8:6 maps to the same Furqan slot "8:6:4" — no duplicate reveal.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 8, ayah: 6, word: 5 },
        spanStart: { surah: 8, ayah: 6, word: 1 },
      }),
    ).toEqual([]);

    // Tilawa word 6 shifts to Furqan "8:6:5".
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 8, ayah: 6, word: 6 },
        spanStart: { surah: 8, ayah: 6, word: 1 },
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "8:6:5",
        ref: { surah: 8, ayah: 6, word: 5 },
        spanStart: "8:6:1",
        verseKey: "8:6",
      },
    ]);
  });

  it("emits suspected without blocking, then locks progression on confirmed mistake (2:2:4)", () => {
    const gate = new RevealGate();

    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
    });

    expect(
      gate.handleChecker({
        id: "err-1",
        state: "suspected",
        errorClass: "omitted_word",
        location: { surah: 2, ayah: 2, word: 4 },
        expected: "رَيْبَ",
        confidence: 0.9,
      }),
    ).toHaveLength(1);
    expect(gate.getSnapshot().blockedError).toBeNull();

    const confirmed = gate.handleChecker({
      id: "err-1",
      state: "confirmed",
      errorClass: "omitted_word",
      location: { surah: 2, ayah: 2, word: 4 },
      expected: "رَيْبَ",
      confidence: 0.92,
    });
    expect(confirmed).toEqual([
      {
        type: "error",
        mistake: {
          id: "err-1",
          errorClass: "omitted_word",
          location: "2:2:4",
          ref: { surah: 2, ayah: 2, word: 4 },
          expected: "رَيْبَ",
          observed: undefined,
          confidence: 0.92,
        },
      },
    ]);

    // Forward locked positions ("2:2:5", "2:2:6") are suppressed while blocked.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 5 },
      }),
    ).toEqual([]);
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 6 },
        spanStart: { surah: 2, ayah: 2, word: 5 },
      }),
    ).toEqual([]);
  });

  it("reopens gate when checker emits resolved (self-correction)", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-1",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.85,
    });

    expect(
      gate.handleChecker({
        id: "err-1",
        state: "resolved",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 4 },
        confidence: 0.85,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "err-1",
        location: "2:2:4",
        reason: "self-corrected",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 4 },
      }),
    ).toHaveLength(1);
  });

  it("reopens gate on clean locked retry of the blocked word", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-1",
      state: "confirmed",
      errorClass: "omitted_word",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.88,
    });

    // High PER or hold does not unlock.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 4 },
        spanStart: { surah: 2, ayah: 2, word: 4 },
        per: 0.3,
        hold: true,
      }),
    ).toEqual([]);

    // Clean retry unlocks and reveals the blocked word.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 4 },
        spanStart: { surah: 2, ayah: 2, word: 4 },
        per: 0.05,
        hold: false,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "err-1",
        location: "2:2:4",
        reason: "retry",
      },
      {
        type: "reveal",
        location: "2:2:4",
        ref: { surah: 2, ayah: 2, word: 4 },
        spanStart: "2:2:4",
        verseKey: "2:2",
      },
    ]);
  });

  it("reveals blocked word and reopens gate when revealHint is called", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-1",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.85,
    });

    expect(gate.revealHint()).toEqual([
      {
        type: "resolve",
        id: "err-1",
        location: "2:2:4",
        reason: "hint",
      },
      {
        type: "reveal",
        location: "2:2:4",
        ref: { surah: 2, ayah: 2, word: 4 },
        spanStart: "2:2:4",
        verseKey: "2:2",
        hinted: true,
      },
    ]);

    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(gate.getSnapshot().hintedLocations.has("2:2:4")).toBe(true);
    expect(gate.revealHint()).toEqual([]);

    expect(gate.reset()).toEqual([{ type: "reset" }]);
    expect(gate.getSnapshot().revealedUpTo).toBeNull();
  });

  it("clears blockedError on uncertain checker outcome", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-u",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.7,
    });

    expect(
      gate.handleChecker({
        id: "err-u",
        state: "uncertain",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 4 },
        confidence: 0.4,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "err-u",
        location: "2:2:4",
        reason: "uncertain",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
  });

  it("ignores pronunciation error classes without locking the gate (ADR 0080)", () => {
    const gate = new RevealGate();

    for (const errorClass of ["short_vowel", "madd_natural"] as const) {
      expect(
        gate.handleChecker({
          id: `pron-${errorClass}`,
          state: "confirmed",
          errorClass,
          location: { surah: 2, ayah: 2, word: 4 },
          confidence: 0.9,
        }),
      ).toEqual([]);
    }

    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 4 },
      }),
    ).toHaveLength(1);
  });

  it("unlocks blocked merged-word error on retry of either merged Tilawa position (8:6:4 / 8:6:5)", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-merged",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 8, ayah: 6, word: 4 },
      confidence: 0.9,
    });
    expect(gate.getSnapshot().blockedError?.location).toBe("8:6:4");

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 8, ayah: 6, word: 5 },
        spanStart: { surah: 8, ayah: 6, word: 4 },
        per: 0.05,
        hold: false,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "err-merged",
        location: "8:6:4",
        reason: "retry",
      },
      {
        type: "reveal",
        location: "8:6:4",
        ref: { surah: 8, ayah: 6, word: 4 },
        spanStart: "8:6:4",
        verseKey: "8:6",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
  });
});
