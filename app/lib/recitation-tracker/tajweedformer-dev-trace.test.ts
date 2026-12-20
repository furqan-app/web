import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getActiveDevTrace,
  recordDevTraceBookmark,
  recordDevTraceChunk,
  recordDevTraceEvent,
  replayDevTrace,
  resetDevTraceForTest,
  startDevTraceSession,
  type DevTraceSession,
} from "@/app/lib/recitation-tracker/tajweedformer-dev-trace";
import type { ExpectedStreamWord } from "@/app/lib/recitation-tracker/tajweedformer-aligner";

function makeWords(): ExpectedStreamWord[] {
  const defs: Array<[string, number[]]> = [
    ["3:37:1", [20, 31, 4, 31, 21, 31, 3, 31, 24, 31, 27, 34]],
    ["3:37:2", [10, 31, 3, 33, 27, 34]],
    ["3:37:3", [3, 32, 21, 31, 3, 36, 24, 32, 26]],
    ["3:37:4", [7, 31, 13, 31, 26, 32, 26]],
  ];
  return defs.map(([location, units], index) => {
    const [surah, ayah, word] = location.split(":").map(Number);
    return {
      surah,
      ayah,
      wordIndex: index,
      ref: { surah, ayah, word },
      location,
      units,
    };
  });
}

describe("tajweedformer-dev-trace", () => {
  afterEach(() => {
    resetDevTraceForTest();
    vi.unstubAllEnvs();
  });

  it("stays completely inert outside development mode", () => {
    vi.stubEnv("NODE_ENV", "production");
    startDevTraceSession({ strictness: "strict" });
    recordDevTraceChunk({
      startMs: 0,
      endMs: 320,
      speech: true,
      isFinal: false,
      tokens: [{ id: 20, firstMs: 100, lastMs: 120, confidence: 0.99 }],
      settledCount: 1,
    });
    recordDevTraceEvent("lock", { location: "3:37:1" });
    expect(recordDevTraceBookmark("bug")).toBe(0);
    expect(getActiveDevTrace()).toBeNull();
  });

  it("deduplicates streamed tokens, records revisions and bookmarks, and replays deterministically", () => {
    vi.stubEnv("NODE_ENV", "development");
    const words = makeWords();
    startDevTraceSession({ strictness: "strict", scope: "free" });

    const allUnits = words.flatMap((w) => w.units);
    const makeTokens = (count: number, overrideIdx?: number, overrideId?: number) =>
      allUnits.slice(0, count).map((id, i) => ({
        id: i === overrideIdx && overrideId !== undefined ? overrideId : id,
        firstMs: 1000 + i * 80,
        lastMs: 1040 + i * 80,
        confidence: 0.98,
      }));

    // Chunk 1: word 1 arrived with one unsettled trailing glitch
    recordDevTraceChunk({
      startMs: 1000,
      endMs: 2200,
      speech: true,
      isFinal: false,
      tokens: makeTokens(12, 11, 31),
      settledCount: 11,
      activePageBounds: { first: "3:30:1", last: "3:37:4" },
    });
    // Chunk 2: trailing token revised cleanly + words 2 & 3 arrived
    recordDevTraceChunk({
      startMs: 2200,
      endMs: 4200,
      speech: true,
      isFinal: true,
      tokens: makeTokens(allUnits.length),
      settledCount: allUnits.length,
      activePageBounds: { first: "3:30:1", last: "3:37:4" },
    });

    const bookmarkCount = recordDevTraceBookmark("after verse 37", {
      mistakeCounts: { major: 0, tajweed: 0 },
    });
    expect(bookmarkCount).toBe(1);

    const trace = getActiveDevTrace() as DevTraceSession;
    expect(trace).not.toBeNull();
    expect(trace.tokens).toHaveLength(allUnits.length);
    expect(trace.tokenRevisions).toHaveLength(1);
    expect(trace.tokenRevisions[0].index).toBe(11);
    expect(trace.bookmarks).toHaveLength(1);

    const replayed = replayDevTrace({
      trace,
      expectedWords: words,
      strictness: "strict",
      initialState: { cursor: 0, consumedTokens: 0, heldLocation: null },
    });
    expect(
      replayed.allEvents.map(({ event }) => `${event.type}:${event.word.location}`),
    ).toEqual([
      "match:3:37:1",
      "match:3:37:2",
      "match:3:37:3",
      "match:3:37:4",
    ]);
    expect(replayed.finalState.cursor).toBe(4);
  });
});
