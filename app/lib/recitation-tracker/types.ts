export type WordRef = {
  surah: number;
  ayah: number;
  word: number;
};

export type MemorizationPassage = {
  surah: number;
  fromAyah: number;
  toAyah: number;
};

export type ModelTierPreference = "auto" | "lite" | "full";

export type MemorizationEngineId = "tajweedformer" | "tilawa";

export const MEMORIZATION_ENGINE_ORDER: readonly MemorizationEngineId[] = [
  "tajweedformer",
  "tilawa",
];

export function isMemorizationEngineId(
  value: unknown,
): value is MemorizationEngineId {
  return value === "tajweedformer" || value === "tilawa";
}

export type ResolvedModelTier = "lite" | "full";

export const DEFAULT_MODEL_TIER: ModelTierPreference = "auto";

export const MODEL_TIER_ORDER: readonly ModelTierPreference[] = [
  "auto",
  "lite",
  "full",
];

/** Type guard validating persisted or incoming model tier preferences. */
export function isModelTierPreference(
  value: unknown,
): value is ModelTierPreference {
  return value === "auto" || value === "lite" || value === "full";
}

export type RevealStrategy = "immediate" | "confirm-all" | "quality-gated";

export type MemorizationScope = "free" | "page";

export const DEFAULT_MEMORIZATION_SCOPE: MemorizationScope = "free";

export const MEMORIZATION_SCOPE_ORDER: readonly MemorizationScope[] = [
  "free",
  "page",
];

/** Type guard validating persisted or incoming memorization tracking scope values. */
export function isMemorizationScope(
  value: unknown,
): value is MemorizationScope {
  return value === "free" || value === "page";
}

export type MemorizationStrictness = "easy" | "medium" | "strict";

export const DEFAULT_MEMORIZATION_STRICTNESS: MemorizationStrictness = "easy";

export const MEMORIZATION_STRICTNESS_ORDER: readonly MemorizationStrictness[] =
  ["easy", "medium", "strict"];

/** Type guard validating persisted or incoming memorization strictness values. */
export function isMemorizationStrictness(
  value: unknown,
): value is MemorizationStrictness {
  return value === "easy" || value === "medium" || value === "strict";
}

export type EngineStatus =
  "idle" | "downloading" | "warming-up" | "listening" | "error";

export type TrackerLockState = "acquiring" | "locked" | "ambiguous" | "lost";

export type TrackerErrorCode =
  | "mic-denied"
  | "mic-unavailable"
  | "insecure-context"
  | "needs-connection"
  | "lease-expired"
  | "offline-model-missing"
  | "model-load-failed"
  | "inference-failed";

export type TrackerError = {
  code: TrackerErrorCode;
  message: string;
  /** On needs-connection: which resource requires the network. */
  needs?: "model" | "lease";
};

export type DownloadProgress = {
  stage: "model" | "reference" | "warmup";
  loaded: number;
  total: number;
  fraction: number;
  fromCache: boolean;
};

export type TrackerModelInfo = {
  id: string;
  version: string | null;
  tier: "lite" | "full" | null;
  backend: string;
};

export type MemorizationErrorClass =
  "wrong_word" | "omitted_word" | "added_word" | "skipped_passage";

export type PronunciationErrorClass =
  | "short_vowel"
  | "consonant_h_ha"
  | "consonant_ain_hamza"
  | "consonant_sad_sin"
  | "consonant_dad_dal"
  | "consonant_ta_ta"
  | "consonant_qaf_kaf"
  | "consonant_dhal_zay"
  | "consonant_tha_sin"
  | "missing_shadda"
  | "madd_natural"
  | "madd_short"
  | "madd_long"
  | "tajweed_ghunna"
  | "tajweed_ikhfa"
  | "tajweed_idgham"
  | "tajweed_qalqalah"
  | "tajweed_tafkheem"
  | "tajweed_shadda";

export type MistakeClass = MemorizationErrorClass | PronunciationErrorClass;

export type MistakeSeverity = "major" | "tajweed";

export type MistakeDetail = {
  ruleKey?: string;
  severity?: MistakeSeverity;
  expectedCount?: number;
  observedCount?: number;
  /** Semantic madd class (`fixed2` | `muttasil` | `free` | `lazim`) for rich copy. */
  maddClass?: string;
  /** Expected phonetic unit name (formatted into natural prose, never rendered raw). */
  expectedUnit?: string;
  /** Distinguishes a connected tanwin phoneme from a written Quran letter. */
  expectedUnitRole?: "letter" | "tanwin";
  /** Heard phonetic unit name (formatted into natural prose, never rendered raw). */
  heardUnit?: string;
  /** Arabic anchor consonant (e.g. `ب`, `ن`) carrying a vowel/qalqalah/ghunna/shadda issue. */
  anchorLetter?: string;
  reason?: string;
  alternative?: string;
};

export type ActiveMistake = {
  id: string;
  errorClass: MistakeClass;
  location: string;
  ref: WordRef;
  expected?: string;
  observed?: string;
  confidence: number;
  severity?: MistakeSeverity;
  detail?: MistakeDetail;
  resolved?: boolean;
  resolvedReason?: GateResolveReason;
  pageNumber?: number;
};

export type SessionSummaryData = {
  recitedWordCount: number;
  memorizationMistakes: ActiveMistake[];
  tajweedMistakes: ActiveMistake[];
  totalMistakes: number;
  engine: MemorizationEngineId;
  endedAt: number;
};

export type GateResolveReason =
  "self-corrected" | "retry" | "hint" | "uncertain";

export type GateEvent =
  | {
      type: "reveal";
      location: string;
      ref: WordRef;
      spanStart: string;
      verseKey: string;
      hinted?: boolean;
    }
  | {
      type: "cursor";
      location: string;
      ref: WordRef;
    }
  | {
      type: "suspected";
      mistake: ActiveMistake;
    }
  | {
      type: "error";
      mistake: ActiveMistake;
    }
  | {
      type: "resolve";
      id: string;
      location: string;
      reason: GateResolveReason;
      severity?: MistakeSeverity;
    }
  | {
      type: "reset";
    };

export type RawPositionUpdate = {
  state: TrackerLockState;
  word: WordRef | null;
  spanStart: WordRef | null;
  per?: number;
  cost?: number;
  hold?: boolean;
  /** Pronunciation findings are resolved by the engine's acoustic recheck. */
  deferPronunciationResolution?: boolean;
  /** Engine emits explicit omission/skip checker updates; do not synthesize gap omissions. */
  skipGapDetection?: boolean;
  /** Verified same-page multi-word recovery may clear a stale skipped_passage block. */
  clearBlockedOnForwardRecovery?: boolean;
};

export type RawCheckerUpdate = {
  id: string;
  state: "suspected" | "confirmed" | "resolved" | "uncertain";
  errorClass: MistakeClass;
  location: WordRef;
  expected?: string;
  observed?: string;
  confidence: number;
  severity?: MistakeSeverity;
  detail?: MistakeDetail;
};

export type TrackerSessionOptions = {
  mode?: "free" | "passage";
  passage?: MemorizationPassage;
  pageBounds?: { first: WordRef; last: WordRef };
  tier?: ModelTierPreference;
  onProgress?: (progress: DownloadProgress) => void;
  signal?: AbortSignal;
  onLevel?: (db: number) => void;
};

export type TrackerSessionHandle = {
  stop: () => Promise<void>;
  dispose: () => void;
};

export type TrackerSessionEnd = {
  completed: boolean;
};

export type TrackerEngineCallbacks = {
  onStatus?: (status: EngineStatus) => void;
  onProgress?: (progress: DownloadProgress) => void;
  onModelReady?: (info: TrackerModelInfo) => void;
  onPosition: (update: RawPositionUpdate) => void;
  onChecker: (update: RawCheckerUpdate) => void;
  onError: (error: TrackerError) => void;
  onSessionEnded?: (result?: TrackerSessionEnd) => void;
  onEngineReady?: (client: unknown) => void;
  onSharingAvailable?: (client: unknown) => void;
};

export type RecitationTrackerEngine = {
  start: (
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ) => Promise<TrackerSessionHandle>;
  prewarm?: (tier?: ModelTierPreference) => Promise<void>;
  dispose: () => Promise<void>;
  setStrictness?: (level: MemorizationStrictness) => void;
  clearCache?: () => Promise<void>;
  getSharing?: () => Promise<unknown>;
};
