import type {
  DownloadProgress,
  EngineStatus,
  MemorizationPassage,
  RawCheckerUpdate,
  RawPositionUpdate,
  ResolvedModelTier,
  TrackerError,
  TrackerModelInfo,
} from "@/app/lib/recitation-tracker/types";

export type TilawaWorkerRequest =
  | { type: "prewarm"; reqId: number; tier: ResolvedModelTier }
  | { type: "abort-load" }
  | {
      type: "start";
      reqId: number;
      sessionId: number;
      tier: ResolvedModelTier;
      mode: "free" | "passage";
      passage?: MemorizationPassage;
      cached?: boolean;
    }
  | {
      type: "audio";
      sessionId: number;
      samples: Float32Array;
      sampleRate: number;
    }
  | { type: "stop"; reqId: number; sessionId: number }
  | { type: "dispose"; reqId: number };

export type TilawaWorkerResponse =
  | { type: "progress"; reqId?: number; progress: DownloadProgress }
  | { type: "status"; sessionId: number; status: EngineStatus }
  | { type: "model-ready"; info: TrackerModelInfo }
  | { type: "position"; sessionId: number; update: RawPositionUpdate }
  | { type: "checker"; sessionId: number; update: RawCheckerUpdate }
  | { type: "session-ended"; sessionId: number }
  | { type: "ok"; reqId: number }
  | {
      type: "error";
      reqId?: number;
      sessionId?: number;
      error: TrackerError;
    };
