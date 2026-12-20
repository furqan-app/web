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

  it("marks confirmed word-level mistakes without blocking forward reveals, and persists them until resolved or reset", () => {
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
    expect(gate.getSnapshot().blockedError).toBeNull();

    // Forward locked positions ("2:2:5", "2:2:6") reveal cleanly without blocking or triggering skipped_passage.
    expect(
      gate
        .handlePosition({
          state: "locked",
          word: { surah: 2, ayah: 2, word: 5 },
          spanStart: { surah: 2, ayah: 2, word: 5 },
        })
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:2:5"]);
    expect(
      gate
        .handlePosition({
          state: "locked",
          word: { surah: 2, ayah: 2, word: 6 },
          spanStart: { surah: 2, ayah: 2, word: 5 },
        })
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:2:6"]);

    // Subsequent word mistakes also emit errors cleanly.
    expect(
      gate.handleChecker({
        id: "err-2",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 6 },
        confidence: 0.9,
      }),
    ).toMatchObject([{ type: "error", mistake: { location: "2:2:6" } }]);
  });

  it("emits resolve when checker resolves or downgrades a marked word error or skipped_passage", () => {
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
        severity: "major",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    gate.handleChecker({
      id: "err-u",
      state: "confirmed",
      errorClass: "omitted_word",
      location: { surah: 2, ayah: 2, word: 5 },
      confidence: 0.7,
    });
    expect(
      gate.handleChecker({
        id: "err-u",
        state: "uncertain",
        errorClass: "omitted_word",
        location: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.4,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "err-u",
        location: "2:2:5",
        reason: "uncertain",
        severity: "major",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
  });

  it("reopens gate on clean locked retry of a blocked skipped_passage error", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-skip",
      state: "confirmed",
      errorClass: "skipped_passage",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.95,
    });
    expect(gate.getSnapshot().blockedError?.location).toBe("2:2:4");

    // High PER (> 0.35) or hold does not unlock.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 4 },
        spanStart: { surah: 2, ayah: 2, word: 4 },
        per: 0.36,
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
        id: "err-skip",
        location: "2:2:4",
        reason: "retry",
        severity: "major",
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

  it("reveals blocked skipped_passage word and reopens gate when revealHint is called", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-skip-hint",
      state: "confirmed",
      errorClass: "skipped_passage",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.9,
    });

    expect(gate.revealHint()).toEqual([
      {
        type: "resolve",
        id: "err-skip-hint",
        location: "2:2:4",
        reason: "hint",
        severity: "major",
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

  it("marks pronunciation error classes as non-blocking word findings without locking the gate", () => {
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
      ).toMatchObject([
        {
          type: "error",
          mistake: { id: `pron-${errorClass}`, errorClass, location: "2:2:4" },
        },
      ]);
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

  it("unlocks blocked merged-word skipped_passage error on retry of either merged Tilawa position (8:6:4 / 8:6:5)", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-merged",
      state: "confirmed",
      errorClass: "skipped_passage",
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
        severity: "major",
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

  it("reveals fallback next word on silent Hint when unblocked, and prioritizes active blocked skipped_passage error", () => {
    const gate = new RevealGate();

    expect(gate.revealHint()).toEqual([]);

    expect(gate.revealHint({ surah: 2, ayah: 2, word: 1 })).toEqual([
      {
        type: "reveal",
        location: "2:2:1",
        ref: { surah: 2, ayah: 2, word: 1 },
        spanStart: "2:2:1",
        verseKey: "2:2",
        hinted: true,
      },
    ]);
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 2,
      word: 1,
    });
    expect(gate.getSnapshot().hintedLocations.has("2:2:1")).toBe(true);

    // When blocked on skipped_passage, active blocked error takes priority over fallbackNextRef.
    gate.handleChecker({
      id: "err-hint",
      state: "confirmed",
      errorClass: "skipped_passage",
      location: { surah: 2, ayah: 2, word: 2 },
      confidence: 0.9,
    });
    expect(gate.revealHint({ surah: 2, ayah: 2, word: 9 })).toEqual([
      {
        type: "resolve",
        id: "err-hint",
        location: "2:2:2",
        reason: "hint",
        severity: "major",
      },
      {
        type: "reveal",
        location: "2:2:2",
        ref: { surah: 2, ayah: 2, word: 2 },
        spanStart: "2:2:1",
        verseKey: "2:2",
        hinted: true,
      },
    ]);
  });

  it("blocks skipping an entire ayah without revealing later ayahs (2:1 -> 2:3), then unlocks on retrying 2:2", () => {
    const gate = new RevealGate();

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 1 },
        spanStart: { surah: 2, ayah: 1, word: 1 },
      }),
    ).toHaveLength(1);

    // Skipping straight to 2:3 must block on 2:2:1 and not reveal 2:3.
    const skipEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 3, word: 2 },
      spanStart: { surah: 2, ayah: 3, word: 1 },
    });
    expect(skipEvents).toEqual([
      {
        type: "error",
        mistake: {
          id: "skip:2:2:1#1",
          errorClass: "skipped_passage",
          location: "2:2:1",
          ref: { surah: 2, ayah: 2, word: 1 },
          confidence: 1,
        },
      },
    ]);
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 1,
      word: 1,
    });
    expect(gate.getSnapshot().blockedError?.location).toBe("2:2:1");

    // Going back and reciting 2:2 cleanly unlocks and reveals 2:2:2.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 2 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        per: 0.05,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "skip:2:2:1#1",
        location: "2:2:1",
        reason: "retry",
        severity: "major",
      },
      {
        type: "reveal",
        location: "2:2:2",
        ref: { surah: 2, ayah: 2, word: 2 },
        spanStart: "2:1:1",
        verseKey: "2:2",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
  });

  it("blocks abandoning an unfinished ayah early when hasWord confirms 3+ remaining words", () => {
    const gate = new RevealGate({
      hasWord: (ref) =>
        ref.surah === 2 && ref.ayah === 2 && ref.word <= 6,
    });

    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
    });

    const events = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 3, word: 1 },
      spanStart: { surah: 2, ayah: 3, word: 1 },
    });
    expect(events).toEqual([
      {
        type: "error",
        mistake: {
          id: "skip:2:2:4#1",
          errorClass: "skipped_passage",
          location: "2:2:4",
          ref: { surah: 2, ayah: 2, word: 4 },
          confidence: 1,
        },
      },
    ]);
    expect(gate.getSnapshot().blockedError?.location).toBe("2:2:4");
  });

  it("marks 1-2 omitted words red without blocking, bridges contiguous spanStart to leave zero blank holes, and clears unresolved suspected errors after 2+ words", () => {
    const gate = new RevealGate({
      confirmWordBeforeReveal: true,
      hasWord: (ref) =>
        ref.surah === 92 &&
        (ref.ayah === 6 ? ref.word <= 2 : ref.ayah <= 12 && ref.word <= 6),
    });

    // Lock at 92:6:2, then continue to 92:7:2 with spanStart 92:7:1; cost <= 0.35 reveals smoothly without stalling.
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 6, word: 2 },
      spanStart: { surah: 92, ayah: 6, word: 1 },
      cost: 0.31,
    });
    const prevCommit = gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 7, word: 2 },
      spanStart: { surah: 92, ayah: 7, word: 2 },
      cost: 0.32,
    });
    // Missing 1 word (92:7:1) marks 92:7:1 red as omitted_word while committing 92:6:2 and continuing to 92:7:2.
    expect(prevCommit).toMatchObject([
      { type: "reveal", location: "92:6:2" },
      {
        type: "error",
        mistake: { errorClass: "omitted_word", location: "92:7:1" },
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    // Flushing 92:7:2 bridges spanStart from revealedUpTo (92:7:1) so dom-controller has zero blank holes.
    expect(gate.flushPendingReveal()).toEqual([
      {
        type: "reveal",
        location: "92:7:2",
        ref: { surah: 92, ayah: 7, word: 2 },
        spanStart: "92:7:1",
        verseKey: "92:7",
      },
    ]);

    // Skipping 2 words at end of ayah (92:11 ends at word 6 -> 92:11:4 to 92:12:1 omits 92:11:5 and 92:11:6)
    // marks both red and continues cleanly without blocking.
    gate.reset();
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 11, word: 4 },
      spanStart: { surah: 92, ayah: 11, word: 1 },
    });
    gate.flushPendingReveal();
    const crossAyahOmit = gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 12, word: 1 },
      spanStart: { surah: 92, ayah: 12, word: 1 },
    });
    expect(crossAyahOmit).toMatchObject([
      {
        type: "error",
        mistake: { errorClass: "omitted_word", location: "92:11:5" },
      },
      {
        type: "error",
        mistake: { errorClass: "omitted_word", location: "92:11:6" },
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(gate.flushPendingReveal()).toMatchObject([
      {
        type: "reveal",
        location: "92:12:1",
        spanStart: "92:11:6",
      },
    ]);
  });

  it("unlocks when user rewinds and re-recites an ayah cleanly even if blocked word frame is skipped or PER is <= 0.35", () => {
    const gate = new RevealGate();

    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 5 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
    });

    gate.handleChecker({
      id: "err-mistake",
      state: "confirmed",
      errorClass: "skipped_passage",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.9,
    });

    // Rambling further ahead past the skipped word must stay blocked.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 6 },
        spanStart: { surah: 2, ayah: 2, word: 5 },
        per: 0.05,
      }),
    ).toEqual([]);

    // User restarts from the beginning of the ayah (2:2:1 -> 2:2:2 -> 2:2:3) and steps straight onto 2:2:5 (skipping exact frame at 2:2:4) with PER 0.30.
    // Rewind words emit cursor events so the active green cursor tracks progress back toward the mistake.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 1 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      }),
    ).toEqual([
      {
        type: "cursor",
        location: "2:2:1",
        ref: { surah: 2, ayah: 2, word: 1 },
      },
    ]);
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 3 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      }),
    ).toEqual([
      {
        type: "cursor",
        location: "2:2:3",
        ref: { surah: 2, ayah: 2, word: 3 },
      },
    ]);

    const unlockEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 5 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0.3,
      hold: false,
    });
    expect(unlockEvents).toEqual([
      {
        type: "resolve",
        id: "err-mistake",
        location: "2:2:4",
        reason: "retry",
        severity: "major",
      },
      {
        type: "reveal",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        spanStart: "2:2:1",
        verseKey: "2:2",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
  });

  it("ignores later confirmed mistakes while an earlier blocking skipped_passage mistake is active", () => {
    const gate = new RevealGate();

    gate.handleChecker({
      id: "err-early",
      state: "confirmed",
      errorClass: "skipped_passage",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.9,
    });

    expect(
      gate.handleChecker({
        id: "err-later",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 6 },
        confidence: 0.92,
      }),
    ).toEqual([]);
    expect(gate.getSnapshot().blockedError?.id).toBe("err-early");
  });

  it("reveals locked words within Tilawa's cost window and holds reveals while a suspected error is open for 1 word before expiring on continued recitation", () => {
    const gate = new RevealGate();

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 3 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.05,
      }),
    ).toHaveLength(1);

    // Tilawa's own locked words (including moderate cost <= 0.35) reveal cleanly without false stalls.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 4 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.29,
      }),
    ).toHaveLength(1);

    // Suspected mistake on word 5 holds word 5 for confirmation.
    gate.handleChecker({
      id: "err-sus",
      state: "suspected",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 5 },
      confidence: 0.85,
    });

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.1,
      }),
    ).toEqual([]);

    // Self-correction resolves the suspected error and reveals the corrected word.
    expect(
      gate.handleChecker({
        id: "err-sus",
        state: "resolved",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 5 },
        confidence: 0.85,
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        spanStart: "2:2:1",
        verseKey: "2:2",
      },
    ]);

    // If an unresolved suspected error is passed by 2+ clean words, it expires instead of freezing recitation.
    gate.handleChecker({
      id: "err-sus-2",
      state: "suspected",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 6 },
      confidence: 0.8,
    });
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 8 },
        spanStart: { surah: 2, ayah: 2, word: 5 },
      }),
    ).toMatchObject([{ type: "reveal", location: "2:2:8", spanStart: "2:2:5" }]);
  });

  it("confirmWordBeforeReveal prevents wrong word 4 and next word 5 from revealing or shifting red on mistake", () => {
    const gate = new RevealGate({ confirmWordBeforeReveal: true });

    // Initial lock on 2:2:1..2:2:2 reveals word 1 immediately and stages word 2.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 2 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.02,
      }).map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:2:1"]);

    // Moving to word 3 commits word 2 and stages word 3.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 3 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.02,
      }).map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:2:2"]);

    // Starting word 4 commits clean word 3 and stages word 4 (still hidden pending confirmation!).
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 4 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.04,
      }).map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:2:3"]);
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 2,
      word: 3,
    });
    expect(gate.hasPendingReveal()).toBe(true);

    // Checker suspects word 4 -> pending reveal for word 4 is dropped (never reveals!).
    gate.handleChecker({
      id: "err-4",
      state: "suspected",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 4 },
      confidence: 0.9,
    });
    expect(gate.hasPendingReveal()).toBe(false);
    expect(gate.flushPendingReveal()).toEqual([]);

    // Next word 5 arrives before confirmation: still suppresses 4 & 5.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 5 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        cost: 0.02,
      }),
    ).toEqual([]);

    // Checker confirms mistake on word 4 -> error lands on EXACT wrong word 2:2:4,
    // without blocking continuation into word 5 (revealed on pause flush).
    expect(
      gate.handleChecker({
        id: "err-4",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 4 },
        confidence: 0.92,
      }),
    ).toEqual([
      {
        type: "error",
        mistake: {
          id: "err-4",
          errorClass: "wrong_word",
          location: "2:2:4",
          ref: { surah: 2, ayah: 2, word: 4 },
          expected: undefined,
          observed: undefined,
          confidence: 0.92,
        },
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(gate.flushPendingReveal()).toEqual([
      {
        type: "reveal",
        location: "2:2:5",
        ref: { surah: 2, ayah: 2, word: 5 },
        spanStart: "2:2:1",
        verseKey: "2:2",
      },
    ]);
  });

  it("emits deduplicated cursor events when re-reading an already-revealed ayah", () => {
    const gate = new RevealGate();

    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 4 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
    });

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 1 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      }),
    ).toEqual([
      {
        type: "cursor",
        location: "2:2:1",
        ref: { surah: 2, ayah: 2, word: 1 },
      },
    ]);

    // Repeated position at same word is deduplicated.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 1 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      }),
    ).toEqual([]);

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 2 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
      }),
    ).toEqual([
      {
        type: "cursor",
        location: "2:2:2",
        ref: { surah: 2, ayah: 2, word: 2 },
      },
    ]);
  });

  it("promoteSuspectedErrors converts unresolved suspected mistake into red error and blocks", () => {
    const gate = new RevealGate({ confirmWordBeforeReveal: true });

    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 2 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      cost: 0.02,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      cost: 0.02,
    });

    gate.handleChecker({
      id: "err-prom",
      state: "suspected",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 2, word: 3 },
      confidence: 0.88,
    });

    expect(gate.hasSuspectedErrors()).toBe(true);
    expect(gate.promoteSuspectedErrors()).toEqual([
      {
        type: "error",
        mistake: {
          id: "err-prom",
          errorClass: "wrong_word",
          location: "2:2:3",
          ref: { surah: 2, ayah: 2, word: 3 },
          expected: undefined,
          observed: undefined,
          confidence: 0.88,
        },
      },
    ]);
    expect(gate.hasSuspectedErrors()).toBe(false);
    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 2,
      word: 3,
    });
  });

  it("ignores hold: true without emitting synthetic cost errors", () => {
    const gate = new RevealGate({
      confirmWordBeforeReveal: true,
      hasWord: (ref) => ref.surah === 2 && ref.ayah === 2 && ref.word <= 7,
    });

    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      cost: 0.02,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 4 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      cost: 0.02,
    });

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 2, word: 4 },
        spanStart: { surah: 2, ayah: 2, word: 1 },
        hold: true,
      }),
    ).toEqual([]);
    expect(gate.hasSuspectedErrors()).toBe(false);
    expect(gate.promoteSuspectedErrors()).toEqual([]);
  });

  it("allows free initial start before anchoring on a visible page, then ignores off-page positions and checker errors while allowing sequential rollover", () => {
    const activeBounds = {
      first: { surah: 2, ayah: 1, word: 1 },
      last: { surah: 2, ayah: 5, word: 12 },
    };
    const gate = new RevealGate({
      confirmWordBeforeReveal: true,
      hasWord: (ref) => ref.surah === 2 && ref.ayah === 5 && ref.word <= 12,
      getActiveWordBounds: () => activeBounds,
    });

    // Before anchoring onto the visible page, starting Surah 112 from another page IS allowed.
    expect(
      gate
        .handlePosition({
          state: "locked",
          word: { surah: 112, ayah: 1, word: 2 },
          spanStart: { surah: 112, ayah: 1, word: 1 },
          cost: 0.02,
        })
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["112:1:1"]);
    expect(gate.flushPendingReveal()).toMatchObject([{ location: "112:1:2" }]);

    // Reset clears anchoring so a new session can anchor directly on page 2.
    gate.reset();

    // Anchor in the middle of the last ayah on the page (2:5:3); off-page positions & checker errors are rejected afterward.
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 5, word: 3 },
      spanStart: { surah: 2, ayah: 5, word: 1 },
      cost: 0.02,
    });
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 1, ayah: 1, word: 1 },
        spanStart: { surah: 1, ayah: 1, word: 1 },
      }),
    ).toEqual([]);
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 6, word: 1 },
        spanStart: { surah: 2, ayah: 6, word: 1 },
      }),
    ).toEqual([]);
    expect(
      gate.handleChecker({
        id: "offpage-err",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 31, ayah: 5, word: 1 },
        confidence: 0.99,
      }),
    ).toEqual([]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    // Advance sequentially to the end of the page (2:5:12); mutashabihat/jump to 31:5:1 is still rejected.
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 5, word: 12 },
      spanStart: { surah: 2, ayah: 5, word: 1 },
      cost: 0.02,
    });
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 31, ayah: 5, word: 1 },
        spanStart: { surah: 31, ayah: 5, word: 1 },
      }),
    ).toEqual([]);

    // Continuing sequentially after reaching 2:5:12 into 2:6:1 commits 2:5:12 and stages 2:6:1.
    const nextAyahEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 6, word: 1 },
      spanStart: { surah: 2, ayah: 5, word: 12 },
      cost: 0.02,
    });
    expect(
      nextAyahEvents.map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:5:12"]);
    expect(
      gate.flushPendingReveal().map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:6:1"]);

    // Mid-ayah page break rollover (page ends at 2:24:11 -> user recites 2:24:12).
    const midAyahGate = new RevealGate({
      confirmWordBeforeReveal: true,
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 17, word: 1 },
        last: { surah: 2, ayah: 24, word: 11 },
      }),
    });
    midAyahGate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 24, word: 11 },
      spanStart: { surah: 2, ayah: 24, word: 10 },
      cost: 0.02,
    });
    expect(
      midAyahGate
        .handlePosition({
          state: "locked",
          word: { surah: 2, ayah: 24, word: 12 },
          spanStart: { surah: 2, ayah: 24, word: 10 },
          cost: 0.02,
        })
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:24:11"]);
    expect(
      midAyahGate
        .flushPendingReveal()
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:24:12"]);

    // Next-surah boundary rollover (page ends at 1:7:9 -> user recites 2:1:1).
    const surahGate = new RevealGate({
      confirmWordBeforeReveal: true,
      hasWord: (ref) => ref.surah === 1 && ref.ayah === 7 && ref.word <= 9,
      getActiveWordBounds: () => ({
        first: { surah: 1, ayah: 1, word: 1 },
        last: { surah: 1, ayah: 7, word: 9 },
      }),
    });
    surahGate.handlePosition({
      state: "locked",
      word: { surah: 1, ayah: 7, word: 9 },
      spanStart: { surah: 1, ayah: 7, word: 8 },
      cost: 0.02,
    });
    expect(
      surahGate
        .handlePosition({
          state: "locked",
          word: { surah: 2, ayah: 1, word: 1 },
          spanStart: { surah: 2, ayah: 1, word: 1 },
          cost: 0.02,
        })
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["1:7:9"]);
    expect(
      surahGate
        .flushPendingReveal()
        .map((e) => (e.type === "reveal" ? e.location : e.type)),
    ).toEqual(["2:1:1"]);
  });

  it("rejects cursor and checker emissions from the previous actual page across a same-ayah page boundary", () => {
    const gate = new RevealGate({
      getActiveWordBounds: () => ({
        first: { surah: 2, ayah: 24, word: 12 },
        last: { surah: 2, ayah: 25, word: 3 },
      }),
    });
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 24, word: 12 },
        spanStart: { surah: 2, ayah: 24, word: 12 },
      }),
    ).toMatchObject([{ type: "reveal", location: "2:24:12" }]);

    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 24, word: 11 },
        spanStart: { surah: 2, ayah: 24, word: 11 },
      }),
    ).toEqual([]);
    expect(
      gate.handleChecker({
        id: "previous-page",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 24, word: 11 },
        confidence: 0.99,
      }),
    ).toEqual([]);
  });

  it("ignores stale jump-back suspected and confirmed checker errors behind revealed ayahs and still allows 1-word lag confirmation", () => {
    const gate = new RevealGate({
      confirmWordBeforeReveal: true,
      hasWord: (ref) => ref.surah === 2 && ref.ayah <= 5 && ref.word <= 5,
    });

    // Advance sequentially through finished ayahs 2..4 into ayah 2:5:3.
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 5 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      cost: 0.02,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 3, word: 5 },
      spanStart: { surah: 2, ayah: 3, word: 1 },
      cost: 0.02,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 4, word: 5 },
      spanStart: { surah: 2, ayah: 4, word: 1 },
      cost: 0.02,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 5, word: 3 },
      spanStart: { surah: 2, ayah: 5, word: 1 },
      cost: 0.02,
    });
    gate.flushPendingReveal();
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 5,
      word: 3,
    });

    // Stale jump-back suspected & confirmed checker errors on ayah 2 must be ignored.
    expect(
      gate.handleChecker({
        id: "stale-sus",
        state: "suspected",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 4 },
        confidence: 0.9,
      }),
    ).toEqual([]);
    expect(
      gate.handleChecker({
        id: "stale-conf",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 4 },
        confidence: 0.95,
      }),
    ).toEqual([]);
    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 5,
      word: 3,
    });

    // Subsequent confirmed checker error on 2:5:4 marks 2:5:4 red without blocking.
    expect(
      gate.handleChecker({
        id: "err-active",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 5, word: 4 },
        confidence: 0.92,
      }),
    ).toMatchObject([
      {
        type: "error",
        mistake: { location: "2:5:4", errorClass: "wrong_word" },
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    // Late confirmation in the same or immediately preceding ayah marks red cleanly while 2+ ayahs behind is rejected.
    const lagGate = new RevealGate();
    lagGate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 3, word: 2 },
      spanStart: { surah: 2, ayah: 3, word: 1 },
    });
    expect(
      lagGate.handleChecker({
        id: "lag-prev-ayah",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 2, word: 3 },
        confidence: 0.9,
      }),
    ).toMatchObject([{ type: "error", mistake: { location: "2:2:3" } }]);
    expect(
      lagGate.handleChecker({
        id: "lag-too-old",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 1, word: 2 },
        confidence: 0.9,
      }),
    ).toEqual([]);
  });

  it("supports easy, medium, and strict strictness profiles, live switching, and red-word retry across all levels", () => {
    // 1. Default ("easy") ignores sub-0.60 checker errors, acoustic spikes, and holds, while keeping >=0.60 errors.
    const easyGate = new RevealGate();
    expect(easyGate.getStrictness()).toBe("easy");
    easyGate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 1, word: 1 },
      spanStart: { surah: 2, ayah: 1, word: 1 },
      cost: 0.05,
    });
    expect(
      easyGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 2 },
        spanStart: { surah: 2, ayah: 1, word: 1 },
        cost: 0.48,
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "2:1:2",
        ref: { surah: 2, ayah: 1, word: 2 },
        spanStart: "2:1:1",
        verseKey: "2:1",
      },
    ]);
    expect(
      easyGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 3 },
        spanStart: { surah: 2, ayah: 1, word: 1 },
        hold: true,
      }),
    ).toEqual([]);
    expect(
      easyGate.handleChecker({
        id: "low-conf-easy",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 1, word: 3 },
        confidence: 0.52,
      }),
    ).toEqual([]);
    expect(
      easyGate.handleChecker({
        id: "high-conf-easy",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 2, ayah: 1, word: 3 },
        confidence: 0.75,
      }),
    ).toMatchObject([{ type: "error", mistake: { location: "2:1:3" } }]);
    // Cleanly repeating the red word clears the red highlight on easy too.
    expect(
      easyGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 3 },
        spanStart: { surah: 2, ayah: 1, word: 3 },
        cost: 0.05,
        per: 0.02,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "high-conf-easy",
        location: "2:1:3",
        reason: "retry",
        severity: "major",
      },
      { type: "cursor", location: "2:1:3", ref: { surah: 2, ayah: 1, word: 3 } },
    ]);

    // 2. "medium" catches >=0.50 checker mistakes and rising-edge acoustic spikes (cost >= 0.36, delta >= 0.08)
    // without flagging the very first locked word or decaying recentCost tails on subsequent clean words.
    const medGate = new RevealGate({ strictness: "medium" });
    // First word even with elevated cost is never flagged without a prior baseline.
    expect(
      medGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 1 },
        spanStart: { surah: 2, ayah: 1, word: 1 },
        cost: 0.38,
      }),
    ).toMatchObject([{ type: "reveal", location: "2:1:1" }]);
    // Drop to clean baseline then spike on word 3 -> non-blocking reveal + error, NO blank hole.
    medGate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 1, word: 2 },
      spanStart: { surah: 2, ayah: 1, word: 1 },
      cost: 0.1,
    });
    expect(
      medGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 3 },
        spanStart: { surah: 2, ayah: 1, word: 2 },
        cost: 0.42,
      }),
    ).toMatchObject([
      { type: "reveal", location: "2:1:3", spanStart: "2:1:2" },
      { type: "error", mistake: { location: "2:1:3", errorClass: "wrong_word" } },
    ]);
    // Decaying recentCost tail on word 4 (0.37 < 0.42) must NOT trigger another false red mark.
    expect(
      medGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 4 },
        spanStart: { surah: 2, ayah: 1, word: 3 },
        cost: 0.37,
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "2:1:4",
        ref: { surah: 2, ayah: 1, word: 4 },
        spanStart: "2:1:3",
        verseKey: "2:1",
      },
    ]);
    // Repeating 2:1:3 cleanly resolves its acoustic red highlight.
    const resolveMed = medGate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 1, word: 3 },
      spanStart: { surah: 2, ayah: 1, word: 3 },
      cost: 0.12,
      per: 0.05,
    });
    expect(resolveMed[0]).toMatchObject({
      type: "resolve",
      location: "2:1:3",
      reason: "retry",
    });

    // 3. "strict" (and live switch without resetting revealedUpTo) accepts >=0.42 checker errors,
    // catches hold events non-blockingly, and promotes unresolved suspected errors when advancing.
    medGate.setStrictness("strict");
    expect(medGate.getStrictness()).toBe("strict");
    expect(medGate.getSnapshot().revealedUpTo).toEqual({
      surah: 2,
      ayah: 1,
      word: 4,
    });

    expect(
      medGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 5 },
        spanStart: { surah: 2, ayah: 1, word: 4 },
        hold: true,
        cost: 0.25,
      }),
    ).toMatchObject([
      { type: "reveal", location: "2:1:5", spanStart: "2:1:4" },
      { type: "error", mistake: { location: "2:1:5", errorClass: "wrong_word" } },
    ]);
    // Same-word clean retry after high cost resolves in place on strict.
    expect(
      medGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 5 },
        spanStart: { surah: 2, ayah: 1, word: 5 },
        cost: 0.14,
        per: 0.04,
      }),
    ).toMatchObject([
      { type: "resolve", location: "2:1:5", reason: "retry" },
      { type: "cursor", location: "2:1:5" },
    ]);

    // Low-confidence suspected error (0.45) is promoted to red once user advances 2 words past it.
    medGate.handleChecker({
      id: "strict-sus-6",
      state: "suspected",
      errorClass: "wrong_word",
      location: { surah: 2, ayah: 1, word: 6 },
      confidence: 0.45,
    });
    expect(
      medGate.handlePosition({
        state: "locked",
        word: { surah: 2, ayah: 1, word: 8 },
        spanStart: { surah: 2, ayah: 1, word: 5 },
        cost: 0.1,
      }),
    ).toMatchObject([
      { type: "error", mistake: { id: "strict-sus-6", location: "2:1:6" } },
      { type: "reveal", location: "2:1:8", spanStart: "2:1:5" },
    ]);
  });

  it("never leaves blank opening words or future red errors across unrevealed ayahs", () => {
    const gate = new RevealGate({
      strictness: "strict",
      getActiveWordBounds: () => ({
        first: { surah: 92, ayah: 1, word: 1 },
        last: { surah: 92, ayah: 14, word: 3 },
      }),
    });

    // Initial lock landing on word 2 (92:1:2) snaps spanStart back to word 1 (92:1:1).
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 92, ayah: 1, word: 2 },
        spanStart: { surah: 92, ayah: 1, word: 2 },
        cost: 0.05,
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "92:1:2",
        ref: { surah: 92, ayah: 1, word: 2 },
        spanStart: "92:1:1",
        verseKey: "92:1",
      },
    ]);

    // Advance sequentially to 92:2:2.
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 2, word: 2 },
      spanStart: { surah: 92, ayah: 1, word: 1 },
      cost: 0.05,
    });

    // Out-of-order future checker errors across unrevealed ayah 3 (e.g. 92:4:2) must be rejected.
    expect(
      gate.handleChecker({
        id: "future-err",
        state: "confirmed",
        errorClass: "wrong_word",
        location: { surah: 92, ayah: 4, word: 2 },
        confidence: 0.9,
      }),
    ).toEqual([]);
    expect(gate.getSnapshot().revealedUpTo).toEqual({
      surah: 92,
      ayah: 2,
      word: 2,
    });
  });

  it("does not deadlock on a belated skipped_passage behind already-revealed ayahs so the next ayah stays reachable", () => {
    const gate = new RevealGate({ strictness: "strict" });
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 4, word: 3 },
      spanStart: { surah: 92, ayah: 4, word: 1 },
      cost: 0.05,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 5, word: 4 },
      spanStart: { surah: 92, ayah: 4, word: 1 },
      cost: 0.05,
    });

    // Belated skipped_passage on ayah 4 after ayah 5 is already revealed must mark red WITHOUT blocking ayah 6.
    expect(
      gate.handleChecker({
        id: "late-skip-4",
        state: "confirmed",
        errorClass: "skipped_passage",
        location: { surah: 92, ayah: 4, word: 1 },
        confidence: 0.9,
      }),
    ).toMatchObject([
      {
        type: "error",
        mistake: { id: "late-skip-4", location: "92:4:1", errorClass: "skipped_passage" },
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    // Reading ayah 6 next must reveal cleanly instead of being deadlocked on ayah 4.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 92, ayah: 6, word: 1 },
        spanStart: { surah: 92, ayah: 5, word: 4 },
        cost: 0.05,
      }),
    ).toEqual([
      {
        type: "reveal",
        location: "92:6:1",
        ref: { surah: 92, ayah: 6, word: 1 },
        spanStart: "92:5:4",
        verseKey: "92:6",
      },
    ]);
  });

  it("anchors skipped_passage on the exact next unrevealed word mid-ayah and bridges Hint reveals without leaving blank holes", () => {
    const alLaylWordCounts: Record<number, number> = {
      10: 2,
      11: 6,
      12: 3,
      13: 4,
    };
    const gate = new RevealGate({
      hasWord: (ref) =>
        ref.surah === 92 &&
        ref.word >= 1 &&
        ref.word <= (alLaylWordCounts[ref.ayah] ?? 0),
    });

    // Recite through 92:10:2 and first word of ayah 11 (92:11:1).
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 10, word: 2 },
      spanStart: { surah: 92, ayah: 10, word: 1 },
      cost: 0.04,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 11, word: 1 },
      spanStart: { surah: 92, ayah: 10, word: 1 },
      cost: 0.04,
    });

    // Skip rest of ayah 11 + ayah 12 and jump straight to 92:13:1.
    const skipEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 13, word: 1 },
      spanStart: { surah: 92, ayah: 13, word: 1 },
      cost: 0.05,
    });
    // Must block at 92:11:2 (first unrevealed word), NOT 92:12:1!
    expect(skipEvents).toMatchObject([
      {
        type: "error",
        mistake: {
          errorClass: "skipped_passage",
          location: "92:11:2",
        },
      },
    ]);

    // Pressing Hint resolves 92:11:2 and bridges from 92:11:1 so zero blank gap can form.
    expect(gate.revealHint()).toEqual([
      {
        type: "resolve",
        id: expect.any(String),
        location: "92:11:2",
        reason: "hint",
        severity: "major",
      },
      {
        type: "reveal",
        location: "92:11:2",
        ref: { surah: 92, ayah: 11, word: 2 },
        spanStart: "92:11:1",
        verseKey: "92:11",
        hinted: true,
      },
    ]);
  });

  it("clears red words during blocked rewind and unblocks cleanly when re-locking 1-2 words past the blocked word", () => {
    const alLaylWordCounts: Record<number, number> = {
      10: 2,
      11: 6,
      12: 3,
      13: 4,
    };
    const gate = new RevealGate({
      hasWord: (ref) =>
        ref.surah === 92 &&
        ref.word >= 1 &&
        ref.word <= (alLaylWordCounts[ref.ayah] ?? 0),
    });

    // Recite ayah 10 with a red mistake on 92:10:2, then 92:11:1.
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 10, word: 1 },
      spanStart: { surah: 92, ayah: 10, word: 1 },
      cost: 0.05,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 10, word: 2 },
      spanStart: { surah: 92, ayah: 10, word: 1 },
      cost: 0.05,
    });
    gate.handleChecker({
      id: "err-10-2",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 92, ayah: 10, word: 2 },
      confidence: 0.9,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 11, word: 1 },
      spanStart: { surah: 92, ayah: 10, word: 1 },
      cost: 0.05,
    });

    // Jump to ayah 13 -> blocks at 92:11:2.
    gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 13, word: 1 },
      spanStart: { surah: 92, ayah: 13, word: 1 },
      cost: 0.05,
    });
    expect(gate.getSnapshot().blockedError?.location).toBe("92:11:2");

    // Staying on ayah 13 must remain blocked.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 92, ayah: 13, word: 2 },
        spanStart: { surah: 92, ayah: 13, word: 1 },
        cost: 0.05,
        per: 0.02,
      }),
    ).toEqual([]);
    expect(gate.getSnapshot().blockedError?.location).toBe("92:11:2");

    // Rewinding to ayah 10 moves cursor and clears the red mark on 92:10:2 cleanly.
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 92, ayah: 10, word: 1 },
        spanStart: { surah: 92, ayah: 10, word: 1 },
        cost: 0.12,
        per: 0.05,
      }),
    ).toEqual([
      {
        type: "cursor",
        location: "92:10:1",
        ref: { surah: 92, ayah: 10, word: 1 },
      },
    ]);
    expect(
      gate.handlePosition({
        state: "locked",
        word: { surah: 92, ayah: 11, word: 1 },
        spanStart: { surah: 92, ayah: 10, word: 1 },
        cost: 0.28,
        per: 0.1,
      }),
    ).toEqual([
      {
        type: "resolve",
        id: "err-10-2",
        location: "92:10:2",
        reason: "retry",
        severity: "major",
      },
      {
        type: "cursor",
        location: "92:11:1",
        ref: { surah: 92, ayah: 11, word: 1 },
      },
    ]);

    // Tracker re-locks 1 word past blocked 92:11:2 (spanStart = 92:11:3, best = 92:11:4):
    // must unblock cleanly and bridge from 92:11:1 -> 92:11:4 with no blank gap or deadlock.
    const unblockEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 92, ayah: 11, word: 4 },
      spanStart: { surah: 92, ayah: 11, word: 3 },
      cost: 0.15,
      per: 0.08,
    });
    expect(unblockEvents).toEqual([
      {
        type: "resolve",
        id: expect.any(String),
        location: "92:11:2",
        reason: "retry",
        severity: "major",
      },
      {
        type: "reveal",
        location: "92:11:4",
        ref: { surah: 92, ayah: 11, word: 4 },
        spanStart: "92:11:1",
        verseKey: "92:11",
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();
  });

  it("under quality-gated strategy, reveals clean words immediately while holding high-PER, high-cost, and rising-cost words", () => {
    const gate = new RevealGate({
      revealStrategy: "quality-gated",
      strictness: "medium",
    });

    // Clean word -> reveals immediately with zero staging.
    const e1 = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 1 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0,
      cost: 0.1,
    });
    expect(e1).toHaveLength(1);
    expect(e1[0]).toMatchObject({ type: "reveal", location: "2:2:1" });
    expect(gate.hasPendingReveal()).toBe(false);

    // High cost (> 0.26 for medium) -> held in pendingReveal instead of immediate reveal.
    const e2 = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 2 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0,
      cost: 0.3,
    });
    expect(e2).toEqual([]);
    expect(gate.hasPendingReveal()).toBe(true);

    // Next clean word -> flushes staged word 2 AND reveals word 3 immediately.
    const e3 = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 3 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0,
      cost: 0.12,
    });
    expect(e3.map((e) => (e.type === "reveal" ? e.location : e.type))).toEqual([
      "2:2:2",
      "2:2:3",
    ]);
    expect(gate.hasPendingReveal()).toBe(false);

    // Rising-edge cost delta (>= 0.05) -> held until flushPendingReveal().
    const e4 = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 4 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0,
      cost: 0.19,
    });
    expect(e4).toEqual([]);
    expect(gate.hasPendingReveal()).toBe(true);

    const flushed = gate.flushPendingReveal();
    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toMatchObject({ type: "reveal", location: "2:2:4" });

    // High PER (> 0.25) -> held even when cost is low.
    const e5 = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 2, word: 5 },
      spanStart: { surah: 2, ayah: 2, word: 1 },
      per: 0.31,
      cost: 0.1,
    });
    expect(e5).toEqual([]);
    expect(gate.hasPendingReveal()).toBe(true);
  });

  it("under quality-gated strategy, does not stage clean low-cost bumps below 60% of the strictness ceiling", () => {
    const easyGate = new RevealGate({
      revealStrategy: "quality-gated",
      strictness: "easy",
    });

    const w1 = easyGate.handlePosition({
      state: "locked",
      word: { surah: 1, ayah: 2, word: 1 },
      spanStart: { surah: 1, ayah: 2, word: 1 },
      per: 0,
      cost: 0.04,
    });
    expect(w1).toHaveLength(1);

    // +0.05 bump from 0.04 -> 0.09 stays well below 0.32 * 0.6 (0.192) -> immediate reveal.
    const w2 = easyGate.handlePosition({
      state: "locked",
      word: { surah: 1, ayah: 2, word: 2 },
      spanStart: { surah: 1, ayah: 2, word: 1 },
      per: 0,
      cost: 0.09,
    });
    expect(w2).toHaveLength(1);
    expect(w2[0]).toMatchObject({ type: "reveal", location: "1:2:2" });
    expect(easyGate.hasPendingReveal()).toBe(false);

    // Rising bump above 0.192 (0.09 -> 0.24) still stages for confirmation.
    const w3 = easyGate.handlePosition({
      state: "locked",
      word: { surah: 1, ayah: 2, word: 3 },
      spanStart: { surah: 1, ayah: 2, word: 1 },
      per: 0,
      cost: 0.24,
    });
    expect(w3).toEqual([]);
    expect(easyGate.hasPendingReveal()).toBe(true);
  });

  it("keeps a red word mistake marked when continuing forward without rewinding or during repeated-clause jumps (4:79), and resolves only after a genuine local rewind", () => {
    const gate = new RevealGate({
      strictness: "medium",
      revealStrategy: "quality-gated",
    });

    // Recite 4:79:1..5 ("ما أصابك من حسنة فمن")
    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 5 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      per: 0,
      cost: 0.1,
    });

    // Checker confirms wrong_word on 4:79:6 ("الله") while cursor is still at 4:79:5.
    const errEvents = gate.handleChecker({
      id: "chk-4-79-6",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 4, ayah: 79, word: 6 },
      confidence: 0.85,
    });
    expect(errEvents).toMatchObject([
      { type: "error", mistake: { location: "4:79:6" } },
    ]);

    // Continuing straight to 4:79:7 ("وما") without rewinding must NOT clear 4:79:6.
    const forwardEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 7 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      per: 0,
      cost: 0.12,
    });
    expect(forwardEvents.some((e) => e.type === "resolve")).toBe(false);
    expect(forwardEvents).toMatchObject([
      { type: "reveal", location: "4:79:7" },
    ]);

    // A repeated-clause flicker back to 4:79:2 ("أصابك") then jumping to 4:79:8 ("أصابك")
    // is NOT a local pass over 4:79:6 and must NOT clear 4:79:6.
    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 2 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      per: 0,
      cost: 0.11,
    });
    const jumpEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 8 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      per: 0,
      cost: 0.11,
    });
    expect(jumpEvents.some((e) => e.type === "resolve")).toBe(false);

    // Advancing 6 words ahead to 4:79:12 and briefly matching 4:79:6 from a
    // swapped repeated phrase ("فمن الله" in clause 2) must NOT clear 4:79:6.
    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 12 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      per: 0.04,
      cost: 0,
    });
    const swappedJumpEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 6 },
      spanStart: { surah: 4, ayah: 79, word: 5 },
      per: 0,
      cost: 0.125,
    });
    expect(swappedJumpEvents.some((e) => e.type === "resolve")).toBe(false);

    // Genuinely rewinding to 4:79:5 ("فمن") and then cleanly reciting 4:79:6 ("الله") resolves it.
    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 5 },
      spanStart: { surah: 4, ayah: 79, word: 5 },
      per: 0,
      cost: 0.1,
    });
    const retryEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 6 },
      spanStart: { surah: 4, ayah: 79, word: 5 },
      per: 0,
      cost: 0.1,
    });
    expect(retryEvents).toMatchObject([
      { type: "resolve", id: "chk-4-79-6", location: "4:79:6", reason: "retry" },
      { type: "cursor", location: "4:79:6" },
    ]);
  });

  it("flags sharp acoustic jumps from a clean baseline on strict (4:78:11->12 cost 0 -> 0.219) on the preceding word without flagging decaying tails", () => {
    const gate = new RevealGate({
      strictness: "strict",
      revealStrategy: "quality-gated",
    });

    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 78, word: 11 },
      spanStart: { surah: 4, ayah: 78, word: 1 },
      per: 0.032,
      cost: 0,
    });

    // Sharp jump (0 -> 0.219, delta >= 0.16, cost >= 0.20) when landing on
    // 4:78:12 ("حسنة") attributes the mistake to 4:78:11 ("تصبهم").
    const spikeEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 78, word: 12 },
      spanStart: { surah: 4, ayah: 78, word: 1 },
      per: 0.07,
      cost: 0.219,
    });
    expect(spikeEvents).toMatchObject([
      { type: "reveal", location: "4:78:12" },
      { type: "error", mistake: { location: "4:78:11", errorClass: "wrong_word" } },
    ]);

    // Decaying tail on 4:78:13 (0.188 < 0.219) must NOT trigger a second error.
    const tailEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 78, word: 13 },
      spanStart: { surah: 4, ayah: 78, word: 1 },
      per: 0.063,
      cost: 0.188,
    });
    expect(tailEvents.some((e) => e.type === "error")).toBe(false);

    // Across an ayah boundary (4:79:18 "شهيدا" -> 4:80:1 "من"), a sharp spike
    // on 4:80:1 attributes to 4:79:18 (or skips if 4:79:18 is already marked),
    // never falsely marking 4:80:1 red.
    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 18 },
      spanStart: { surah: 4, ayah: 78, word: 1 },
      per: 0.05,
      cost: 0,
    });
    const boundarySpike = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 80, word: 1 },
      spanStart: { surah: 4, ayah: 78, word: 1 },
      per: 0.08,
      cost: 0.22,
    });
    expect(boundarySpike).toMatchObject([
      { type: "reveal", location: "4:80:1" },
      { type: "error", mistake: { location: "4:79:18", errorClass: "wrong_word" } },
    ]);
  });

  it("allows forward recovery onto an omitted_word and ignores duplicate-frame flickers when tracking rewinds", () => {
    const gate = new RevealGate({ strictness: "medium" });

    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 5 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      cost: 0.1,
    });
    gate.handleChecker({
      id: "omit-4-79-6",
      state: "confirmed",
      errorClass: "omitted_word",
      location: { surah: 4, ayah: 79, word: 6 },
      confidence: 0.85,
    });

    // Forward arrival onto the omitted word cleanly clears it.
    const omittedFix = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 6 },
      spanStart: { surah: 4, ayah: 79, word: 5 },
      cost: 0.1,
    });
    expect(omittedFix).toMatchObject([
      { type: "resolve", id: "omit-4-79-6", location: "4:79:6", reason: "retry" },
      { type: "cursor", location: "4:79:6" },
    ]);

    // Duplicate frame at 4:79:6 while 4:79:7 is marked wrong_word must NOT count as a rewind.
    gate.handleChecker({
      id: "wrong-4-79-7",
      state: "confirmed",
      errorClass: "wrong_word",
      location: { surah: 4, ayah: 79, word: 7 },
      confidence: 0.85,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 6 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      cost: 0.1,
    });
    const forwardPastWrong = gate.handlePosition({
      state: "locked",
      word: { surah: 4, ayah: 79, word: 8 },
      spanStart: { surah: 4, ayah: 79, word: 1 },
      cost: 0.1,
    });
    expect(forwardPastWrong.some((e) => e.type === "resolve")).toBe(false);
  });
});

describe("RevealGate non-memorization word findings", () => {
  it("keeps pronunciation findings on a decoded retry until the engine resolves them", () => {
    const gate = new RevealGate({ wordMapper: (ref) => ref });
    const first = { surah: 2, ayah: 4, word: 1 };
    const second = { surah: 2, ayah: 4, word: 2 };
    gate.handlePosition({ state: "locked", word: second, spanStart: first });
    gate.handleChecker({
      id: "madd-check",
      state: "confirmed",
      errorClass: "madd_short",
      location: first,
      confidence: 0.9,
      severity: "tajweed",
    });
    const retry = gate.handlePosition({
      state: "locked",
      word: first,
      spanStart: first,
      deferPronunciationResolution: true,
    });
    expect(retry.some((event) => event.type === "resolve")).toBe(false);
    expect(gate.handleChecker({
      id: "madd-check",
      state: "resolved",
      errorClass: "madd_short",
      location: first,
      confidence: 0.9,
    })).toContainEqual(expect.objectContaining({ type: "resolve", id: "madd-check" }));
  });

  it("records pronunciation and Tajweed findings as non-blocking word errors and resolves them on retry", () => {
    const gate = new RevealGate({ wordMapper: (ref) => ref });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 4, word: 2 },
      spanStart: { surah: 2, ayah: 4, word: 1 },
    });

    const suspected = gate.handleChecker({
      id: "tajweed-1",
      state: "suspected",
      errorClass: "tajweed_ikhfa",
      location: { surah: 2, ayah: 4, word: 1 },
      confidence: 0.8,
      severity: "tajweed",
      detail: { ruleKey: "ikhfa", severity: "tajweed" },
    });
    expect(suspected).toEqual([
      expect.objectContaining({
        type: "suspected",
        mistake: expect.objectContaining({
          errorClass: "tajweed_ikhfa",
          severity: "tajweed",
          detail: { ruleKey: "ikhfa", severity: "tajweed" },
        }),
      }),
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    const confirmed = gate.handleChecker({
      id: "tajweed-1",
      state: "confirmed",
      errorClass: "tajweed_ikhfa",
      location: { surah: 2, ayah: 4, word: 1 },
      confidence: 0.9,
      severity: "tajweed",
      detail: { ruleKey: "ikhfa", severity: "tajweed" },
    });
    expect(confirmed).toMatchObject([
      {
        type: "error",
        mistake: {
          id: "tajweed-1",
          location: "2:4:1",
          severity: "tajweed",
        },
      },
    ]);
    expect(gate.getSnapshot().blockedError).toBeNull();

    const pronunciation = gate.handleChecker({
      id: "pron-1",
      state: "confirmed",
      errorClass: "madd_short",
      location: { surah: 2, ayah: 4, word: 2 },
      confidence: 0.9,
      severity: "major",
    });
    expect(pronunciation).toMatchObject([
      {
        type: "error",
        mistake: { id: "pron-1", location: "2:4:2", severity: "major" },
      },
    ]);

    const retried = gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 4, word: 1 },
      spanStart: { surah: 2, ayah: 4, word: 1 },
      cost: 0.1,
    });
    expect(retried).toContainEqual({
      type: "resolve",
      id: "tajweed-1",
      location: "2:4:1",
      reason: "retry",
      severity: "tajweed",
    });
  });

  it("maps checker word locations through the injected wordMapper", () => {
    const gate = new RevealGate({
      wordMapper: (ref) => ({ ...ref, word: ref.word - 1 }),
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 2, ayah: 4, word: 2 },
      spanStart: { surah: 2, ayah: 4, word: 1 },
    });
    const events = gate.handleChecker({
      id: "pron-map",
      state: "confirmed",
      errorClass: "madd_short",
      location: { surah: 2, ayah: 4, word: 2 },
      confidence: 0.9,
    });
    expect(events).toMatchObject([
      {
        type: "error",
        mistake: { location: "2:4:1", ref: { surah: 2, ayah: 4, word: 1 } },
      },
    ]);
  });

  it("does not synthesize omitted_word on an unverified gap when skipGapDetection is set while keeping Tilawa gap detection intact", () => {
    const gate = new RevealGate({ wordMapper: (ref) => ref });
    gate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 37, word: 7 },
      spanStart: { surah: 3, ayah: 37, word: 1 },
      skipGapDetection: true,
    });

    // Unverified two-word gap (3:37:8-9) followed by anchor 3:37:10.
    const tajweedGap = gate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 37, word: 10 },
      spanStart: { surah: 3, ayah: 37, word: 10 },
      deferPronunciationResolution: true,
      skipGapDetection: true,
    });
    expect(tajweedGap.some((event) => event.type === "error")).toBe(false);
    expect(tajweedGap).toContainEqual(
      expect.objectContaining({
        type: "reveal",
        location: "3:37:10",
        spanStart: "3:37:7",
      }),
    );

    // Tilawa path (skipGapDetection omitted) still detects genuine 1-2 word omissions.
    const tilawaGate = new RevealGate({ wordMapper: (ref) => ref });
    tilawaGate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 37, word: 7 },
      spanStart: { surah: 3, ayah: 37, word: 1 },
    });
    const tilawaGap = tilawaGate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 37, word: 9 },
      spanStart: { surah: 3, ayah: 37, word: 9 },
    });
    expect(tilawaGap).toContainEqual(
      expect.objectContaining({
        type: "error",
        mistake: expect.objectContaining({
          errorClass: "omitted_word",
          location: "3:37:8",
        }),
      }),
    );
  });

  it("keeps judge wrong_word (cons_sub/cons_del) active across decoded retries until checker resolves, while returning cursor on rewind", () => {
    const gate = new RevealGate({ wordMapper: (ref) => ref });
    const w1 = { surah: 3, ayah: 37, word: 1 };
    const w2 = { surah: 3, ayah: 37, word: 2 };
    const w3 = { surah: 3, ayah: 37, word: 3 };
    gate.handlePosition({
      state: "locked",
      word: w3,
      spanStart: w1,
      skipGapDetection: true,
    });
    gate.handleChecker({
      id: "tajweed:s1:3:37:1:site-cons_sub",
      state: "confirmed",
      errorClass: "wrong_word",
      location: w1,
      confidence: 0.9,
      severity: "major",
      detail: { ruleKey: "cons_sub", severity: "major" },
    });

    // Rewind back to 3:37:1: cursor returns to 3:37:1, but judge cons_sub stays active.
    const rewind = gate.handlePosition({
      state: "locked",
      word: w1,
      spanStart: w1,
      deferPronunciationResolution: true,
      skipGapDetection: true,
    });
    expect(rewind).toContainEqual(
      expect.objectContaining({ type: "cursor", location: "3:37:1" }),
    );
    expect(rewind.some((event) => event.type === "resolve")).toBe(false);

    // Passing acoustic re-check clears the error.
    const resolved = gate.handleChecker({
      id: "tajweed:s1:3:37:1:site-cons_sub",
      state: "resolved",
      errorClass: "wrong_word",
      location: w1,
      confidence: 0.9,
      severity: "major",
      detail: { ruleKey: "cons_sub", severity: "major" },
    });
    expect(resolved).toContainEqual(
      expect.objectContaining({
        type: "resolve",
        id: "tajweed:s1:3:37:1:site-cons_sub",
        location: "3:37:1",
      }),
    );

    // Plain recall wrong_word still resolves on decoded retry after rewinding back onto w2.
    gate.handlePosition({
      state: "locked",
      word: w3,
      spanStart: w3,
      deferPronunciationResolution: true,
      skipGapDetection: true,
    });
    gate.handleChecker({
      id: "tajweed:s1:3:37:2:wrong",
      state: "confirmed",
      errorClass: "wrong_word",
      location: w2,
      confidence: 0.9,
      severity: "major",
      detail: { ruleKey: "wrong_word", severity: "major" },
    });
    const recallRetry = gate.handlePosition({
      state: "locked",
      word: w2,
      spanStart: w2,
      deferPronunciationResolution: true,
      skipGapDetection: true,
    });
    expect(recallRetry).toContainEqual(
      expect.objectContaining({
        type: "resolve",
        id: "tajweed:s1:3:37:2:wrong",
        location: "3:37:2",
      }),
    );
  });

  it("unblocks skipped_passage on verified forward recovery, supports 2-ayah rewind window, and resolves multi-mistake words by id", () => {
    const gate = new RevealGate({
      wordMapper: (ref) => ref,
      maxRewindAyahs: 2,
    });

    gate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 35, word: 1 },
      spanStart: { surah: 3, ayah: 35, word: 1 },
      skipGapDetection: true,
    });
    gate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 37, word: 1 },
      spanStart: { surah: 3, ayah: 37, word: 1 },
      skipGapDetection: true,
    });

    // 2 ayahs behind revealedUpTo (3:35 while at 3:37) is accepted when maxRewindAyahs=2.
    const twoAyahsBack = gate.handleChecker({
      id: "tajweed:s:3:35:1:madd-2",
      state: "confirmed",
      errorClass: "madd_short",
      location: { surah: 3, ayah: 35, word: 1 },
      confidence: 0.85,
      severity: "tajweed",
    });
    expect(twoAyahsBack).toContainEqual(
      expect.objectContaining({ type: "error" }),
    );

    // Add a second distinct mistake on the same word (3:35:1), then resolve only the first id.
    gate.handleChecker({
      id: "tajweed:s:3:35:1:site-vowel_sub",
      state: "confirmed",
      errorClass: "short_vowel",
      location: { surah: 3, ayah: 35, word: 1 },
      confidence: 0.85,
      severity: "major",
    });
    const resolveFirst = gate.handleChecker({
      id: "tajweed:s:3:35:1:madd-2",
      state: "resolved",
      errorClass: "madd_short",
      location: { surah: 3, ayah: 35, word: 1 },
      confidence: 0.85,
      severity: "tajweed",
    });
    expect(resolveFirst).toEqual([
      {
        type: "resolve",
        id: "tajweed:s:3:35:1:madd-2",
        location: "3:35:1",
        reason: "self-corrected",
        severity: "tajweed",
      },
    ]);
    // Resolving the second id still finds it in markedErrors (it was not wiped by the first resolve).
    const resolveSecond = gate.handleChecker({
      id: "tajweed:s:3:35:1:site-vowel_sub",
      state: "resolved",
      errorClass: "short_vowel",
      location: { surah: 3, ayah: 35, word: 1 },
      confidence: 0.85,
      severity: "major",
    });
    expect(resolveSecond).toEqual([
      {
        type: "resolve",
        id: "tajweed:s:3:35:1:site-vowel_sub",
        location: "3:35:1",
        reason: "self-corrected",
        severity: "major",
      },
    ]);

    // A skipped_passage block at 3:37:2 unblocks cleanly when clearBlockedOnForwardRecovery is set.
    gate.handleChecker({
      id: "tajweed:s:3:37:2:skip",
      state: "confirmed",
      errorClass: "skipped_passage",
      location: { surah: 3, ayah: 37, word: 2 },
      confidence: 0.95,
      severity: "major",
    });
    expect(gate.getSnapshot().blockedError?.location).toBe("3:37:2");

    const unblockEvents = gate.handlePosition({
      state: "locked",
      word: { surah: 3, ayah: 37, word: 8 },
      spanStart: { surah: 3, ayah: 37, word: 8 },
      skipGapDetection: true,
      clearBlockedOnForwardRecovery: true,
    });
    expect(gate.getSnapshot().blockedError).toBeNull();
    expect(unblockEvents).toContainEqual({
      type: "resolve",
      id: "tajweed:s:3:37:2:skip",
      location: "3:37:2",
      reason: "uncertain",
      severity: "major",
    });
    expect(unblockEvents).toContainEqual(
      expect.objectContaining({ type: "reveal", location: "3:37:8" }),
    );
  });
});
