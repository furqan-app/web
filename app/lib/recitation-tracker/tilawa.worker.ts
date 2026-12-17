/// <reference lib="webworker" />

import type {
  CapabilityEvent,
  CheckerEvent,
  LoadProgress as TilawaLoadProgress,
  MemorizationPassage,
  PositionEvent,
  Tilawa,
  TilawaSession,
} from "@tilawa/core";
import { createFastTilawa } from "@/app/lib/recitation-tracker/tilawa-fast-boot";
import { isTilawaModelCached } from "@/app/lib/recitation-tracker/model-cache";
import {
  createTilawaWithFallback,
  DEFAULT_SESSION_POLICY,
  isAbortError,
  isSessionEndedError,
  mapUnknownError,
  toRawCheckerUpdate,
  toRawPositionUpdate,
} from "@/app/lib/recitation-tracker/tilawa-mappers";
import type {
  TilawaWorkerRequest,
  TilawaWorkerResponse,
} from "@/app/lib/recitation-tracker/tilawa-worker-protocol";
import type { ResolvedModelTier } from "@/app/lib/recitation-tracker/types";

declare const self: DedicatedWorkerGlobalScope;

let tilawaInstance: Tilawa | null = null;
let tilawaTier: ResolvedModelTier | null = null;
let loadPromise: Promise<Tilawa> | null = null;
let loadPromiseTier: ResolvedModelTier | null = null;
let loadAbortController: AbortController | null = null;
let activeProgressReqId: number | undefined;
let activeProgressSessionId: number | undefined;
const lastStagePercent = new Map<string, number>();

let activeSessionId: number | null = null;
let activeSession: TilawaSession | null = null;
let unsubscribeEvents: (() => void) | null = null;
let unsubscribeEnded: (() => void) | null = null;
let sessionStopped = false;
let pendingAudio: Float32Array[] = [];
let pendingAudioRate = 16_000;
let activeDrainToken: symbol | null = null;
let activeDrainPromise: Promise<void> | null = null;

function mergeAudioChunks(chunks: Float32Array[]): Float32Array {
  if (chunks.length === 1) return chunks[0];
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    total += chunks[i].length;
  }
  const merged = new Float32Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return merged;
}

function drainAudioQueue(sessionId: number): Promise<void> {
  if (activeDrainToken !== null) {
    return activeDrainPromise ?? Promise.resolve();
  }
  const token = Symbol("drain");
  activeDrainToken = token;
  const run = (async () => {
    try {
      while (
        pendingAudio.length > 0 &&
        !sessionStopped &&
        activeSessionId === sessionId &&
        activeSession
      ) {
        const batch = mergeAudioChunks(pendingAudio);
        const rate = pendingAudioRate;
        pendingAudio = [];
        try {
          await activeSession.pushAudio(batch, rate);
        } catch (err) {
          if (isSessionEndedError(err)) return;
          if (activeSessionId === sessionId) {
            post({
              type: "error",
              sessionId,
              error: mapUnknownError(err),
            });
            pendingAudio = [];
          }
          return;
        }
      }
    } finally {
      if (activeDrainToken === token) {
        activeDrainToken = null;
        activeDrainPromise = null;
      }
      if (
        activeDrainToken === null &&
        !sessionStopped &&
        activeSession &&
        activeSessionId !== null &&
        pendingAudio.length > 0
      ) {
        void drainAudioQueue(activeSessionId);
      }
    }
  })();
  if (activeDrainToken === token) {
    activeDrainPromise = run;
  }
  return run;
}

function post(msg: TilawaWorkerResponse) {
  self.postMessage(msg);
}

async function disposeTilawaInstance() {
  const existing = tilawaInstance;
  tilawaInstance = null;
  tilawaTier = null;
  if (existing) {
    await existing.dispose();
  }
}

async function ensureTilawa(
  tier: ResolvedModelTier,
  reqId?: number,
  sessionId?: number,
): Promise<Tilawa> {
  if (tilawaInstance && tilawaTier === tier) {
    return tilawaInstance;
  }

  if (loadPromise && loadPromiseTier === tier) {
    if (reqId !== undefined) {
      activeProgressReqId = reqId;
    }
    if (sessionId !== undefined) {
      activeProgressSessionId = sessionId;
    }
    return loadPromise;
  }

  if (loadPromise) {
    loadAbortController?.abort();
    await loadPromise.catch(() => {});
  }

  if (tilawaInstance && tilawaTier !== tier) {
    await disposeTilawaInstance();
  }

  const controller = new AbortController();
  loadAbortController = controller;
  lastStagePercent.clear();
  activeProgressReqId = reqId;
  activeProgressSessionId = sessionId;
  loadPromiseTier = tier;
  loadPromise = createTilawaWithFallback(createFastTilawa, {
    tier,
    signal: controller.signal,
    onProgress: (progress: TilawaLoadProgress) => {
      if (activeProgressSessionId !== undefined && progress.stage === "warmup") {
        post({
          type: "status",
          sessionId: activeProgressSessionId,
          status: "warming-up",
        });
      }
      const pct = Math.floor(progress.fraction * 100);
      const stageKey = `${progress.stage}:${progress.fromCache}`;
      if (
        progress.stage !== "warmup" &&
        lastStagePercent.get(stageKey) === pct &&
        progress.fraction < 1
      ) {
        return;
      }
      lastStagePercent.set(stageKey, pct);
      post({
        type: "progress",
        reqId: activeProgressReqId,
        progress: {
          stage: progress.stage,
          loaded: progress.loaded,
          total: progress.total,
          fraction: progress.fraction,
          fromCache: progress.fromCache,
        },
      });
    },
  })
    .then((instance) => {
      tilawaInstance = instance;
      tilawaTier = tier;
      return instance;
    })
    .finally(() => {
      loadPromise = null;
      loadPromiseTier = null;
      loadAbortController = null;
      activeProgressReqId = undefined;
      activeProgressSessionId = undefined;
    });

  return loadPromise;
}

function teardownActiveSession() {
  pendingAudio = [];
  unsubscribeEvents?.();
  unsubscribeEvents = null;
  unsubscribeEnded?.();
  unsubscribeEnded = null;
  const session = activeSession;
  activeSession = null;
  activeSessionId = null;
  session?.dispose();
}

async function handleStart(
  req: Extract<TilawaWorkerRequest, { type: "start" }>,
) {
  teardownActiveSession();
  sessionStopped = false;
  activeSessionId = req.sessionId;

  const cached = req.cached ?? (await isTilawaModelCached(req.tier));
  post({
    type: "status",
    sessionId: req.sessionId,
    status:
      cached || (tilawaInstance && tilawaTier === req.tier)
        ? "warming-up"
        : "downloading",
  });

  const instance = await ensureTilawa(req.tier, req.reqId, req.sessionId);

  if (activeSessionId !== req.sessionId) {
    post({ type: "ok", reqId: req.reqId });
    return;
  }

  const info = instance.model;
  post({
    type: "model-ready",
    info: {
      id: info.id,
      version: info.version,
      tier: info.tier,
      backend: info.backend,
    },
  });

  const session: TilawaSession =
    req.mode === "passage" && req.passage
      ? instance.startMemorization(
          req.passage as MemorizationPassage,
          DEFAULT_SESSION_POLICY,
        )
      : instance.startFreeRecitation(DEFAULT_SESSION_POLICY);

  activeSession = session;

  unsubscribeEvents = session.subscribe(
    (event: PositionEvent | CheckerEvent | CapabilityEvent) => {
      if (activeSessionId !== req.sessionId) return;
      if (event.type === "position") {
        post({
          type: "position",
          sessionId: req.sessionId,
          update: toRawPositionUpdate(event),
        });
      } else if (event.type === "checker") {
        post({
          type: "checker",
          sessionId: req.sessionId,
          update: toRawCheckerUpdate(event),
        });
      }
    },
  );

  if (typeof session.onEnded === "function") {
    unsubscribeEnded = session.onEnded(() => {
      if (sessionStopped || activeSessionId !== req.sessionId) return;
      sessionStopped = true;
      teardownActiveSession();
      post({ type: "session-ended", sessionId: req.sessionId });
    });
  }

  post({ type: "ok", reqId: req.reqId });
}

async function handleStop(req: Extract<TilawaWorkerRequest, { type: "stop" }>) {
  if (activeSessionId !== req.sessionId || !activeSession) {
    post({ type: "ok", reqId: req.reqId });
    return;
  }
  sessionStopped = true;
  pendingAudio = [];
  const session = activeSession;
  unsubscribeEnded?.();
  unsubscribeEnded = null;
  try {
    if (activeDrainPromise) {
      await activeDrainPromise.catch(() => {});
    }
    await session.end().catch(() => {});
  } finally {
    unsubscribeEvents?.();
    unsubscribeEvents = null;
    if (activeSession === session) {
      activeSession = null;
      activeSessionId = null;
    }
    session.dispose();
  }
  post({ type: "ok", reqId: req.reqId });
}

self.onmessage = (event: MessageEvent<TilawaWorkerRequest>) => {
  const msg = event.data;
  switch (msg.type) {
    case "abort-load": {
      loadAbortController?.abort();
      return;
    }
    case "prewarm": {
      void ensureTilawa(msg.tier, msg.reqId)
        .then((instance) => {
          post({
            type: "model-ready",
            info: {
              id: instance.model.id,
              version: instance.model.version,
              tier: instance.model.tier,
              backend: instance.model.backend,
            },
          });
          post({ type: "ok", reqId: msg.reqId });
        })
        .catch((err) => {
          if (isAbortError(err)) {
            post({ type: "ok", reqId: msg.reqId });
            return;
          }
          post({
            type: "error",
            reqId: msg.reqId,
            error: mapUnknownError(err),
          });
        });
      return;
    }
    case "start": {
      void handleStart(msg).catch((err) => {
        if (activeSessionId === msg.sessionId) {
          teardownActiveSession();
        }
        if (isAbortError(err)) {
          return;
        }
        post({
          type: "error",
          reqId: msg.reqId,
          sessionId: msg.sessionId,
          error: mapUnknownError(err),
        });
      });
      return;
    }
    case "audio": {
      if (
        sessionStopped ||
        activeSessionId !== msg.sessionId ||
        !activeSession
      ) {
        return;
      }
      if (msg.samples.length === 0) {
        return;
      }
      if (pendingAudio.length > 0 && pendingAudioRate !== msg.sampleRate) {
        // Rate changes shouldn't occur mid-session (always 16 kHz), drop stale mix safely.
        pendingAudio = [];
      }
      pendingAudioRate = msg.sampleRate;
      pendingAudio.push(msg.samples);
      if (activeDrainToken === null) {
        void drainAudioQueue(msg.sessionId);
      }
      return;
    }
    case "stop": {
      void handleStop(msg).catch((err) => {
        post({
          type: "error",
          reqId: msg.reqId,
          sessionId: msg.sessionId,
          error: mapUnknownError(err),
        });
      });
      return;
    }
    case "dispose": {
      sessionStopped = true;
      teardownActiveSession();
      void disposeTilawaInstance()
        .then(() => {
          post({ type: "ok", reqId: msg.reqId });
        })
        .catch((err) => {
          post({
            type: "error",
            reqId: msg.reqId,
            error: mapUnknownError(err),
          });
        });
      return;
    }
  }
};
