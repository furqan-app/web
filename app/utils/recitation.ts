import { PLAYBACK_SPEED_PRESETS, QURAN_LAST_CHAPTER_ID, QURAN_LAST_VERSE_KEY } from "@/app/constants/recitation";
import {
  RecitationDownloadItem,
  RecitationStatus,
  RepeatCount,
  VerseTiming,
} from "@/app/types/recitation";
import { WordWithVerse } from "@/app/types/prisma";
import type { SurahResult } from "@/app/types";
import { getPagePair } from "@/app/utils/quran-pages";
import { toLocaleNumeral } from "@/app/utils/i18n";

export type ChapterEndDecision =
  | { action: "repeat-range" }
  | { action: "chain"; nextChapterId: number }
  | { action: "stop" };

// Decides what should happen once a chapter's audio has fully ended and any
// per-ayah repeat on its last verse is exhausted — the three-way branch from
// docs/plans/recitation-playback.md Addendum 5's chaining decision tree.
// `isRepeatableRange` is false exactly when playback has no bounded range to
// repeat back to: settings.stopPoint === "none" with no play() override
// active. An explicit play() override (a wird's page range, see
// docs/plans/listening-wird-inline-playback.md) always IS a bounded range
// regardless of what the user's persisted stopPoint happens to say — the
// caller computes this, not this function, since only the caller knows
// whether an override is live.
export const decideChapterEnd = (
  currentChapterId: number,
  stopChapterId: number | null,
  isRepeatableRange: boolean,
  rangeRepeatsDone: number,
  rangeRepeatTarget: number,
): ChapterEndDecision => {
  if (currentChapterId === stopChapterId) {
    if (isRepeatableRange && rangeRepeatsDone + 1 < rangeRepeatTarget) {
      return { action: "repeat-range" };
    }
    return { action: "stop" };
  }
  if (currentChapterId < QURAN_LAST_CHAPTER_ID) {
    return { action: "chain", nextChapterId: currentChapterId + 1 };
  }
  return { action: "stop" };
};

export const parseChapterIdFromVerseKey = (verseKey: string): number =>
  Number(verseKey.split(":")[0]);

// RepeatCount stores "infinite" (JSON-safe) instead of Infinity — this
// resolves it back to a comparable number at the point of use.
export const resolveRepeatTarget = (count: RepeatCount): number =>
  count === "infinite" ? Infinity : count;

// Finds the verse whose [timestampFrom, timestampTo) window contains
// currentTimeMs. Uses findLast (reverse search) so if adjacent verse windows
// overlap in legacy cached data (e.g. QDC reciter 10's ~10ms overlaps), the
// newer verse starting at currentTimeMs takes precedence over the preceding
// verse whose trailing window leaked across (#695). Falls back to the last verse
// once playback has moved past the final timestamp_to (e.g. the last few ms of
// the audio file).
export const findActiveVerseTiming = (
  verseTimings: VerseTiming[],
  currentTimeMs: number,
): VerseTiming | undefined => {
  const active = verseTimings.findLast(
    (vt) =>
      currentTimeMs >= calculateVerseStartMs(vt) && currentTimeMs < vt.timestampTo,
  );
  if (active) return active;
  return currentTimeMs >= (verseTimings[verseTimings.length - 1]?.timestampTo ?? 0)
    ? verseTimings[verseTimings.length - 1]
    : undefined;
};

// Word-level location (e.g. "2:5:3") for the segment containing
// currentTimeMs, or null if currentTimeMs falls in a gap between segments
// (silence between words).
export const findActiveWordLocation = (
  verseTiming: VerseTiming,
  currentTimeMs: number,
): string | null => {
  const segment = verseTiming.segments.find(
    ([, startMs, endMs]) => currentTimeMs >= startMs && currentTimeMs < endMs,
  );
  return segment ? `${verseTiming.verseKey}:${segment[0]}` : null;
};

// Calculates the exact starting millisecond for repeating or seeking to `timing`.
// If the first word segment starts slightly before `timestampFrom` (within 150ms skew in QDC metadata),
// seeking to `segments[0][1]` prevents clipping the initial syllable (#791).
export const calculateVerseStartMs = (timing: VerseTiming): number => {
  if (
    timing.segments.length > 0 &&
    timing.segments[0][1] < timing.timestampFrom &&
    timing.timestampFrom - timing.segments[0][1] <= 150
  ) {
    return timing.segments[0][1];
  }
  return timing.timestampFrom;
};

// Calculates the exact cutoff millisecond for `currentTiming` when an ayah repeat
// or stop boundary is active, preventing audio bleed into `nextTiming` while
// preserving the reciter's natural ending breath/pause (#791).
export const calculateVerseCutoffMs = (
  currentTiming: VerseTiming,
  nextTiming?: VerseTiming,
  safetyMarginMs: number = 25,
): number => {
  if (!nextTiming) {
    return currentTiming.timestampTo;
  }

  const currentLastWordEndMs =
    currentTiming.segments.length > 0
      ? currentTiming.segments[currentTiming.segments.length - 1][2]
      : currentTiming.timestampFrom;

  // Determine the next verse's vocal start:
  // QDC's nextTiming.timestampFrom is the calibrated verse partition boundary.
  // In rare cases (e.g. Al-Fatiha 1:2 for Reciter 7, where 1:2 first segment starts at 6025ms
  // while timestampFrom is 6090ms, and 1:1 last word ended at 5840ms), the vocal audio starts early.
  // We only trust nextTiming.segments[0][1] as an early vocal onset if:
  // 1. It is strictly after the current verse's last word with a clear gap (> currentLastWordEndMs + 50)
  //    (filtering out aligner artifacts where segments[0][1] was pinned to the previous word end), AND
  // 2. It is earlier than nextTiming.timestampFrom with skew <= 100ms.
  let nextVocalStartMs = nextTiming.timestampFrom;
  if (nextTiming.segments.length > 0) {
    const firstWordStartMs = nextTiming.segments[0][1];
    const skewMs = nextTiming.timestampFrom - firstWordStartMs;
    if (
      firstWordStartMs > currentLastWordEndMs + 50 &&
      skewMs > 0 &&
      skewMs <= 100
    ) {
      nextVocalStartMs = firstWordStartMs;
    }
  }

  // The inter-verse partition boundary must never overshoot currentTiming.timestampTo,
  // preventing bleed into the subsequent verse when timestampTo < nextTiming.timestampFrom (#791).
  const boundaryMs = Math.min(currentTiming.timestampTo, nextVocalStartMs);
  const targetCutoffMs = boundaryMs - safetyMarginMs;

  // If the last word genuinely ended before the boundary, we floor at lastWordEnd
  // to avoid unnecessarily cutting the last word when the inter-verse gap is very tight (< safetyMarginMs).
  // But if lastWordEnd was pinned to or exceeds boundaryMs (a common QDC forced-aligner artifact),
  // we do not floor at lastWordEnd, as that would eliminate the safety margin and cause bleed.
  const floorMs =
    currentLastWordEndMs < boundaryMs
      ? Math.max(currentTiming.timestampFrom, currentLastWordEndMs)
      : currentTiming.timestampFrom;

  const safeCutoff = Math.max(floorMs, targetCutoffMs);
  return Math.max(currentTiming.timestampFrom, Math.min(boundaryMs, safeCutoff));
};

// Volume envelope for the verse-boundary micro-fade (#791). The cutoff
// pause/seek is executed by a setTimeout whose fire latency can occasionally
// jitter under main-thread load. To ensure silence at cutoff and prevent hardware
// speaker pop/click without attenuating or muffling the reciter's actual words,
// the playback volume ramps linearly to zero across a tight `fadeDurationMs` (default 25ms)
// window immediately before the cutoff (sampled from audio.currentTime).
// Returns 1 outside the fade window and 0 at/after the cutoff.
export const calculateBoundaryFadeVolume = (
  currentTimeMs: number,
  cutoffMs: number,
  fadeDurationMs: number = 25,
): number => {
  const remainingMs = cutoffMs - currentTimeMs;
  if (remainingMs <= 0) return 0;
  if (remainingMs >= fadeDurationMs) return 1;
  return remainingMs / fadeDurationMs;
};

// ── Attach/detach follow (ADR 0050) ─────────────────────────────────────────
// The RecitationFollow leaf's whole decision, as a pure function so it can be
// tested exhaustively without a DOM (the codebase's unit tests never render).
// The leaf feeds it the current + previous recitedPage/anchor and the current
// isFollowing, and acts on the result:
//   none   — do nothing
//   attach — setIsFollowing(true)                    (reader is on the recited page)
//   detach — setIsFollowing(false)                   (user navigated away by hand)
//   follow — setIsFollowing(true) + onFollow(target) (pull the recited page into view)
//
// Convergence note: the leaf must NOT advance its `prevRecitedPage` ref on a
// "follow" result — `onFollow` (ReaderPager.followTo) silently drops the request
// while a drag/commit is in flight, so a stale `prevRecitedPage` is what lets the
// next tick retry. `prevAnchor` always advances. See docs/plans/recitation-playback.md
// Addendum 13 for the transition table.

export type RecitationFollowInput = {
  // null when no session is playing.
  recitedPage: number | null;
  anchor: number;
  isDouble: boolean;
  prevRecitedPage: number | null;
  prevAnchor: number;
  isFollowing: boolean;
};

export type RecitationFollowDecision =
  | { action: "none" }
  | { action: "attach" }
  | { action: "detach" }
  | { action: "follow"; target: number };

export const decideRecitationFollow = ({
  recitedPage,
  anchor,
  isDouble,
  prevRecitedPage,
  prevAnchor,
  isFollowing,
}: RecitationFollowInput): RecitationFollowDecision => {
  if (recitedPage == null) return { action: "none" };

  const { rightPage, leftPage } = getPagePair(anchor);
  const visible = isDouble ? [rightPage, leftPage] : [anchor];
  const followTarget = isDouble ? getPagePair(recitedPage).rightPage : recitedPage;

  if (visible.includes(recitedPage)) {
    // On the recited page (returned to it, or swiped back onto it) — attach.
    return isFollowing ? { action: "none" } : { action: "attach" };
  }

  const recitedPageMoved = recitedPage !== prevRecitedPage;
  const anchorMoved = anchor !== prevAnchor;

  // Fresh session (idle → playing) whose start page isn't the one on screen —
  // e.g. "play from here" on a mark several pages away. Centre on it, and the
  // subsequent visible-window tick attaches.
  if (prevRecitedPage == null) return { action: "follow", target: followTarget };

  if (isFollowing) {
    // A clean manual anchor move away from the recited page (swipe / arrows /
    // sidebar jump) — the recited page did not move, only the reader did. Detach.
    if (anchorMoved && !recitedPageMoved) return { action: "detach" };
    // Otherwise the reader is still tracking: auto-advance moved the recited page
    // across a boundary, or the visible window changed under us (double-view
    // toggle, breakpoint cross). Pull the recited page back into view.
    return { action: "follow", target: followTarget };
  }

  // Detached — the return panel owns the way back; nothing snaps.
  return { action: "none" };
};

// ── Recited-verse label ─────────────────────────────────────────────────────
// The player bar and RecitationReturnStrip both show *where* playback is. A bare
// "7:145" is opaque; this resolves it to localized, pre-formatted parts for the
// `recitation.recitedVerseLabel` ICU string ("آية {ayah} سورة {surah} صفحة {page}").
// Returns null when the verse key / page / surah list isn't resolvable yet —
// callers fall back to the bare verse key.
export const recitedVerseLabelParts = (
  verseKey: string | null,
  page: number | null,
  chapters: SurahResult[],
  locale: string,
): { ayah: string; surah: string; page: string } | null => {
  if (!verseKey || page == null) return null;
  const [surahId, ayah] = verseKey.split(":").map(Number);
  const chapter = chapters.find((c) => c.id === surahId);
  if (!chapter || !ayah) return null;
  return {
    ayah: toLocaleNumeral(ayah, locale),
    surah: locale === "ar" ? chapter.name_arabic : chapter.name_simple,
    page: toLocaleNumeral(page, locale),
  };
};

// ── Offline download display label ──────────────────────────────────────────
// Surah display name by locale — data selection from chapters.json, not
// catalogue copy (same pattern as RecitationSettingsSheet/CustomWirdForm).
export const surahDisplayName = (
  chapter: Pick<SurahResult, "name_arabic" | "name_simple">,
  locale: string,
): string => (locale === "ar" ? chapter.name_arabic : chapter.name_simple);

// The Downloaded section of OfflineRecitationSheet re-derives each item's
// label at render time from live data instead of trusting the persisted
// `item.label`: entries stored before surah/juz labels were localized (and
// any locale switch after download) would otherwise keep showing stale copy.
// Returns the persisted label verbatim when the chapter or reciter can't be
// resolved yet — never blank, never throws.
export const offlineDownloadDisplayLabel = (
  item: Pick<RecitationDownloadItem, "kind" | "key" | "label">,
  opts: {
    chapters: SurahResult[];
    reciterName: string | null | undefined;
    juzWord: string;
    locale: string;
  },
): string => {
  if (!opts.reciterName) return item.label;
  if (item.kind === "surah") {
    const chapter = opts.chapters.find((c) => c.id === item.key);
    if (!chapter) return item.label;
    return `${opts.reciterName} · ${surahDisplayName(chapter, opts.locale)}`;
  }
  if (!Number.isInteger(item.key) || item.key < 1 || item.key > 30) return item.label;
  return `${opts.reciterName} · ${opts.juzWord} ${toLocaleNumeral(item.key, opts.locale)}`;
};

// The verse_key of the first word on a page, used as the default start point
// for the voice panel's play-current-Safha button.
export const getFirstVerseKeyOfPage = (
  lines: Record<string, Array<WordWithVerse>>,
): string | null => {
  const lineKeys = Object.keys(lines).sort((a, b) => Number(a) - Number(b));
  for (const key of lineKeys) {
    const firstWord = lines[key][0];
    if (firstWord) return firstWord.verse_key;
  }
  return null;
};

// ── Skip verse transport decisions ──────────────────────────────────────────

export type SkipVerseDecision =
  | { action: "seek-timing"; targetVerseKey: string; timestampFrom: number }
  | { action: "load-chapter"; chapterId: number }
  | { action: "none" };

export const canSkipToPrevious = (
  currentVerseKey: string | null,
  status: RecitationStatus,
): boolean => {
  if (status === "idle" || !currentVerseKey) return false;
  return currentVerseKey !== "1:1";
};

export const canSkipToNext = (
  currentVerseKey: string | null,
  status: RecitationStatus,
  stopVerseKey: string | null = null,
  stopChapterId: number | null = null,
): boolean => {
  if (status === "idle" || !currentVerseKey) return false;
  if (currentVerseKey === QURAN_LAST_VERSE_KEY) return false;
  if (
    stopVerseKey &&
    currentVerseKey === stopVerseKey &&
    stopChapterId !== null &&
    parseChapterIdFromVerseKey(currentVerseKey) === stopChapterId
  ) {
    return false;
  }
  return true;
};

export const decideSkipVerse = (
  direction: "next" | "prev",
  currentVerseKey: string,
  verseTimings: VerseTiming[],
  currentChapterId: number,
  stopVerseKey: string | null = null,
  stopChapterId: number | null = null,
): SkipVerseDecision => {
  if (direction === "next") {
    if (currentVerseKey === QURAN_LAST_VERSE_KEY) return { action: "none" };
    if (
      stopVerseKey &&
      currentVerseKey === stopVerseKey &&
      stopChapterId !== null &&
      currentChapterId === stopChapterId
    ) {
      return { action: "none" };
    }
    const currentIndex = verseTimings.findIndex((vt) => vt.verseKey === currentVerseKey);
    if (currentIndex >= 0 && currentIndex < verseTimings.length - 1) {
      const nextTiming = verseTimings[currentIndex + 1];
      return {
        action: "seek-timing",
        targetVerseKey: nextTiming.verseKey,
        timestampFrom: nextTiming.timestampFrom,
      };
    }
    if (currentChapterId < QURAN_LAST_CHAPTER_ID) {
      const nextChapterId = currentChapterId + 1;
      if (stopChapterId !== null && nextChapterId > stopChapterId) {
        return { action: "none" };
      }
      return { action: "load-chapter", chapterId: nextChapterId };
    }
    return { action: "none" };
  } else {
    if (currentVerseKey === "1:1") return { action: "none" };
    const currentIndex = verseTimings.findIndex((vt) => vt.verseKey === currentVerseKey);
    if (currentIndex > 0) {
      const prevTiming = verseTimings[currentIndex - 1];
      return {
        action: "seek-timing",
        targetVerseKey: prevTiming.verseKey,
        timestampFrom: prevTiming.timestampFrom,
      };
    }
    if (currentChapterId > 1) {
      return { action: "load-chapter", chapterId: currentChapterId - 1 };
    }
    return { action: "none" };
  }
};

// ── Skip word transport decisions ───────────────────────────────────────────

export type SkipWordDecision =
  | {
      action: "seek";
      targetVerseKey: string;
      wordIndex: number;
      timestampMs: number;
    }
  | {
      action: "load-chapter";
      chapterId: number;
      target: "first-word" | "last-word";
    }
  | { action: "none" };

export const canSkipToPreviousWord = (
  currentVerseKey: string | null,
  status: RecitationStatus,
  currentWordIndex?: number | null,
): boolean => {
  if (status === "idle" || !currentVerseKey) return false;
  if (currentVerseKey === "1:1") {
    if (currentWordIndex !== undefined && (currentWordIndex === null || currentWordIndex <= 1)) {
      return false;
    }
  }
  return true;
};

export const canSkipToNextWord = (
  currentVerseKey: string | null,
  status: RecitationStatus,
  currentWordIndex?: number | null,
  totalWordsInVerse?: number | null,
  stopVerseKey: string | null = null,
  stopChapterId: number | null = null,
): boolean => {
  if (status === "idle" || !currentVerseKey) return false;
  const isStopVerse =
    stopVerseKey &&
    currentVerseKey === stopVerseKey &&
    stopChapterId !== null &&
    parseChapterIdFromVerseKey(currentVerseKey) === stopChapterId;

  if (currentVerseKey === QURAN_LAST_VERSE_KEY || isStopVerse) {
    if (
      currentWordIndex !== undefined &&
      currentWordIndex !== null &&
      totalWordsInVerse !== undefined &&
      totalWordsInVerse !== null &&
      currentWordIndex >= totalWordsInVerse
    ) {
      return false;
    }
  }
  return true;
};

export const decideSkipWord = (
  direction: "next" | "prev",
  currentTimeMs: number,
  currentVerseKey: string,
  verseTimings: VerseTiming[],
  currentChapterId: number,
  stopVerseKey: string | null = null,
  stopChapterId: number | null = null,
): SkipWordDecision => {
  if (direction === "next") {
    if (currentVerseKey === QURAN_LAST_VERSE_KEY) {
      const currentTiming = verseTimings.find((vt) => vt.verseKey === currentVerseKey);
      if (currentTiming && currentTiming.segments.length > 0) {
        const lastSeg = currentTiming.segments[currentTiming.segments.length - 1];
        if (currentTimeMs >= lastSeg[1]) return { action: "none" };
      }
    }

    if (
      stopVerseKey &&
      currentVerseKey === stopVerseKey &&
      stopChapterId !== null &&
      currentChapterId === stopChapterId
    ) {
      const currentTiming = verseTimings.find((vt) => vt.verseKey === currentVerseKey);
      if (currentTiming && currentTiming.segments.length > 0) {
        const lastSeg = currentTiming.segments[currentTiming.segments.length - 1];
        if (currentTimeMs >= lastSeg[1]) return { action: "none" };
      }
    }

    const vIdx = verseTimings.findIndex((vt) => vt.verseKey === currentVerseKey);
    if (vIdx === -1) return { action: "none" };
    const currentTiming = verseTimings[vIdx];

    if (!currentTiming.segments || currentTiming.segments.length === 0) {
      if (vIdx < verseTimings.length - 1) {
        const nextTiming = verseTimings[vIdx + 1];
        return {
          action: "seek",
          targetVerseKey: nextTiming.verseKey,
          wordIndex: nextTiming.segments[0]?.[0] ?? 1,
          timestampMs: nextTiming.segments[0]?.[1] ?? nextTiming.timestampFrom,
        };
      }
      if (currentChapterId < QURAN_LAST_CHAPTER_ID) {
        if (stopChapterId !== null && currentChapterId >= stopChapterId) return { action: "none" };
        return { action: "load-chapter", chapterId: currentChapterId + 1, target: "first-word" };
      }
      return { action: "none" };
    }

    const segIdx = currentTiming.segments.findIndex(
      ([, s, e]) => currentTimeMs >= s && currentTimeMs < e,
    );

    if (segIdx >= 0) {
      if (segIdx < currentTiming.segments.length - 1) {
        const nextSeg = currentTiming.segments[segIdx + 1];
        return {
          action: "seek",
          targetVerseKey: currentTiming.verseKey,
          wordIndex: nextSeg[0],
          timestampMs: nextSeg[1],
        };
      }
      if (currentTiming.verseKey === QURAN_LAST_VERSE_KEY) return { action: "none" };
      if (
        stopVerseKey &&
        currentTiming.verseKey === stopVerseKey &&
        stopChapterId !== null &&
        currentChapterId === stopChapterId
      ) {
        return { action: "none" };
      }
      if (vIdx < verseTimings.length - 1) {
        const nextTiming = verseTimings[vIdx + 1];
        const firstSeg = nextTiming.segments[0];
        return {
          action: "seek",
          targetVerseKey: nextTiming.verseKey,
          wordIndex: firstSeg ? firstSeg[0] : 1,
          timestampMs: firstSeg ? firstSeg[1] : nextTiming.timestampFrom,
        };
      }
      if (currentChapterId < QURAN_LAST_CHAPTER_ID) {
        if (stopChapterId !== null && currentChapterId >= stopChapterId) return { action: "none" };
        return { action: "load-chapter", chapterId: currentChapterId + 1, target: "first-word" };
      }
      return { action: "none" };
    }

    // Gap handling
    if (currentTimeMs < currentTiming.segments[0][1]) {
      const firstSeg = currentTiming.segments[0];
      return {
        action: "seek",
        targetVerseKey: currentTiming.verseKey,
        wordIndex: firstSeg[0],
        timestampMs: firstSeg[1],
      };
    }

    if (currentTimeMs >= currentTiming.segments[currentTiming.segments.length - 1][2]) {
      if (currentTiming.verseKey === QURAN_LAST_VERSE_KEY) return { action: "none" };
      if (
        stopVerseKey &&
        currentTiming.verseKey === stopVerseKey &&
        stopChapterId !== null &&
        currentChapterId === stopChapterId
      ) {
        return { action: "none" };
      }
      if (vIdx < verseTimings.length - 1) {
        const nextTiming = verseTimings[vIdx + 1];
        const firstSeg = nextTiming.segments[0];
        return {
          action: "seek",
          targetVerseKey: nextTiming.verseKey,
          wordIndex: firstSeg ? firstSeg[0] : 1,
          timestampMs: firstSeg ? firstSeg[1] : nextTiming.timestampFrom,
        };
      }
      if (currentChapterId < QURAN_LAST_CHAPTER_ID) {
        if (stopChapterId !== null && currentChapterId >= stopChapterId) return { action: "none" };
        return { action: "load-chapter", chapterId: currentChapterId + 1, target: "first-word" };
      }
      return { action: "none" };
    }

    const nextSeg = currentTiming.segments.find(([, s]) => s > currentTimeMs);
    if (nextSeg) {
      return {
        action: "seek",
        targetVerseKey: currentTiming.verseKey,
        wordIndex: nextSeg[0],
        timestampMs: nextSeg[1],
      };
    }
    return { action: "none" };
  } else {
    // direction === "prev"
    if (currentVerseKey === "1:1") {
      const currentTiming = verseTimings.find((vt) => vt.verseKey === "1:1");
      if (currentTiming && currentTiming.segments.length > 0) {
        const firstSeg = currentTiming.segments[0];
        if (currentTimeMs <= firstSeg[2]) return { action: "none" };
      }
    }

    const vIdx = verseTimings.findIndex((vt) => vt.verseKey === currentVerseKey);
    if (vIdx === -1) return { action: "none" };
    const currentTiming = verseTimings[vIdx];

    if (!currentTiming.segments || currentTiming.segments.length === 0) {
      if (vIdx > 0) {
        const prevTiming = verseTimings[vIdx - 1];
        const lastSeg = prevTiming.segments[prevTiming.segments.length - 1];
        return {
          action: "seek",
          targetVerseKey: prevTiming.verseKey,
          wordIndex: lastSeg ? lastSeg[0] : 1,
          timestampMs: lastSeg ? lastSeg[1] : prevTiming.timestampFrom,
        };
      }
      if (currentChapterId > 1) {
        return { action: "load-chapter", chapterId: currentChapterId - 1, target: "last-word" };
      }
      return { action: "none" };
    }

    const segIdx = currentTiming.segments.findIndex(
      ([, s, e]) => currentTimeMs >= s && currentTimeMs < e,
    );

    if (segIdx > 0) {
      const prevSeg = currentTiming.segments[segIdx - 1];
      return {
        action: "seek",
        targetVerseKey: currentTiming.verseKey,
        wordIndex: prevSeg[0],
        timestampMs: prevSeg[1],
      };
    }

    if (segIdx === 0) {
      if (currentTiming.verseKey === "1:1") return { action: "none" };
      if (vIdx > 0) {
        const prevTiming = verseTimings[vIdx - 1];
        const lastSeg = prevTiming.segments[prevTiming.segments.length - 1];
        return {
          action: "seek",
          targetVerseKey: prevTiming.verseKey,
          wordIndex: lastSeg ? lastSeg[0] : 1,
          timestampMs: lastSeg ? lastSeg[1] : prevTiming.timestampFrom,
        };
      }
      if (currentChapterId > 1) {
        return { action: "load-chapter", chapterId: currentChapterId - 1, target: "last-word" };
      }
      return { action: "none" };
    }

    // Gap handling
    if (currentTimeMs < currentTiming.segments[0][1]) {
      if (currentTiming.verseKey === "1:1") return { action: "none" };
      if (vIdx > 0) {
        const prevTiming = verseTimings[vIdx - 1];
        const lastSeg = prevTiming.segments[prevTiming.segments.length - 1];
        return {
          action: "seek",
          targetVerseKey: prevTiming.verseKey,
          wordIndex: lastSeg ? lastSeg[0] : 1,
          timestampMs: lastSeg ? lastSeg[1] : prevTiming.timestampFrom,
        };
      }
      if (currentChapterId > 1) {
        return { action: "load-chapter", chapterId: currentChapterId - 1, target: "last-word" };
      }
      return { action: "none" };
    }

    if (currentTimeMs >= currentTiming.segments[currentTiming.segments.length - 1][2]) {
      const lastSeg = currentTiming.segments[currentTiming.segments.length - 1];
      return {
        action: "seek",
        targetVerseKey: currentTiming.verseKey,
        wordIndex: lastSeg[0],
        timestampMs: lastSeg[1],
      };
    }

    const prevSeg = [...currentTiming.segments].reverse().find(([, , e]) => e <= currentTimeMs);
    if (prevSeg) {
      return {
        action: "seek",
        targetVerseKey: currentTiming.verseKey,
        wordIndex: prevSeg[0],
        timestampMs: prevSeg[1],
      };
    }
    return { action: "none" };
  }
};

// ── Playback speed cycling (#387) ──────────────────────────────────────────
export const getNextPlaybackSpeed = (currentSpeed: number): number => {
  const idx = PLAYBACK_SPEED_PRESETS.indexOf(
    currentSpeed as (typeof PLAYBACK_SPEED_PRESETS)[number],
  );
  return idx === -1
    ? 1
    : PLAYBACK_SPEED_PRESETS[(idx + 1) % PLAYBACK_SPEED_PRESETS.length];
};

// ── Persisted reciter ID migration & fallback (ADR 0082) ───────────────────
const LEGACY_RECITER_MIGRATIONS: Record<number, number> = {
  173: 7, // Duplicate Mishari Rashid al-`Afasy Streaming → canonical Murattal 7
};

export const resolvePersistedReciterId = (
  storedId: number | null,
  reciters: readonly { id: number }[],
): number | null => {
  if (reciters.length === 0) return storedId;
  if (storedId != null) {
    const migrated = LEGACY_RECITER_MIGRATIONS[storedId];
    if (migrated != null && reciters.some((r) => r.id === migrated)) {
      return migrated;
    }
    if (reciters.some((r) => r.id === storedId)) {
      return storedId;
    }
  }
  return reciters[0].id;
};

