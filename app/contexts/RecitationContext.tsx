"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useLocale } from "next-intl";
import { storage } from "@/app/utils/storage";
import { useOnlineStatus } from "@hooks/use-online-status";
import {
  fetchChapterAudio,
  fetchChapters,
  fetchPageBounds,
  fetchReciters,
  fetchRubFirstVerse,
  fetchStopPoint,
} from "@/app/utils/recitation-api";
import { fetchVersePages } from "@/app/hooks/use-verse-pages";
import { useQuranMushaf } from "@/app/contexts/QuranMushafContext";
import { SurahResult } from "@/app/types";
import {
  calculateBoundaryFadeVolume,
  calculateVerseCutoffMs,
  calculateVerseStartMs,
  canSkipToNext,
  canSkipToNextWord,
  canSkipToPrevious,
  canSkipToPreviousWord,
  decideChapterEnd,
  decideSkipVerse,
  decideSkipWord,
  findActiveVerseTiming,
  findActiveWordLocation,
  parseChapterIdFromVerseKey,
  resolvePersistedReciterId,
  resolveRepeatTarget,
} from "@/app/utils/recitation";
import {
  DEFAULT_RECITATION_SETTINGS,
  QURAN_LAST_CHAPTER_ID,
  QURAN_LAST_VERSE_KEY,
  RECITATION_HIGHLIGHT_CLASS,
} from "@/app/constants/recitation";
import {
  ActiveOverride,
  PlaybackOverride,
  RangePoint,
  RecitationSettings,
  RecitationStatus,
  Reciter,
  StopPoint,
  VerseTiming,
} from "@/app/types/recitation";

// Resolves where stopPoint should end playback, as a { verseKey, chapterId }
// target — the chapter may be later than the currently loaded one (e.g. a
// juz/hizb/rub/page can span a surah boundary). "none" is a hardcoded
// constant (no fetch). "surah" needs the chapter's own verseTimings, so it
// awaits chapterAudioPromise — but page/rub/hizb/juz only need verseKey, so
// their fetchStopPoint call can run concurrently with the chapter-audio
// fetch instead of waiting on it; callers should Promise.all this alongside
// chapterAudioPromise, not await chapterAudioPromise first. See
// docs/plans/recitation-playback.md Addendum 5.
//
// "custom" resolves rangeTo instead of a scope containing verseKey — it's an
// independently-chosen absolute end point, not derived from the start verse
// at all. See Addendum 9. rangeTo is only read for "custom"; unused
// otherwise, so callers may pass the current settings.rangeTo unconditionally.
async function resolveStopTarget(
  verseKey: string,
  stopPoint: StopPoint,
  chapterAudioPromise: Promise<{ verseTimings: VerseTiming[] }>,
  chapterId: number,
  mushafId: number,
  rangeTo: RangePoint | null,
): Promise<{ verseKey: string; chapterId: number }> {
  if (stopPoint === "none") {
    return { verseKey: QURAN_LAST_VERSE_KEY, chapterId: QURAN_LAST_CHAPTER_ID };
  }
  const resolveSurahFallback = async () => {
    const { verseTimings } = await chapterAudioPromise;
    const lastVerseKey = verseTimings[verseTimings.length - 1]?.verseKey ?? verseKey;
    return { verseKey: lastVerseKey, chapterId };
  };
  if (stopPoint === "surah") {
    return resolveSurahFallback();
  }
  if (stopPoint === "custom") {
    // No range configured yet — fall back to "surah" behavior rather than
    // resolving to nothing.
    if (!rangeTo) return resolveSurahFallback();

    const target =
      rangeTo.type === "verse"
        ? { verseKey: `${rangeTo.surah}:${rangeTo.ayah}`, chapterId: rangeTo.surah }
        : await fetchPageBounds(rangeTo.page, mushafId).then((bounds) => ({
            verseKey: bounds.lastVerseKey,
            chapterId: bounds.lastChapterId,
          }));

    // Guard against a stale/misconfigured rangeTo whose chapter is BEHIND
    // where this session actually starts (e.g. persisted from a previous
    // page/verse different from the one that launched this session — see
    // the picker's UI-level floor, which only prevents this at config time,
    // not at play time). Without this, decideChapterEnd's "current chapter
    // is before the stop verse's chapter" branch never finds a match and
    // chains all the way to 114:6 instead of ever stopping. Falls back to
    // "surah" behavior, same as the unconfigured case above.
    if (target.chapterId < chapterId) return resolveSurahFallback();

    return target;
  }
  return fetchStopPoint(verseKey, stopPoint, mushafId);
}

// Toggles the recitation highlight class on EVERY element carrying `location`.
// Targets are resolved from the DOM here, at apply time, rather than from a
// registry keyed by location — a `location` identifies content, not a unique
// node. `getPagePair` makes pair(N) and pair(N±1) overlap, so the pager's
// three-panel window (ADR 0028) mounts the same page in two panels at once, and
// QuranSpread mounts both members of every pair with the non-current one hidden
// by CSS (ADR 0013 Addendum 4). One location therefore has several live
// elements; a one-element map picks its winner from mount/commit order rather
// than visibility, which is how the highlight ended up advancing on a
// display:none copy while a stale one sat frozen on the visible page (Trello
// #182). Toggling every match needs no winner at all. See ADR 0021's 2026-08-03
// addendum. Called only when the active word changes (~2-4x/second), never per
// timeupdate tick.
function setWordHighlightClass(location: string, on: boolean) {
  document
    .querySelectorAll(`[data-fq-word="${location}"]`)
    .forEach((el) => el.classList.toggle(RECITATION_HIGHLIGHT_CLASS, on));
}

type RecitationContextType = {
  settings: RecitationSettings;
  updateSettings: (patch: Partial<RecitationSettings>) => void;
  reciters: Reciter[];
  // Full 114-surah static list (public/quran/chapters.json) — names +
  // verses_count, for the "custom" stopPoint's verse-type "to" picker.
  chapters: SurahResult[];
  status: RecitationStatus;
  currentVerseKey: string | null;
  // Launch verse of the current session (the verseKey play() was called
  // with), or null when idle. Lets consumers (e.g. RecitationSettingsSheet)
  // pin the session's start point instead of tracking the drifting current
  // verse. Mirrors startVerseKeyRef as state. See
  // docs/plans/fix-recitation-custom-stop-start-point.md.
  startVerseKey: string | null;
  // Mushaf page of the currently recited verse, or null when not playing. The
  // persistent pager (ADR 0028) watches this to keep the recited page on screen —
  // navigation lives in the pager, not here.
  recitedPage: number | null;
  // Attach/detach follow state (ADR 0050). true = the reader is showing the
  // recited page and tracks it (auto-advance pulls the visible window forward);
  // false = the user has navigated away on purpose (or left the reader route)
  // and RecitationReturnPanel offers a way back. Owned here, decided entirely by
  // the RecitationFollow leaf — ReaderPager never subscribes. Session state,
  // never persisted. Reset to false by stop(); set true by play().
  isFollowing: boolean;
  setIsFollowing: (value: boolean) => void;
  // First verse_key of the currently displayed page, kept current by
  // RecitationPageSync — the voice panel's play button reads it as its
  // "play current Safha" start point (it cannot receive props from the pager).
  pageFirstVerseKey: string | null;
  setPageFirstVerseKey: (key: string | null) => void;
  // Plain page number of the currently displayed page, kept current by
  // RecitationPageSync alongside pageFirstVerseKey — used (together with
  // recitedPage while playing) as the "custom" stopPoint's "to" picker's
  // floor for its page-type input, with no DB lookup needed.
  currentPageNumber: number | null;
  setCurrentPageNumber: (page: number | null) => void;
  // Resolves a drafted Start From point (#393) to a concrete verse key.
  // Page-type points need one edition-aware bounds fetch; the rest resolve
  // synchronously from what's already in context.
  resolveStartPoint: (
    start: StartPoint,
  ) => Promise<string>;
  // Apply Changes with a moved start (#392 D3): seeks to `verseKey` and
  // restarts the range from there — both repeat counters reset, stop target
  // unchanged. No-op when idle (idle starts go through play()).
  applyStartSeek: (verseKey: string, effectiveSettings?: RecitationSettings) => void;
  play: (startVerseKey: string, overrides?: PlaybackOverride, effectiveSettings?: RecitationSettings) => Promise<boolean>;
  togglePlayPause: () => void;
  stop: () => void;
  skipToNextVerse: () => Promise<void>;
  skipToPreviousVerse: () => Promise<void>;
  canSkipNext: boolean;
  canSkipPrevious: boolean;
  skipToNextWord: () => Promise<void>;
  skipToPreviousWord: () => Promise<void>;
  canSkipNextWord: boolean;
  canSkipPreviousWord: boolean;
  // Repeat-cycle button (#391): zeroes the per-ayah repeat counter so the
  // in-flight pass counts as repetition 1 of a fresh cycle. No seek — the
  // audio keeps playing where it is. No-op when idle.
  resetPerAyahRepeat: () => void;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  // Identity + human-readable label for an active play() override (e.g. a
  // wird's "Listening · Page 1–5"), or null when playback is following the
  // user's own settings. `id` lets a UI surface (PlanAssignmentRow) tell its
  // own session apart from an unrelated session merely reciting inside the
  // same pages — a page-range overlap is not identity. `label` is surfaced
  // by RecitationSettingsSheet as a read-only banner — see
  // docs/plans/listening-wird-inline-playback.md.
  activeOverride: ActiveOverride | null;
  // Set when a play() attempt fails while offline (no cached audio for that
  // reciter+chapter) or playback rejects — RecitationPlayerBar shows a brief inline notice.
  // Cleared at the start of every play() call. See ADR 0046.
  playbackError: "offline-unavailable" | "playback-failed" | null;
  // Read-only ref to the shared <audio> element for desktop RailAudioWave
  // visualization. Consumers must never mutate playback state via this ref.
  audioElementRef?: React.RefObject<HTMLAudioElement | null>;
};

// A drafted Start From point (#393, refined #788). Per-session, never persisted —
// seeded to the concrete launch verse upon session start, or Current Page while idle.
// Unlike RangePoint (the persisted "custom" stop target) there is no localStorage footprint.
export type StartPoint =
  | { type: "current-page" }
  | { type: "surah-start" }
  | { type: "rub-start" }
  | { type: "verse"; surah: number; ayah: number }
  | { type: "page"; page: number }
  // Legacy variant kept for resolveStartPoint exhaustiveness; UI uses current-page or verse.
  | { type: "current-verse" };

const RecitationContext = createContext<RecitationContextType | undefined>(undefined);

function getInitialSettings(): RecitationSettings {
  // Only identity/preference fields survive a reload (#390 follow-up,
  // confirmed with user): reciter and speed. Practice configuration
  // (stopPoint/rangeTo/repeats/pause) deliberately resets to defaults — a
  // month-old "custom 2:1→2:3 ×4" hijacking quick-play was judged a flow no
  // user would consider normal.
  if (typeof window !== "undefined") {
    const stored = storage.get("recitationSettings");
    if (stored) {
      return {
        ...DEFAULT_RECITATION_SETTINGS,
        reciterId: stored.reciterId ?? null,
        playbackSpeed: stored.playbackSpeed ?? DEFAULT_RECITATION_SETTINGS.playbackSpeed,
      };
    }
  }
  return DEFAULT_RECITATION_SETTINGS;
}

export function RecitationProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();

  const { mushafId } = useQuranMushaf();

  const [settings, setSettings] = useState<RecitationSettings>(DEFAULT_RECITATION_SETTINGS);
  const [reciters, setReciters] = useState<Reciter[]>([]);
  const [chapters, setChapters] = useState<SurahResult[]>([]);
  const [status, setStatus] = useState<RecitationStatus>("idle");
  const [currentVerseKey, setCurrentVerseKey] = useState<string | null>(null);
  const [startVerseKey, setStartVerseKey] = useState<string | null>(null);
  const [recitedPage, setRecitedPage] = useState<number | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [pageFirstVerseKey, setPageFirstVerseKey] = useState<string | null>(null);
  const [currentPageNumber, setCurrentPageNumber] = useState<number | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeOverride, setActiveOverride] = useState<ActiveOverride | null>(null);
  const [playbackError, setPlaybackError] = useState<"offline-unavailable" | "playback-failed" | null>(null);
  const isOnline = useOnlineStatus();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const verseTimingsRef = useRef<VerseTiming[]>([]);
  const versePagesRef = useRef<Record<string, number>>({});
  // Keyed by mushaf edition, not chapter: the map is whole-mushaf and a page
  // number only means something relative to an edition (ADR 0033).
  const versePagesCacheRef = useRef<Map<number, Record<string, number>>>(new Map());
  const startVerseKeyRef = useRef<string | null>(null);
  const stopVerseKeyRef = useRef<string | null>(null);
  const stopChapterIdRef = useRef<number | null>(null);
  const perAyahRepeatsDoneRef = useRef(0);
  const rangeRepeatsDoneRef = useRef(0);
  // Non-null while an explicit play() override (e.g. a wird's page range) is
  // active — consulted instead of settings.rangeRepeatCount. Reset to null on
  // every plain (non-override) play() and whenever the stop-point-changed
  // effect recomputes the stop target, per docs/plans/listening-wird-inline-playback.md.
  const rangeRepeatOverrideRef = useRef<number | null>(null);
  const currentVerseKeyRef = useRef<string | null>(null);
  const currentChapterIdRef = useRef<number | null>(null);
  const loadedReciterIdRef = useRef<number | null>(null);
  const activeWordLocationRef = useRef<string | null>(null);
  const pendingSeekTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cutoffTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boundaryFadeRafRef = useRef<number | null>(null);
  const boundaryFadeCutoffRef = useRef<number | null>(null);

  // Cancels every verse-boundary governor: the execute timer, the volume-fade
  // rAF loop, and the audio element's playback volume. The volume reset to 1
  // is load-bearing: any code path abandoning a mid-ramp fade (stop/pause/
  // skip/seek/reciter change) must never leave the element quiet for whatever
  // plays next. Every such path routes through here.
  const clearCutoffState = useCallback(() => {
    if (cutoffTimeoutRef.current) {
      clearTimeout(cutoffTimeoutRef.current);
      cutoffTimeoutRef.current = null;
    }
    if (boundaryFadeRafRef.current != null) {
      cancelAnimationFrame(boundaryFadeRafRef.current);
      boundaryFadeRafRef.current = null;
    }
    boundaryFadeCutoffRef.current = null;
    if (audioRef.current) {
      audioRef.current.volume = 1;
      audioRef.current.muted = false;
    }
  }, []);

  // Drives the linear volume micro-fade across the final ~25ms before an armed
  // repeat/stop cutoff (#791). Ramping smoothly to silence across this tight window
  // prevents hardware speaker pop/click and eliminates latency leaks without muffling
  // or attenuating the reciter's actual spoken words. Volume is sampled from
  // audio.currentTime (the audio clock — immune to wall-clock drift) each
  // animation frame. Idempotent per cutoff: re-arming ticks for the same
  // boundary do not restart the loop. A paused element exits the loop; the
  // next play() re-arms via handleTimeUpdate and clearCutoffState restores
  // the volume.
  const startBoundaryFade = useCallback((cutoffMs: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (boundaryFadeCutoffRef.current === cutoffMs && boundaryFadeRafRef.current != null) return;
    if (boundaryFadeRafRef.current != null) {
      cancelAnimationFrame(boundaryFadeRafRef.current);
      boundaryFadeRafRef.current = null;
    }
    boundaryFadeCutoffRef.current = cutoffMs;
    const step = () => {
      boundaryFadeRafRef.current = null;
      const element = audioRef.current;
      if (!element || element.paused) return;
      const currentTimeMs = element.currentTime * 1000;
      element.volume = calculateBoundaryFadeVolume(currentTimeMs, cutoffMs);
      if (currentTimeMs < cutoffMs) {
        boundaryFadeRafRef.current = requestAnimationFrame(step);
      }
    };
    boundaryFadeRafRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    setSettings(getInitialSettings());
  }, []);

  useEffect(() => {
    fetchReciters(locale)
      .then(setReciters)
      .catch(() => setReciters([]));
  }, [locale]);

  useEffect(() => {
    fetchChapters()
      .then(setChapters)
      .catch(() => setChapters([]));
  }, []);

  // Default to the first reciter once the list loads, if the user has
  // never explicitly chosen one — and migrate legacy removed IDs (e.g.
  // duplicate QDC ID 173 → 7, ADR 0082) so stored preferences never break.
  useEffect(() => {
    const resolved = resolvePersistedReciterId(settings.reciterId, reciters);
    if (resolved != null && resolved !== settings.reciterId) {
      updateSettings({ reciterId: resolved });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reciters]);

  const updateSettings = useCallback((patch: Partial<RecitationSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      // Only preference fields persist to localStorage; practice
      // configuration (stopPoint/rangeTo/repeats/pause) is session-scoped —
      // stop() resets it to defaults, so a stale range must never survive
      // into a future session's quick-play.
      storage.set("recitationSettings", {
        reciterId: next.reciterId,
        playbackSpeed: next.playbackSpeed,
        stopPoint: next.stopPoint,
        rangeTo: next.rangeTo,
        perAyahRepeatCount: next.perAyahRepeatCount,
        rangeRepeatCount: next.rangeRepeatCount,
        pauseBetweenRepeatsMs: next.pauseBetweenRepeatsMs,
      });
      return next;
    });
  }, []);

  const clearHighlight = useCallback(() => {
    if (activeWordLocationRef.current) setWordHighlightClass(activeWordLocationRef.current, false);
    activeWordLocationRef.current = null;
  }, []);

  const applyWordHighlight = useCallback((newLocation: string) => {
    if (newLocation === activeWordLocationRef.current) return;
    if (activeWordLocationRef.current) setWordHighlightClass(activeWordLocationRef.current, false);
    setWordHighlightClass(newLocation, true);
    activeWordLocationRef.current = newLocation;
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.muted = false;
    }
    if (pendingSeekTimeoutRef.current) {
      clearTimeout(pendingSeekTimeoutRef.current);
      pendingSeekTimeoutRef.current = null;
    }
    clearCutoffState();
    setStatus("idle");
    currentChapterIdRef.current = null;
    currentVerseKeyRef.current = null;
    setCurrentVerseKey(null);
    setStartVerseKey(null);
    setRecitedPage(null);
    setIsFollowing(false);
    rangeRepeatOverrideRef.current = null;
    setActiveOverride(null);
    // Practice configuration is session-scoped: ending a session resets it
    // so quick-play tomorrow never replays an old exercise. Reciter/speed
    // are preferences and survive.
    setSettings((prev) => ({
      ...prev,
      ...DEFAULT_RECITATION_SETTINGS,
      reciterId: prev.reciterId,
      playbackSpeed: prev.playbackSpeed,
    }));
    clearHighlight();
  }, [clearCutoffState, clearHighlight]);

  // verse_key → page for the ACTIVE edition. Recitation follow navigates to the
  // page it reports, so resolving against the default edition sent the reader to
  // another edition's page mid-playback — e.g. reciting tajweed page 586 and
  // reaching Abasa's last verses jumped back to 585, where the default edition
  // puts them. 56 verses differ between the shipped editions (ADR 0033).
  const getVersePages = useCallback(async () => {
    const cached = versePagesCacheRef.current.get(mushafId);
    if (cached) return cached;
    const versePages = await fetchVersePages(mushafId);
    versePagesCacheRef.current.set(mushafId, versePages);
    return versePages;
  }, [mushafId]);

  const play = useCallback(
    async (
      verseKey: string,
      overrides?: PlaybackOverride,
      // Explicit effective settings for callers that commit a draft and
      // start in the same tick (#392): the closure `settings` still holds
      // the pre-draft values until React re-renders, so resolveStopTarget /
      // playbackRate / repeat targets would silently run against stale
      // configuration. The sheet passes {...settings, ...draft}.
      effectiveSettings?: RecitationSettings,
    ) => {
      const s = effectiveSettings ?? settings;
      const reciterId = s.reciterId ?? reciters[0]?.id;
      if (!reciterId) return false;

      const chapterId = parseChapterIdFromVerseKey(verseKey);
      setStatus("loading");
      // Publish the launch verse synchronously with the status transition so
      // effects keyed on status (e.g. the settings sheet's start-point seed)
      // observe both in the same render. See
      // docs/plans/fix-recitation-custom-stop-start-point.md.
      setStartVerseKey(verseKey);
      setPlaybackError(null);
      // Published before the awaits below so a UI row can recognise "this
      // session is mine" while it's still loading (re-entry guard) — cleared
      // again on every failure path below.
      setActiveOverride(overrides ? { id: overrides.id, label: overrides.label } : null);

      try {
        // resolveStopTarget's DB-backed scopes (page/rub/hizb/juz) only need
        // verseKey, not chapterAudio — so it's kicked off alongside the
        // chapter-audio fetch instead of after it. "surah" internally awaits
        // the same chapterAudioPromise, so this never double-fetches. When an
        // override is given, skip resolveStopTarget entirely — the caller
        // already knows the exact stop target (e.g. a wird's page range).
        const chapterAudioPromise = fetchChapterAudio(reciterId, chapterId);
        const [chapterAudio, versePages, stopTarget] = await Promise.all([
          chapterAudioPromise,
          getVersePages(),
          overrides
            ? Promise.resolve({ verseKey: overrides.stopVerseKey, chapterId: overrides.stopChapterId })
            : resolveStopTarget(
                verseKey,
                s.stopPoint,
                chapterAudioPromise,
                chapterId,
                mushafId,
                s.rangeTo,
              ),
        ]);

        const startTiming = chapterAudio.verseTimings.find((vt) => vt.verseKey === verseKey);
        const audio = audioRef.current;
        if (!startTiming || !audio) {
          console.error("[RecitationContext] Cannot play - missing timing or audio element", {
            hasTiming: Boolean(startTiming),
            hasAudio: Boolean(audio),
          });
          setStatus("idle");
          rangeRepeatOverrideRef.current = null;
          setActiveOverride(null);
          setStartVerseKey(null);
          setPlaybackError("playback-failed");
          return false;
        }

        verseTimingsRef.current = chapterAudio.verseTimings;
        versePagesRef.current = versePages;
        // Publish the recited page synchronously at session start. The mount-time
        // [mushafId, getVersePages] effect below does not re-run on play(), and the
        // first timeupdate tick is still the start verse so it skips
        // updateRecitedPage — without this, recitedPage stays null until the first
        // verse boundary, and RecitationFollow / RecitationReturnPanel need it from
        // the first frame (ADR 0050).
        {
          const startPage = versePages[verseKey];
          if (startPage != null) setRecitedPage(startPage);
        }
        // Note: isFollowing is NOT force-set here. Only RecitationFollow (mounted
        // in the reader) can attach — a session started off-reader (a listening
        // wird from /plans, an offline download from Settings) must stay
        // "detached" so RecitationReturnPanel is the surface that can stop it or
        // jump into the reader. On-reader, the leaf attaches within a tick (or
        // pulls the reader to a far start verse — its prevRecitedPage == null
        // branch). See ADR 0050.
        startVerseKeyRef.current = verseKey;
        stopVerseKeyRef.current = stopTarget.verseKey;
        stopChapterIdRef.current = stopTarget.chapterId;
        rangeRepeatOverrideRef.current = overrides ? overrides.rangeRepeatCount : null;
        perAyahRepeatsDoneRef.current = 0;
        rangeRepeatsDoneRef.current = 0;
        currentVerseKeyRef.current = verseKey;
        currentChapterIdRef.current = chapterId;
        loadedReciterIdRef.current = reciterId;
        setCurrentVerseKey(verseKey);
        clearHighlight();
        clearCutoffState();

        audio.src = chapterAudio.audioUrl;
        audio.playbackRate = s.playbackSpeed;
        audio.currentTime = startTiming.timestampFrom / 1000;
        await audio.play();
        setStatus("playing");
        return true;
      } catch (err) {
        console.error("[RecitationContext] Playback failed:", err);
        // play() can reject (autoplay policy, network) — the optimistic
        // override set above must not survive it, or the settings sheet
        // keeps showing "Playing: …" with nothing actually playing.
        setStatus("idle");
        rangeRepeatOverrideRef.current = null;
        setActiveOverride(null);
        setStartVerseKey(null);
        setIsFollowing(false);
        if (!isOnline) {
          setPlaybackError("offline-unavailable");
        } else {
          setPlaybackError("playback-failed");
        }
        return false;
      }
    },
    [settings, reciters, getVersePages, clearHighlight, clearCutoffState, mushafId, isOnline],
  );
  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (status === "playing") {
      audio.pause();
      clearCutoffState();
      setStatus("paused");
    } else if (status === "paused") {
      audio.play();
      setStatus("playing");
    }
  }, [status, clearCutoffState]);

  const scheduleSeek = useCallback((timestampFromMs: number, pauseMs: number) => {
    clearCutoffState();
    const audio = audioRef.current;
    if (!audio) return;

    if (pendingSeekTimeoutRef.current) {
      clearTimeout(pendingSeekTimeoutRef.current);
      pendingSeekTimeoutRef.current = null;
    }

    audio.pause();
    audio.muted = true;

    const performSeek = () => {
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        audio.removeEventListener("seeked", done);
        audio.muted = false;
        audio.volume = 1;
        if (currentVerseKeyRef.current) {
          audio.play().catch(() => {});
        }
      };
      audio.addEventListener("seeked", done, { once: true });
      audio.currentTime = timestampFromMs / 1000;
      setTimeout(done, 150);
    };

    if (pauseMs > 0) {
      pendingSeekTimeoutRef.current = setTimeout(() => {
        pendingSeekTimeoutRef.current = null;
        performSeek();
      }, pauseMs);
    } else {
      performSeek();
    }
  }, [clearCutoffState]);

  // Publish the Mushaf page of the recited verse. The persistent pager (ADR 0028)
  // owns navigation, so it — not this context — keeps that page on screen; here we
  // only report the page. versePagesRef is populated for the loaded chapter by
  // loadChapter, so the lookup resolves for every verse of the playing chapter.
  // Re-resolve the recited page when the edition changes mid-playback: the map
  // loaded at chapter start belongs to the previous edition, and the follow
  // behaviour would otherwise keep steering to that edition's pages.
  useEffect(() => {
    const verseKey = currentVerseKeyRef.current;
    if (!verseKey) return;
    let cancelled = false;
    getVersePages()
      .then((versePages) => {
        if (cancelled) return;
        versePagesRef.current = versePages;
        const page = versePages[verseKey];
        if (page != null) setRecitedPage(page);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mushafId, getVersePages]);

  const updateRecitedPage = useCallback((verseKey: string) => {
    const pageNumber = versePagesRef.current[verseKey];
    if (pageNumber != null) setRecitedPage(pageNumber);
  }, []);

  // Fetches chapterId's audio + verse-pages, loads it into the shared refs
  // and the <audio> element, seeks to seekVerseKey's timestampFrom (or the
  // chapter's first verse if omitted), and plays. Shared by chainToNextChapter
  // and seekToRangeStart's cross-chapter reload — both need the identical
  // "swap the loaded chapter" sequence; keeping one copy avoids the two
  // silently drifting apart. Returns false (caller should stop()) if the
  // audio element is gone or seekVerseKey isn't actually in the fetched
  // chapter (a stale/incorrect stop target).
  const loadChapter = useCallback(
    async (
      reciterId: number,
      chapterId: number,
      seekVerseKey?: string | "last" | "first-word" | "last-word",
      autoPlay: boolean = true,
    ): Promise<boolean> => {
      clearCutoffState();
      const audio = audioRef.current;
      if (!audio) return false;

      const [chapterAudio, versePages] = await Promise.all([
        fetchChapterAudio(reciterId, chapterId),
        getVersePages(),
      ]);

      let targetVerseKey: string | null = null;
      let targetTimestampMs = 0;
      let targetWordLocation: string | null = null;

      if (seekVerseKey === "last" || seekVerseKey === "last-word") {
        const lastTiming =
          chapterAudio.verseTimings[chapterAudio.verseTimings.length - 1];
        targetVerseKey = lastTiming?.verseKey ?? null;
        if (seekVerseKey === "last-word" && lastTiming && lastTiming.segments.length > 0) {
          const lastSeg = lastTiming.segments[lastTiming.segments.length - 1];
          targetTimestampMs = lastSeg[1];
          targetWordLocation = `${lastTiming.verseKey}:${lastSeg[0]}`;
        } else {
          targetTimestampMs = lastTiming?.timestampFrom ?? 0;
          if (lastTiming && lastTiming.segments.length > 0) {
            targetWordLocation = `${lastTiming.verseKey}:${lastTiming.segments[0][0]}`;
          }
        }
      } else if (seekVerseKey === "first-word") {
        const firstTiming = chapterAudio.verseTimings[0];
        targetVerseKey = firstTiming?.verseKey ?? null;
        if (firstTiming && firstTiming.segments.length > 0) {
          const firstSeg = firstTiming.segments[0];
          targetTimestampMs = firstSeg[1];
          targetWordLocation = `${firstTiming.verseKey}:${firstSeg[0]}`;
        } else {
          targetTimestampMs = firstTiming?.timestampFrom ?? 0;
        }
      } else {
        targetVerseKey = seekVerseKey ?? chapterAudio.verseTimings[0]?.verseKey ?? null;
        const targetTiming = targetVerseKey
          ? chapterAudio.verseTimings.find((vt) => vt.verseKey === targetVerseKey)
          : undefined;
        targetTimestampMs = targetTiming ? calculateVerseStartMs(targetTiming) : 0;
        if (targetTiming && targetTiming.segments.length > 0) {
          targetWordLocation = `${targetTiming.verseKey}:${targetTiming.segments[0][0]}`;
        }
      }

      if (seekVerseKey && !targetVerseKey) return false;

      verseTimingsRef.current = chapterAudio.verseTimings;
      versePagesRef.current = versePages;
      currentChapterIdRef.current = chapterId;
      perAyahRepeatsDoneRef.current = 0;
      currentVerseKeyRef.current = targetVerseKey;
      setCurrentVerseKey(targetVerseKey);
      if (targetVerseKey) updateRecitedPage(targetVerseKey);

      audio.src = chapterAudio.audioUrl;
      audio.playbackRate = settings.playbackSpeed;
      audio.currentTime = targetTimestampMs / 1000;
      if (targetWordLocation) {
        applyWordHighlight(targetWordLocation);
      }
      if (autoPlay) {
        await audio.play();
        setStatus("playing");
      }
      return true;
    },
    [settings.playbackSpeed, getVersePages, updateRecitedPage, applyWordHighlight, clearCutoffState],
  );

  // Loads chapterId + 1's audio and keeps playing from its start — the
  // currently-loaded chapter's audio has ended but the resolved stop verse
  // is in a later chapter (juz/hizb/rub/page spanning a surah boundary, or
  // stopPoint "none"). See docs/plans/recitation-playback.md Addendum 5 —
  // supersedes ADR 0021's original "no cross-chapter auto-continue".
  const chainToNextChapter = useCallback(
    async (nextChapterId: number) => {
      const reciterId = settings.reciterId ?? reciters[0]?.id;
      if (!reciterId) {
        stop();
        return;
      }
      try {
        const ok = await loadChapter(reciterId, nextChapterId);
        if (!ok) stop();
      } catch {
        stop();
      }
    },
    [settings.reciterId, reciters, loadChapter, stop],
  );

  // Seeks playback back to startVerseKey for a whole-range repeat. If
  // startVerseKey's chapter is still the one currently loaded, this is a
  // plain in-place seek (unchanged behavior). If we've since chained forward
  // into a later chapter, reload startVerseKey's chapter's audio via
  // loadChapter first.
  const seekToRangeStart = useCallback(
    (pauseMs: number) => {
      clearCutoffState();
      const startVerseKey = startVerseKeyRef.current;
      const audio = audioRef.current;
      if (!startVerseKey || !audio) return;

      const startChapterId = parseChapterIdFromVerseKey(startVerseKey);
      if (startChapterId === currentChapterIdRef.current) {
        const startTiming = verseTimingsRef.current.find((vt) => vt.verseKey === startVerseKey);
        if (startTiming) {
          // Must update currentVerseKeyRef (and mirror it into state/page-follow)
          // here, not just seek the audio — handleTimeUpdate reads this ref as
          // previousVerseKey on the next tick. Left stale at the stop verse,
          // isStopVerse would evaluate true again immediately, re-triggering
          // range-repeat/stop instead of resuming forward playback. Mirrors
          // loadChapter's cross-chapter reload path (which sets this correctly
          // already). See docs/plans/recitation-playback.md Addendum 7.
          currentVerseKeyRef.current = startVerseKey;
          setCurrentVerseKey(startVerseKey);
          updateRecitedPage(startVerseKey);
          scheduleSeek(calculateVerseStartMs(startTiming), pauseMs);
        }
        return;
      }

      const reciterId = settings.reciterId ?? reciters[0]?.id;
      if (!reciterId) return;

      const reload = async () => {
        const ok = await loadChapter(reciterId, startChapterId, startVerseKey);
        if (!ok) stop();
      };

      if (pauseMs > 0) {
        audio.pause();
        pendingSeekTimeoutRef.current = setTimeout(() => {
          reload();
          pendingSeekTimeoutRef.current = null;
        }, pauseMs);
      } else {
        reload();
      }
    },
    [clearCutoffState, settings.reciterId, reciters, loadChapter, scheduleSeek, stop, updateRecitedPage],
  );

  // Executes the repeat or stop action when playback reaches a verse boundary
  // (cutoff point) without leaking into the next verse (#791).
  const executeVerseBoundaryAction = useCallback(
    (currentTiming: VerseTiming) => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      clearCutoffState();
      const perAyahTarget = resolveRepeatTarget(settings.perAyahRepeatCount);

      if (perAyahRepeatsDoneRef.current + 1 < perAyahTarget) {
        perAyahRepeatsDoneRef.current += 1;
        scheduleSeek(calculateVerseStartMs(currentTiming), settings.pauseBetweenRepeatsMs);
        return;
      }

      const isStopVerse = currentTiming.verseKey === stopVerseKeyRef.current;
      if (isStopVerse) {
        const rangeTarget = resolveRepeatTarget(
          rangeRepeatOverrideRef.current ?? settings.rangeRepeatCount,
        );
        if (rangeRepeatsDoneRef.current + 1 < rangeTarget) {
          rangeRepeatsDoneRef.current += 1;
          perAyahRepeatsDoneRef.current = 0;
          seekToRangeStart(settings.pauseBetweenRepeatsMs);
          return;
        }
        stop();
      }
    },
    [
      clearCutoffState,
      settings.perAyahRepeatCount,
      settings.pauseBetweenRepeatsMs,
      settings.rangeRepeatCount,
      scheduleSeek,
      seekToRangeStart,
      stop,
    ],
  );

  // Resolves a drafted Start From point to a verse key. Presets resolve
  // against the live reference context; page-type points need one bounds
  // fetch. Throws on resolution failure — callers fall back to
  // pageFirstVerseKey / currentVerseKey per the plan's idle-start rule.
  const resolveStartPoint = useCallback(
    async (start: StartPoint): Promise<string> => {
      const referenceVerseKey = currentVerseKeyRef.current ?? startVerseKeyRef.current ?? pageFirstVerseKey;
      switch (start.type) {
        case "current-verse":
          if (!referenceVerseKey) throw new Error("No reference verse");
          return referenceVerseKey;
        case "surah-start": {
          if (!referenceVerseKey) throw new Error("No reference verse");
          return `${parseChapterIdFromVerseKey(referenceVerseKey)}:1`;
        }
        case "rub-start":
          if (!referenceVerseKey) throw new Error("No reference verse");
          return (await fetchRubFirstVerse(referenceVerseKey)).verseKey;
        case "current-page": {
          const page = recitedPage ?? currentPageNumber;
          if (!page) {
            if (!referenceVerseKey) throw new Error("No reference position");
            return referenceVerseKey;
          }
          return (await fetchPageBounds(page, mushafId)).firstVerseKey;
        }
        case "page":
          return (await fetchPageBounds(start.page, mushafId)).firstVerseKey;
        case "verse":
          return `${start.surah}:${start.ayah}`;
      }
    },
    [recitedPage, currentPageNumber, pageFirstVerseKey, mushafId],
  );

  // Apply Changes with a moved start (#392 D3): restart the range from
  // `verseKey` without stopping — both repeat counters reset so the new range
  // runs clean; the stop target stays exactly where the session resolved it.
  // Same-chapter is an in-place seek (mirrors seekToRangeStart's same-chapter
  // branch); cross-chapter reloads via loadChapter. effectiveSettings mirrors
  // play()'s parameter: Apply may change reciter and start in one commit, and
  // the closure would still hold the pre-draft reciter.
  const applyStartSeek = useCallback(
    async (verseKey: string, effectiveSettings?: RecitationSettings) => {
      if (status === "idle") return;
      const audio = audioRef.current;
      if (!audio) return;
      clearCutoffState();
      const s = effectiveSettings ?? settings;
      const chapterId = parseChapterIdFromVerseKey(verseKey);

      perAyahRepeatsDoneRef.current = 0;
      rangeRepeatsDoneRef.current = 0;

      if (chapterId === currentChapterIdRef.current) {
        const timing = verseTimingsRef.current.find((vt) => vt.verseKey === verseKey);
        if (!timing) return;
        startVerseKeyRef.current = verseKey;
        setStartVerseKey(verseKey);
        currentVerseKeyRef.current = verseKey;
        setCurrentVerseKey(verseKey);
        updateRecitedPage(verseKey);
        scheduleSeek(calculateVerseStartMs(timing), 0);
        return;
      }

      const reciterId = s.reciterId ?? reciters[0]?.id;
      if (!reciterId) return;
      try {
        startVerseKeyRef.current = verseKey;
        setStartVerseKey(verseKey);
        const ok = await loadChapter(reciterId, chapterId, verseKey);
        if (!ok) stop();
      } catch {
        stop();
      }
    },
    [status, settings, reciters, loadChapter, scheduleSeek, stop, updateRecitedPage, clearCutoffState],
  );

  const skipToNextVerse = useCallback(async () => {
    if (status === "idle" || !currentVerseKeyRef.current) return;
    const currentKey = currentVerseKeyRef.current;
    const currentChapterId = currentChapterIdRef.current ?? parseChapterIdFromVerseKey(currentKey);

    const decision = decideSkipVerse(
      "next",
      currentKey,
      verseTimingsRef.current,
      currentChapterId,
      stopVerseKeyRef.current,
      stopChapterIdRef.current,
    );

    if (decision.action === "none") return;

    clearHighlight();
    clearCutoffState();
    if (pendingSeekTimeoutRef.current) {
      clearTimeout(pendingSeekTimeoutRef.current);
      pendingSeekTimeoutRef.current = null;
    }

    if (decision.action === "seek-timing") {
      perAyahRepeatsDoneRef.current = 0;
      currentVerseKeyRef.current = decision.targetVerseKey;
      setCurrentVerseKey(decision.targetVerseKey);
      updateRecitedPage(decision.targetVerseKey);

      const targetTiming = verseTimingsRef.current.find(
        (vt) => vt.verseKey === decision.targetVerseKey,
      );
      if (targetTiming && targetTiming.segments.length > 0) {
        applyWordHighlight(`${targetTiming.verseKey}:${targetTiming.segments[0][0]}`);
      }

      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = decision.timestampFrom / 1000;
        if (status === "playing") {
          await audio.play();
        }
      }
      return;
    }

    if (decision.action === "load-chapter") {
      const reciterId = settings.reciterId ?? reciters[0]?.id;
      if (!reciterId) return;
      try {
        const ok = await loadChapter(reciterId, decision.chapterId, undefined, status === "playing");
        if (!ok) stop();
      } catch {
        stop();
      }
    }
  }, [status, settings.reciterId, reciters, loadChapter, stop, updateRecitedPage, clearHighlight, applyWordHighlight, clearCutoffState]);

  const skipToPreviousVerse = useCallback(async () => {
    if (status === "idle" || !currentVerseKeyRef.current) return;
    const currentKey = currentVerseKeyRef.current;
    const currentChapterId = currentChapterIdRef.current ?? parseChapterIdFromVerseKey(currentKey);

    const decision = decideSkipVerse(
      "prev",
      currentKey,
      verseTimingsRef.current,
      currentChapterId,
      stopVerseKeyRef.current,
      stopChapterIdRef.current,
    );

    if (decision.action === "none") return;

    clearHighlight();
    clearCutoffState();
    if (pendingSeekTimeoutRef.current) {
      clearTimeout(pendingSeekTimeoutRef.current);
      pendingSeekTimeoutRef.current = null;
    }

    if (decision.action === "seek-timing") {
      perAyahRepeatsDoneRef.current = 0;
      currentVerseKeyRef.current = decision.targetVerseKey;
      setCurrentVerseKey(decision.targetVerseKey);
      updateRecitedPage(decision.targetVerseKey);

      const targetTiming = verseTimingsRef.current.find(
        (vt) => vt.verseKey === decision.targetVerseKey,
      );
      if (targetTiming && targetTiming.segments.length > 0) {
        applyWordHighlight(`${targetTiming.verseKey}:${targetTiming.segments[0][0]}`);
      }

      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = decision.timestampFrom / 1000;
        if (status === "playing") {
          await audio.play();
        }
      }
      return;
    }

    if (decision.action === "load-chapter") {
      const reciterId = settings.reciterId ?? reciters[0]?.id;
      if (!reciterId) return;
      try {
        const ok = await loadChapter(reciterId, decision.chapterId, "last", status === "playing");
        if (!ok) stop();
      } catch {
        stop();
      }
    }
  }, [status, settings.reciterId, reciters, loadChapter, stop, updateRecitedPage, clearHighlight, applyWordHighlight, clearCutoffState]);

  const skipToNextWord = useCallback(async () => {
    if (status === "idle" || !currentVerseKeyRef.current) return;
    const currentKey = currentVerseKeyRef.current;
    const currentChapterId = currentChapterIdRef.current ?? parseChapterIdFromVerseKey(currentKey);
    const audio = audioRef.current;
    const currentTimeMs = Math.round((audio?.currentTime ?? 0) * 1000);

    const decision = decideSkipWord(
      "next",
      currentTimeMs,
      currentKey,
      verseTimingsRef.current,
      currentChapterId,
      stopVerseKeyRef.current,
      stopChapterIdRef.current,
    );

    if (decision.action === "none") return;

    clearCutoffState();
    if (pendingSeekTimeoutRef.current) {
      clearTimeout(pendingSeekTimeoutRef.current);
      pendingSeekTimeoutRef.current = null;
    }

    if (decision.action === "seek") {
      if (decision.targetVerseKey !== currentVerseKeyRef.current) {
        perAyahRepeatsDoneRef.current = 0;
        currentVerseKeyRef.current = decision.targetVerseKey;
        setCurrentVerseKey(decision.targetVerseKey);
        updateRecitedPage(decision.targetVerseKey);
      }
      applyWordHighlight(`${decision.targetVerseKey}:${decision.wordIndex}`);
      if (audio) {
        audio.currentTime = decision.timestampMs / 1000;
        if (status === "playing") {
          await audio.play();
        }
      }
      return;
    }

    if (decision.action === "load-chapter") {
      const reciterId = settings.reciterId ?? reciters[0]?.id;
      if (!reciterId) return;
      try {
        const ok = await loadChapter(
          reciterId,
          decision.chapterId,
          decision.target,
          status === "playing",
        );
        if (!ok) stop();
      } catch {
        stop();
      }
    }
  }, [status, settings.reciterId, reciters, loadChapter, stop, updateRecitedPage, applyWordHighlight, clearCutoffState]);

  const skipToPreviousWord = useCallback(async () => {
    if (status === "idle" || !currentVerseKeyRef.current) return;
    const currentKey = currentVerseKeyRef.current;
    const currentChapterId = currentChapterIdRef.current ?? parseChapterIdFromVerseKey(currentKey);
    const audio = audioRef.current;
    const currentTimeMs = Math.round((audio?.currentTime ?? 0) * 1000);

    const decision = decideSkipWord(
      "prev",
      currentTimeMs,
      currentKey,
      verseTimingsRef.current,
      currentChapterId,
      stopVerseKeyRef.current,
      stopChapterIdRef.current,
    );

    if (decision.action === "none") return;

    clearCutoffState();
    if (pendingSeekTimeoutRef.current) {
      clearTimeout(pendingSeekTimeoutRef.current);
      pendingSeekTimeoutRef.current = null;
    }

    if (decision.action === "seek") {
      if (decision.targetVerseKey !== currentVerseKeyRef.current) {
        perAyahRepeatsDoneRef.current = 0;
        currentVerseKeyRef.current = decision.targetVerseKey;
        setCurrentVerseKey(decision.targetVerseKey);
        updateRecitedPage(decision.targetVerseKey);
      }
      applyWordHighlight(`${decision.targetVerseKey}:${decision.wordIndex}`);
      if (audio) {
        audio.currentTime = decision.timestampMs / 1000;
        if (status === "playing") {
          await audio.play();
        }
      }
      return;
    }

    if (decision.action === "load-chapter") {
      const reciterId = settings.reciterId ?? reciters[0]?.id;
      if (!reciterId) return;
      try {
        const ok = await loadChapter(
          reciterId,
          decision.chapterId,
          decision.target,
          status === "playing",
        );
        if (!ok) stop();
      } catch {
        stop();
      }
    }
  }, [status, settings.reciterId, reciters, loadChapter, stop, updateRecitedPage, applyWordHighlight, clearCutoffState]);

  const canSkipPrevious = canSkipToPrevious(currentVerseKey, status);
  const canSkipNext = canSkipToNext(
    currentVerseKey,
    status,
    stopVerseKeyRef.current,
    stopChapterIdRef.current,
  );
  const canSkipPreviousWord = canSkipToPreviousWord(currentVerseKey, status);
  const canSkipNextWord = canSkipToNextWord(
    currentVerseKey,
    status,
    undefined,
    undefined,
    stopVerseKeyRef.current,
    stopChapterIdRef.current,
  );

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    const verseTimings = verseTimingsRef.current;
    if (!audio || verseTimings.length === 0) return;
    // pause() (called by stop()/togglePlayPause) always queues one more
    // "timeupdate" event afterward per the HTML spec, even though `paused`
    // itself flips synchronously beforehand. Without this guard that stray
    // tick resurrects currentVerseKey/recitedPage/highlight right after
    // stop() clears them (previousVerseKey reads null, so the verse-changed
    // branch below fires) — see docs/plans/tablet-nav-overlay.md's bug-fix
    // addendum.
    if (audio.paused) return;

    const currentTimeMs = audio.currentTime * 1000;
    const activeTiming = findActiveVerseTiming(verseTimings, currentTimeMs);
    if (!activeTiming) return;

    const previousVerseKey = currentVerseKeyRef.current;

    if (activeTiming.verseKey !== previousVerseKey) {
      clearCutoffState();
      const previousTiming = verseTimings.find((vt) => vt.verseKey === previousVerseKey);
      const perAyahTarget = resolveRepeatTarget(settings.perAyahRepeatCount);

      if (previousTiming && perAyahRepeatsDoneRef.current + 1 < perAyahTarget) {
        perAyahRepeatsDoneRef.current += 1;
        scheduleSeek(calculateVerseStartMs(previousTiming), settings.pauseBetweenRepeatsMs);
        return;
      }

      // verse_key is globally unique ("2:141" only exists in chapter 2), so
      // matching it alone is sufficient — no need to also compare chapter id.
      const isStopVerse = previousVerseKey === stopVerseKeyRef.current;
      if (previousTiming && isStopVerse) {
        const rangeTarget = resolveRepeatTarget(
          rangeRepeatOverrideRef.current ?? settings.rangeRepeatCount,
        );
        if (rangeRepeatsDoneRef.current + 1 < rangeTarget) {
          rangeRepeatsDoneRef.current += 1;
          perAyahRepeatsDoneRef.current = 0;
          seekToRangeStart(settings.pauseBetweenRepeatsMs);
          return;
        }
        stop();
        return;
      }

      perAyahRepeatsDoneRef.current = 0;
      currentVerseKeyRef.current = activeTiming.verseKey;
      setCurrentVerseKey(activeTiming.verseKey);
      updateRecitedPage(activeTiming.verseKey);
    }

    // Cutoff evaluation for active verse when ayah repeat or stop target is active (#791):
    const perAyahTarget = resolveRepeatTarget(settings.perAyahRepeatCount);
    const isAyahRepeatActive = perAyahRepeatsDoneRef.current + 1 < perAyahTarget;
    const isStopVerse = activeTiming.verseKey === stopVerseKeyRef.current;

    if (isAyahRepeatActive || isStopVerse) {
      const currentIndex = verseTimings.findIndex((vt) => vt.verseKey === activeTiming.verseKey);
      const nextTiming = currentIndex >= 0 ? verseTimings[currentIndex + 1] : undefined;
      if (nextTiming) {
        const cutoffMs = calculateVerseCutoffMs(activeTiming, nextTiming);

        // Defensive cutoff if playback has already reached or exceeded the cutoff point:
        if (currentTimeMs >= cutoffMs) {
          executeVerseBoundaryAction(activeTiming);
          return;
        }

        // Arm/recalibrate high-precision cutoff timer when approaching the verse boundary (within 1500ms),
        // and drive the volume micro-fade across the final ~25ms so the executor's fire
        // latency can never leak the next verse's onset (#791):
        const remainingMs = (cutoffMs - currentTimeMs) / audio.playbackRate;
        if (remainingMs <= 1500) {
          startBoundaryFade(cutoffMs);
          if (cutoffTimeoutRef.current) {
            clearTimeout(cutoffTimeoutRef.current);
            cutoffTimeoutRef.current = null;
          }
          cutoffTimeoutRef.current = setTimeout(() => {
            cutoffTimeoutRef.current = null;
            const element = audioRef.current;
            if (!element || element.paused) return;
            executeVerseBoundaryAction(activeTiming);
          }, Math.max(0, remainingMs));
        }
      }
    } else if (cutoffTimeoutRef.current) {
      clearCutoffState();
    }

    // A tick matching no segment leaves the current word lit rather than
    // blanking it. Two real cases produce that: genuine silence between words
    // (89 such gaps in surah 2 alone for one reciter), and verse-boundary skew —
    // QDC's segment times cross verse windows (2:2's first segment starts at
    // 7595ms, below its own timestamp_from of 7650), while findActiveVerseTiming
    // picks the verse first and the segment search only ever looks inside it, so
    // ~55ms at every verse transition matches nothing. Clearing there made the
    // highlight blink on every verse. Only stop()/clearHighlight() clears.
    const wordLocation = findActiveWordLocation(activeTiming, currentTimeMs);
    if (wordLocation) applyWordHighlight(wordLocation);
  }, [
    settings,
    scheduleSeek,
    seekToRangeStart,
    stop,
    updateRecitedPage,
    applyWordHighlight,
    clearCutoffState,
    startBoundaryFade,
    executeVerseBoundaryAction,
  ]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.addEventListener("timeupdate", handleTimeUpdate);
    return () => audio.removeEventListener("timeupdate", handleTimeUpdate);
  }, [handleTimeUpdate]);

  // Fires when the currently-loaded chapter's audio physically finishes.
  // `timeupdate`'s verse-transition detection (above) only fires when moving
  // FROM one verse INTO another within the same loaded audio — it can never
  // fire for the chapter's literal last verse, since findActiveVerseTiming
  // clamps to it forever once reached. This was a latent gap even before
  // this addendum (stopPoint: "surah" reaching the chapter's actual last
  // verse never called stop() via code, only via the browser silently
  // pausing) and is also the only place cross-chapter chaining can hook in.
  // See docs/plans/recitation-playback.md Addendum 5.
  const handleChapterEnded = useCallback(() => {
    const chapterId = currentChapterIdRef.current;
    const verseTimings = verseTimingsRef.current;
    const lastTiming = verseTimings[verseTimings.length - 1];
    if (chapterId == null || !lastTiming) return;

    const perAyahTarget = resolveRepeatTarget(settings.perAyahRepeatCount);
    if (perAyahRepeatsDoneRef.current + 1 < perAyahTarget) {
      perAyahRepeatsDoneRef.current += 1;
      scheduleSeek(calculateVerseStartMs(lastTiming), settings.pauseBetweenRepeatsMs);
      return;
    }

    const decision = decideChapterEnd(
      chapterId,
      stopChapterIdRef.current,
      // An explicit play() override is always a bounded, repeatable range —
      // it carries its own stop target and repeat count, so the user's
      // persisted stopPoint ("none" or otherwise) must not gate it. Without
      // the override, fall back to the original rule.
      rangeRepeatOverrideRef.current != null || settings.stopPoint !== "none",
      rangeRepeatsDoneRef.current,
      resolveRepeatTarget(rangeRepeatOverrideRef.current ?? settings.rangeRepeatCount),
    );
    switch (decision.action) {
      case "repeat-range":
        rangeRepeatsDoneRef.current += 1;
        perAyahRepeatsDoneRef.current = 0;
        seekToRangeStart(settings.pauseBetweenRepeatsMs);
        return;
      case "chain":
        chainToNextChapter(decision.nextChapterId);
        return;
      case "stop":
        stop();
        return;
    }
  }, [settings, scheduleSeek, seekToRangeStart, chainToNextChapter, stop]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.addEventListener("ended", handleChapterEnded);
    return () => audio.removeEventListener("ended", handleChapterEnded);
  }, [handleChapterEnded]);

  // Live playback speed changes (no reload needed).
  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = settings.playbackSpeed;
    clearCutoffState();
  }, [settings.playbackSpeed, clearCutoffState]);

  // Clean up cutoff timer on unmount
  useEffect(() => {
    return () => clearCutoffState();
  }, [clearCutoffState]);

  // Stop-point changed mid-session (via the player bar's settings sheet) —
  // recompute where the range should end without restarting playback.
  // Recomputed relative to the verse currently playing (not the original
  // startVerseKey) — if playback has already chained past the original
  // verse's chapter, "end of surah/hizb/rub/juz/page" should mean the one
  // containing where we are now, not one already behind us.
  useEffect(() => {
    if (status === "idle") return;
    const referenceVerseKey = currentVerseKeyRef.current ?? startVerseKeyRef.current;
    if (!referenceVerseKey) return;
    let cancelled = false;
    (async () => {
      const target = await resolveStopTarget(
        referenceVerseKey,
        settings.stopPoint,
        Promise.resolve({ verseTimings: verseTimingsRef.current }),
        currentChapterIdRef.current ?? parseChapterIdFromVerseKey(referenceVerseKey),
        mushafId,
        settings.rangeTo,
      );
      if (!cancelled) {
        stopVerseKeyRef.current = target.verseKey;
        stopChapterIdRef.current = target.chapterId;
        rangeRepeatOverrideRef.current = null;
        setActiveOverride(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Also re-runs on mushafId: an "end of page" stop belongs to one edition, so
    // switching mushaf mid-playback must recompute where the range ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.stopPoint, mushafId, settings.rangeTo]);

  // Editing "Repeat whole range" mid-session also ends an override's framing —
  // that control is exactly what the override's rangeRepeatCount replaces, so
  // touching it means the user is taking the session back. Deliberately kept
  // separate from the stop-target effect above: a repeat-count edit must NOT
  // re-resolve where the range ends (the wird's stop target stays put; only
  // the repeat count falls back to the user's own setting).
  useEffect(() => {
    if (status === "idle") return;
    rangeRepeatOverrideRef.current = null;
    setActiveOverride(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.rangeRepeatCount]);

  // Reciter changed mid-session — reload the current chapter's audio for the
  // new reciter and resume at the same verse position.
  useEffect(() => {
    const reciterId = settings.reciterId;
    const chapterId = currentChapterIdRef.current;
    if (
      status === "idle" ||
      reciterId == null ||
      chapterId == null ||
      reciterId === loadedReciterIdRef.current
    ) {
      return;
    }

    let cancelled = false;
    (async () => {
      const chapterAudio = await fetchChapterAudio(reciterId, chapterId);
      if (cancelled) return;
      verseTimingsRef.current = chapterAudio.verseTimings;
      loadedReciterIdRef.current = reciterId;

      const timing = chapterAudio.verseTimings.find(
        (vt) => vt.verseKey === currentVerseKeyRef.current,
      );
      const audio = audioRef.current;
      if (!audio || !timing) return;

      const wasPlaying = status === "playing";
      audio.src = chapterAudio.audioUrl;
      audio.playbackRate = settings.playbackSpeed;
      audio.currentTime = calculateVerseStartMs(timing) / 1000;
      if (wasPlaying) audio.play();
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.reciterId]);

  const resetPerAyahRepeat = useCallback(() => {
    if (status === "idle") return;
    clearCutoffState();
    perAyahRepeatsDoneRef.current = 0;
  }, [status, clearCutoffState]);

  const openSettings = useCallback(() => {
    setIsSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  return (
    <RecitationContext.Provider
      value={{
        settings,
        updateSettings,
        reciters,
        chapters,
        status,
        currentVerseKey,
        startVerseKey,
        recitedPage,
        isFollowing,
        setIsFollowing,
        pageFirstVerseKey,
        setPageFirstVerseKey,
        currentPageNumber,
        setCurrentPageNumber,
        play,
        togglePlayPause,
        stop,
        skipToNextVerse,
        skipToPreviousVerse,
        canSkipNext,
        canSkipPrevious,
        skipToNextWord,
        skipToPreviousWord,
        canSkipNextWord,
        canSkipPreviousWord,
        resetPerAyahRepeat,
        resolveStartPoint,
        applyStartSeek,
        isSettingsOpen,
        openSettings,
        closeSettings,
        activeOverride,
        playbackError,
        audioElementRef: audioRef,
      }}
    >
      {/* Mounted once above the reader's route tree so playback survives both
          page auto-advance (client-side nav) and leaving the reader entirely
          (background mini-player) — see ADR 0021. crossOrigin="anonymous" enables
          read-only Web Audio AnalyserNode visualization on desktop (all hosts in
          RECITATION_AUDIO_HOSTS send Access-Control-Allow-Origin: *, ADR 0046/0082). */}
      <audio ref={audioRef} preload="none" crossOrigin="anonymous" />
      {children}
    </RecitationContext.Provider>
  );
}

export function useRecitation() {
  const context = useContext(RecitationContext);
  if (context === undefined) {
    throw new Error("useRecitation must be used within a RecitationProvider");
  }
  return context;
}
