export {
  isMemorizationErrorClass,
  RevealGate,
} from "@/app/lib/recitation-tracker/gate";
export type { RevealGateSnapshot } from "@/app/lib/recitation-tracker/gate";
export {
  clearTilawaModelCache,
  isTilawaModelCached,
} from "@/app/lib/recitation-tracker/model-cache";
export {
  createTilawaTrackerEngine,
  isAbortError,
} from "@/app/lib/recitation-tracker/tilawa-adapter";
export type {
  CreateTilawaAdapterOptions,
  TilawaWebModule,
} from "@/app/lib/recitation-tracker/tilawa-adapter";
export {
  compareWordRef,
  formatVerseKey,
  formatWordLocation,
  mapTilawaWordToFurqanLocation,
  mapTilawaWordToFurqanRef,
  parseWordLocation,
} from "@/app/lib/recitation-tracker/word-map";
export type {
  ActiveMistake,
  DownloadProgress,
  EngineStatus,
  GateEvent,
  GateResolveReason,
  MemorizationErrorClass,
  MemorizationPassage,
  MistakeClass,
  ModelTierPreference,
  PronunciationErrorClass,
  RawCheckerUpdate,
  RawPositionUpdate,
  RecitationTrackerEngine,
  TrackerEngineCallbacks,
  TrackerError,
  TrackerErrorCode,
  TrackerLockState,
  TrackerModelInfo,
  TrackerSessionHandle,
  TrackerSessionOptions,
  WordRef,
} from "@/app/lib/recitation-tracker/types";
