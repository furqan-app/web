import type { ActivePageWordBounds } from "@/app/lib/recitation-tracker/gate";
import {
  stepLockedWordAlignment,
  type ExpectedStreamWord,
  type StreamAlignerState,
  type StreamAlignmentDiagnostic,
  type StreamAlignmentEvent,
  type TajweedFormerDecodedToken,
} from "@/app/lib/recitation-tracker/tajweedformer-aligner";
import type { MemorizationStrictness } from "@/app/lib/recitation-tracker/types";
import { parseWordLocation } from "@/app/lib/recitation-tracker/word-map";

export const DEV_AUDIO_CAPTURE_STORAGE_KEY = "fq:dev-recitation-audio";

const MAX_TRACE_TOKENS = 12_000;
const MAX_TRACE_REVISIONS = 2_000;
const MAX_TRACE_CHUNKS = 4_000;
const MAX_TRACE_EVENTS = 4_000;
const MAX_AUDIO_CHUNKS = 600; // ~20 min at 2s timeslice

export type DevTraceTokenTuple = [
  id: number,
  name: string | null,
  firstMs: number | null,
  lastMs: number | null,
  confidence: number | null,
];

export type DevTraceChunkRecord = {
  i: number;
  startMs: number | null;
  endMs: number | null;
  speech: boolean | null;
  isFinal: boolean;
  tokenCount: number;
  settledCount: number;
  cursorBefore?: number;
  cursorAfter?: number;
  consumedBefore?: number;
  consumedAfter?: number;
  heldAfter?: string | null;
  activePageBounds?: { first: string; last: string } | null;
  decisions?: Array<{ type: string; location: string; reason: string }>;
  events?: Array<{ type: string; location: string }>;
};

export type DevTraceEventKind =
  | "lock"
  | "judge"
  | "gate"
  | "ledger"
  | "bookmark"
  | "error"
  | "session_end";

export type DevTraceEvent = {
  ts: number;
  chunkIndex: number;
  kind: DevTraceEventKind;
  data: Record<string, unknown>;
};

export type DevTraceBookmark = {
  ts: number;
  chunkIndex: number;
  chunkEndMs: number | null;
  note?: string;
  snapshot?: Record<string, unknown>;
};

export type DevTraceSession = {
  schemaVersion: 1;
  sessionId: string;
  startedAt: number;
  endedAt: number | null;
  meta: Record<string, unknown>;
  tokens: DevTraceTokenTuple[];
  tokenRevisions: Array<{
    chunkIndex: number;
    index: number;
    token: DevTraceTokenTuple;
  }>;
  chunks: DevTraceChunkRecord[];
  events: DevTraceEvent[];
  bookmarks: DevTraceBookmark[];
  truncated: {
    tokens: boolean;
    revisions: boolean;
    chunks: boolean;
    events: boolean;
  };
};

export type DevDebugUiSnapshot = {
  hasTrace: boolean;
  sessionId: string | null;
  bookmarkCount: number;
  chunkCount: number;
  audioEnabled: boolean;
  audioRecording: boolean;
  hasAudioBlob: boolean;
};

export type DevDebugWindowHandle = {
  getTrace: () => DevTraceSession | null;
  markBug: (note?: string, snapshot?: Record<string, unknown>) => number;
  downloadBundle: () => boolean;
  isAudioCaptureEnabled: () => boolean;
  setAudioCaptureEnabled: (enabled: boolean) => void;
  hasAudioBlob: () => boolean;
};

export function isDevTraceEnabled(): boolean {
  return process.env.NODE_ENV === "development";
}

function roundConfidence(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(value * 1000) / 1000;
}

function toTokenTuple(token: TajweedFormerDecodedToken): DevTraceTokenTuple {
  return [
    token.id,
    token.name ?? null,
    token.firstMs ?? null,
    token.lastMs ?? null,
    roundConfidence(token.confidence),
  ];
}

function sameTokenTuple(
  a: DevTraceTokenTuple | undefined,
  b: DevTraceTokenTuple,
): boolean {
  return (
    a !== undefined &&
    a[0] === b[0] &&
    a[1] === b[1] &&
    a[2] === b[2] &&
    a[3] === b[3] &&
    a[4] === b[4]
  );
}

let activeTrace: DevTraceSession | null = null;
let lastChunkEndMs: number | null = null;
let audioRecorder: MediaRecorder | null = null;
let audioStream: MediaStream | null = null;
let audioChunks: Blob[] = [];
let completedAudioBlob: Blob | null = null;
let audioMimeType = "audio/webm";
const uiListeners = new Set<() => void>();

function notifyUiListeners(): void {
  uiListeners.forEach((listener) => listener());
}

function formatSessionStamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function isDevAudioCaptureEnabled(): boolean {
  if (!isDevTraceEnabled() || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEV_AUDIO_CAPTURE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDevAudioCaptureEnabled(enabled: boolean): void {
  if (!isDevTraceEnabled() || typeof window === "undefined") return;
  try {
    if (enabled) {
      window.localStorage.setItem(DEV_AUDIO_CAPTURE_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(DEV_AUDIO_CAPTURE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted dev contexts
  }
  notifyUiListeners();
}

function stopDevAudioTracks(): void {
  if (audioStream) {
    for (const track of audioStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
    audioStream = null;
  }
}

export async function startDevAudioCapture(): Promise<boolean> {
  if (!isDevTraceEnabled() || typeof window === "undefined") return false;
  if (!isDevAudioCaptureEnabled()) return false;
  if (
    typeof MediaRecorder === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return false;
  }
  await stopDevAudioCapture();
  audioChunks = [];
  completedAudioBlob = null;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioStream = stream;
    const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);
    audioMimeType = recorder.mimeType || preferredMime || "audio/webm";
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0 && audioChunks.length < MAX_AUDIO_CHUNKS) {
        audioChunks.push(ev.data);
      }
    };
    recorder.onstop = () => {
      if (audioChunks.length > 0) {
        completedAudioBlob = new Blob(audioChunks, { type: audioMimeType });
      }
      stopDevAudioTracks();
      audioRecorder = null;
      notifyUiListeners();
    };
    recorder.start(2000);
    audioRecorder = recorder;
    notifyUiListeners();
    return true;
  } catch {
    stopDevAudioTracks();
    audioRecorder = null;
    notifyUiListeners();
    return false;
  }
}

export function stopDevAudioCapture(): Promise<void> {
  const recorder = audioRecorder;
  if (!recorder) {
    stopDevAudioTracks();
    return Promise.resolve();
  }
  if (recorder.state === "inactive") {
    stopDevAudioTracks();
    audioRecorder = null;
    notifyUiListeners();
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const prevOnStop = recorder.onstop;
    recorder.onstop = (ev) => {
      prevOnStop?.call(recorder, ev);
      resolve();
    };
    try {
      recorder.stop();
    } catch {
      stopDevAudioTracks();
      audioRecorder = null;
      notifyUiListeners();
      resolve();
    }
  });
}

function attachDevWindowHandle(): void {
  if (!isDevTraceEnabled() || typeof window === "undefined") return;
  const w = window as unknown as {
    __FQ_TF_TRACE__?: DevTraceSession | null;
    __FQ_TF_DEBUG__?: DevDebugWindowHandle;
  };
  w.__FQ_TF_TRACE__ = activeTrace;
  if (!w.__FQ_TF_DEBUG__) {
    w.__FQ_TF_DEBUG__ = {
      getTrace: () => activeTrace,
      markBug: (note, snapshot) => recordDevTraceBookmark(note, snapshot),
      downloadBundle: () => downloadDevTraceBundle(),
      isAudioCaptureEnabled: () => isDevAudioCaptureEnabled(),
      setAudioCaptureEnabled: (enabled) => setDevAudioCaptureEnabled(enabled),
      hasAudioBlob: () =>
        completedAudioBlob !== null || audioChunks.length > 0,
    };
  }
}

export function startDevTraceSession(meta: Record<string, unknown>): void {
  if (!isDevTraceEnabled()) return;
  const startedAt = Date.now();
  activeTrace = {
    schemaVersion: 1,
    sessionId: formatSessionStamp(startedAt),
    startedAt,
    endedAt: null,
    meta,
    tokens: [],
    tokenRevisions: [],
    chunks: [],
    events: [],
    bookmarks: [],
    truncated: {
      tokens: false,
      revisions: false,
      chunks: false,
      events: false,
    },
  };
  lastChunkEndMs = null;
  completedAudioBlob = null;
  audioChunks = [];
  attachDevWindowHandle();
  notifyUiListeners();
}

export function recordDevTraceChunk(input: {
  startMs: number | null;
  endMs: number | null;
  speech: boolean | null;
  isFinal: boolean;
  tokens: readonly TajweedFormerDecodedToken[];
  settledCount: number;
  activePageBounds?: { first: string; last: string } | null;
  diagnostic?: StreamAlignmentDiagnostic;
}): void {
  if (!isDevTraceEnabled() || !activeTrace) return;
  const chunkIndex = activeTrace.chunks.length;
  lastChunkEndMs = input.endMs ?? lastChunkEndMs;

  // Store each filtered token once; record mutations only when an earlier token changes
  const limit = Math.min(input.tokens.length, MAX_TRACE_TOKENS);
  if (input.tokens.length > MAX_TRACE_TOKENS) {
    activeTrace.truncated.tokens = true;
  }
  const startCheck = Math.max(0, activeTrace.tokens.length - 16);
  for (let i = startCheck; i < limit; i++) {
    const tuple = toTokenTuple(input.tokens[i]);
    if (i < activeTrace.tokens.length) {
      if (!sameTokenTuple(activeTrace.tokens[i], tuple)) {
        activeTrace.tokens[i] = tuple;
        if (activeTrace.tokenRevisions.length < MAX_TRACE_REVISIONS) {
          activeTrace.tokenRevisions.push({ chunkIndex, index: i, token: tuple });
        } else {
          activeTrace.truncated.revisions = true;
        }
      }
    } else {
      activeTrace.tokens.push(tuple);
    }
  }

  if (activeTrace.chunks.length >= MAX_TRACE_CHUNKS) {
    activeTrace.truncated.chunks = true;
    return;
  }

  const decisions = input.diagnostic?.iterations.flatMap((it) => it.decisions);
  const record: DevTraceChunkRecord = {
    i: chunkIndex,
    startMs: input.startMs,
    endMs: input.endMs,
    speech: input.speech,
    isFinal: input.isFinal,
    tokenCount: input.tokens.length,
    settledCount: input.settledCount,
  };
  if (input.diagnostic) {
    record.cursorBefore = input.diagnostic.stateBefore.cursor;
    record.cursorAfter = input.diagnostic.stateAfter.cursor;
    record.consumedBefore = input.diagnostic.stateBefore.consumedTokens;
    record.consumedAfter = input.diagnostic.stateAfter.consumedTokens;
    record.heldAfter = input.diagnostic.stateAfter.heldLocation;
    if (decisions && decisions.length > 0) {
      record.decisions = decisions;
    }
    if (input.diagnostic.events.length > 0) {
      record.events = input.diagnostic.events;
    }
  }
  if (input.activePageBounds !== undefined) {
    record.activePageBounds = input.activePageBounds;
  }
  activeTrace.chunks.push(record);
}

export function recordDevTraceEvent(
  kind: DevTraceEventKind,
  data: Record<string, unknown>,
): void {
  if (!isDevTraceEnabled() || !activeTrace) return;
  if (activeTrace.events.length >= MAX_TRACE_EVENTS) {
    activeTrace.truncated.events = true;
    return;
  }
  activeTrace.events.push({
    ts: Date.now(),
    chunkIndex: Math.max(0, activeTrace.chunks.length - 1),
    kind,
    data,
  });
}

export function recordDevTraceBookmark(
  note?: string,
  snapshot?: Record<string, unknown>,
): number {
  if (!isDevTraceEnabled() || !activeTrace) return 0;
  const bookmark: DevTraceBookmark = {
    ts: Date.now(),
    chunkIndex: Math.max(0, activeTrace.chunks.length - 1),
    chunkEndMs: lastChunkEndMs,
    ...(note ? { note } : {}),
    ...(snapshot ? { snapshot } : {}),
  };
  activeTrace.bookmarks.push(bookmark);
  recordDevTraceEvent("bookmark", {
    index: activeTrace.bookmarks.length,
    chunkEndMs: lastChunkEndMs,
    ...(note ? { note } : {}),
    ...(snapshot ? { snapshot } : {}),
  });
  notifyUiListeners();
  return activeTrace.bookmarks.length;
}

export function endDevTraceSession(meta?: Record<string, unknown>): void {
  if (!isDevTraceEnabled() || !activeTrace) return;
  activeTrace.endedAt = Date.now();
  if (meta) {
    recordDevTraceEvent("session_end", meta);
  }
  notifyUiListeners();
}

export function getActiveDevTrace(): DevTraceSession | null {
  return isDevTraceEnabled() ? activeTrace : null;
}

export function resetDevTraceForTest(): void {
  activeTrace = null;
  lastChunkEndMs = null;
  completedAudioBlob = null;
  audioChunks = [];
  stopDevAudioTracks();
  audioRecorder = null;
}

export function getDevDebugUiSnapshot(): DevDebugUiSnapshot {
  if (!isDevTraceEnabled()) {
    return {
      hasTrace: false,
      sessionId: null,
      bookmarkCount: 0,
      chunkCount: 0,
      audioEnabled: false,
      audioRecording: false,
      hasAudioBlob: false,
    };
  }
  return {
    hasTrace: activeTrace !== null,
    sessionId: activeTrace?.sessionId ?? null,
    bookmarkCount: activeTrace?.bookmarks.length ?? 0,
    chunkCount: activeTrace?.chunks.length ?? 0,
    audioEnabled: isDevAudioCaptureEnabled(),
    audioRecording:
      audioRecorder !== null && audioRecorder.state === "recording",
    hasAudioBlob: completedAudioBlob !== null || audioChunks.length > 0,
  };
}

export function subscribeDevDebugUi(listener: () => void): () => void {
  if (!isDevTraceEnabled()) return () => {};
  uiListeners.add(listener);
  return () => {
    uiListeners.delete(listener);
  };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadDevTraceBundle(): boolean {
  if (!isDevTraceEnabled() || !activeTrace) return false;
  const sessionId = activeTrace.sessionId;
  const jsonBlob = new Blob([JSON.stringify(activeTrace, null, 2)], {
    type: "application/json",
  });
  triggerBrowserDownload(jsonBlob, `fq-trace-${sessionId}.json`);

  const liveAudioBlob =
    completedAudioBlob ??
    (audioChunks.length > 0
      ? new Blob(audioChunks, { type: audioMimeType })
      : null);
  if (liveAudioBlob && liveAudioBlob.size > 0) {
    const ext = audioMimeType.includes("mp4") ? "m4a" : "webm";
    triggerBrowserDownload(liveAudioBlob, `fq-audio-${sessionId}.${ext}`);
  }
  return true;
}

export type ReplayDevTraceOptions = {
  trace: DevTraceSession;
  expectedWords: readonly ExpectedStreamWord[];
  strictness: MemorizationStrictness;
  initialState?: StreamAlignerState;
  initialRewindEligible?: Iterable<string>;
};

export type ReplayDevTraceResult = {
  finalState: StreamAlignerState;
  steps: Array<{
    chunkIndex: number;
    endMs: number | null;
    events: StreamAlignmentEvent[];
    stateAfter: StreamAlignerState;
  }>;
  allEvents: Array<{ chunkIndex: number; event: StreamAlignmentEvent }>;
};

function parseBounds(
  raw: { first: string; last: string } | null | undefined,
): ActivePageWordBounds | null {
  if (!raw) return null;
  const first = parseWordLocation(raw.first);
  const last = parseWordLocation(raw.last);
  return first && last ? { first, last } : null;
}

/**
 * Replays a captured `DevTraceSession` deterministically through
 * `stepLockedWordAlignment` so live recitation issues become reproducible
 * Vitest regression tests.
 */
export function replayDevTrace(
  options: ReplayDevTraceOptions,
): ReplayDevTraceResult {
  const { trace, expectedWords, strictness } = options;
  let state: StreamAlignerState = options.initialState
    ? { ...options.initialState }
    : {
        cursor: trace.chunks[0]?.cursorBefore ?? 0,
        consumedTokens: trace.chunks[0]?.consumedBefore ?? 0,
        heldLocation: null,
      };
  const rewindEligible = new Set<string>(options.initialRewindEligible ?? []);
  const steps: ReplayDevTraceResult["steps"] = [];
  const allEvents: ReplayDevTraceResult["allEvents"] = [];

  const revisionsByChunk = new Map<
    number,
    Array<{ index: number; token: DevTraceTokenTuple }>
  >();
  for (const rev of trace.tokenRevisions) {
    const list = revisionsByChunk.get(rev.chunkIndex) ?? [];
    list.push({ index: rev.index, token: rev.token });
    revisionsByChunk.set(rev.chunkIndex, list);
  }

  const workingTokens: TajweedFormerDecodedToken[] = trace.tokens.map(
    ([id, name, firstMs, lastMs, confidence]) => ({
      id,
      name: name ?? undefined,
      firstMs: firstMs ?? undefined,
      lastMs: lastMs ?? undefined,
      confidence,
    }),
  );

  let silenceStartMs: number | null = null;
  let latestEndMs = 0;

  for (const chunk of trace.chunks) {
    const revs = revisionsByChunk.get(chunk.i);
    if (revs) {
      for (const rev of revs) {
        const [id, name, firstMs, lastMs, confidence] = rev.token;
        workingTokens[rev.index] = {
          id,
          name: name ?? undefined,
          firstMs: firstMs ?? undefined,
          lastMs: lastMs ?? undefined,
          confidence,
        };
      }
    }

    if (typeof chunk.endMs === "number" && chunk.endMs > latestEndMs) {
      silenceStartMs =
        chunk.speech === false
          ? (silenceStartMs ?? chunk.startMs ?? latestEndMs)
          : null;
      latestEndMs = chunk.endMs;
    }

    const prefix = workingTokens.slice(0, chunk.tokenCount);
    const bounds = parseBounds(chunk.activePageBounds);
    const result = stepLockedWordAlignment(
      state,
      expectedWords,
      prefix,
      strictness,
      chunk.settledCount,
      false,
      rewindEligible,
      {
        nowMs: chunk.endMs ?? undefined,
        isSilence: chunk.speech === false,
        silenceStartMs,
      },
      bounds,
    );
    state = result.nextState;
    for (const ev of result.events) {
      if (
        ev.type === "match" ||
        ev.type === "retry" ||
        ev.type === "omitted" ||
        ev.type === "wrong" ||
        ev.type === "skipped_passage"
      ) {
        rewindEligible.add(ev.word.location);
      }
      if (ev.type === "match") {
        const unverified =
          ev.unverifiedBeforeWords ??
          (ev.unverifiedBefore ? [ev.unverifiedBefore] : []);
        for (const u of unverified) rewindEligible.add(u.location);
      }
      allEvents.push({ chunkIndex: chunk.i, event: ev });
    }
    steps.push({
      chunkIndex: chunk.i,
      endMs: chunk.endMs,
      events: result.events,
      stateAfter: state,
    });
  }

  return { finalState: state, steps, allEvents };
}
