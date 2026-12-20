export {
  createMemorizationDomController,
  MEMORIZATION_WORD_LOCATION_ATTR,
  MEMORIZATION_WORD_SELECTOR,
  mergeRevealedRange,
  trimRevealedRangesBefore,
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
  getStrictnessProfile,
  isMemorizationErrorClass,
  RevealGate,
} from "@/app/lib/recitation-tracker/gate";
export type {
  AcousticSpikeThreshold,
  ActivePageWordBounds,
  RevealGateOptions,
  RevealGateSnapshot,
  StrictnessProfile,
} from "@/app/lib/recitation-tracker/gate";
export {
  playMemorizationCue,
  primeMemorizationCueAudio,
  resetMemorizationCueAudioForTest,
} from "@/app/lib/recitation-tracker/sound-cues";
export type { MemorizationCueKind } from "@/app/lib/recitation-tracker/sound-cues";
export {
  clearTilawaModelCache,
  getModelTierApproxSizeMb,
  isAppleMobileDevice,
  isTilawaModelCached,
  isTilawaOrtRuntimeCached,
  resolveAutoModelTier,
  resolveConcreteModelTier,
} from "@/app/lib/recitation-tracker/model-cache";
export {
  createTilawaTrackerEngine,
  isAbortError,
} from "@/app/lib/recitation-tracker/tilawa-adapter";
export {
  createTajweedFormerTrackerEngine,
  mapTajweedFormerError,
  probeTajweedFormerFallback,
  resetTajweedFormerModelCache,
} from "@/app/lib/recitation-tracker/tajweedformer-adapter";
export type {
  CreateTajweedFormerAdapterOptions,
  TajweedFormerClientLike,
  TajweedFormerSharingLike,
} from "@/app/lib/recitation-tracker/tajweedformer-adapter";
export {
  buildTajweedFormerTrigramIndex,
  clearCachedTajweedFormerIndex,
  queryTajweedFormerIndex,
  readCachedTajweedFormerIndex,
  writeCachedTajweedFormerIndex,
} from "@/app/lib/recitation-tracker/tajweedformer-index";
export {
  alignWordsForVerse,
  editDistance,
  lockTajweedFormerPosition,
  normalizedSimilarity,
  scoreVerseAlignment,
  scoreVerseMatch,
  stepLockedWordAlignment,
  verseTokens,
} from "@/app/lib/recitation-tracker/tajweedformer-aligner";
export {
  getCachedUthmaniWordText,
  isReadableArabicWord,
  loadUthmaniWordsMap,
} from "@/app/lib/recitation-tracker/uthmani-word-lookup";
export {
  BLANK_TOKEN_ID,
  classifyMaddCount,
  clipLlr,
  ctcLogLikelihood,
  evaluateCalibratedWord,
  foldWordBarIntoBlank,
  fuseLlr,
  judgeTajweedFormerTake,
  parseCalibrationConfig,
  viterbiTimingSpans,
  WORD_BAR_TOKEN_ID,
} from "@/app/lib/recitation-tracker/tajweedformer-judge";
export {
  mapTajweedFormerWordToFurqanLocation,
  mapTajweedFormerWordToFurqanRef,
  verifyTajweedFormerWordCount,
} from "@/app/lib/recitation-tracker/tajweedformer-word-map";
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
export {
  DEFAULT_MEMORIZATION_SCOPE,
  DEFAULT_MEMORIZATION_STRICTNESS,
  isMemorizationEngineId,
  MEMORIZATION_ENGINE_ORDER,
  DEFAULT_MODEL_TIER,
  isMemorizationScope,
  isMemorizationStrictness,
  isModelTierPreference,
  MEMORIZATION_SCOPE_ORDER,
  MEMORIZATION_STRICTNESS_ORDER,
  MODEL_TIER_ORDER,
} from "@/app/lib/recitation-tracker/types";
export type {
  ActiveMistake,
  DownloadProgress,
  EngineStatus,
  GateEvent,
  GateResolveReason,
  MemorizationErrorClass,
  MemorizationPassage,
  MemorizationScope,
  MemorizationStrictness,
  MistakeClass,
  MemorizationEngineId,
  MistakeDetail,
  MistakeSeverity,
  SessionSummaryData,
  ModelTierPreference,
  PronunciationErrorClass,
  RawCheckerUpdate,
  RawPositionUpdate,
  RecitationTrackerEngine,
  ResolvedModelTier,
  RevealStrategy,
  TrackerEngineCallbacks,
  TrackerError,
  TrackerErrorCode,
  TrackerLockState,
  TrackerModelInfo,
  TrackerSessionHandle,
  TrackerSessionOptions,
  WordRef,
} from "@/app/lib/recitation-tracker/types";
