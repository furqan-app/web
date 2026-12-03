export {
  createMemorizationDomController,
  mergeRevealedRange,
} from "@/app/lib/recitation-tracker/dom-controller";
export type {
  CreateMemorizationDomControllerOptions,
  MemorizationClassListLike,
  MemorizationDomController,
  MemorizationDomRoot,
  MemorizationDomScope,
  MemorizationDomState,
  MemorizationMutationObserverCtor,
  MemorizationMutationObserverLike,
  MemorizationMutationRecordLike,
  MemorizationWordElement,
  WordRange,
} from "@/app/lib/recitation-tracker/dom-controller";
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
