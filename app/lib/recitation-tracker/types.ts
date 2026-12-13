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
export function isMemorizationScope(value: unknown): value is MemorizationScope {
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
  | "idle"
  | "downloading"
  | "warming-up"
  | "listening"
  | "error";

export type TrackerLockState = "acquiring" | "locked" | "ambiguous" | "lost";

export type TrackerErrorCode =
  | "mic-denied"
  | "mic-unavailable"
  | "insecure-context"
  | "offline-model-missing"
  | "model-load-failed"
  | "inference-failed";

export type TrackerError = {
  code: TrackerErrorCode;
  message: string;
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
  | "wrong_word"
  | "omitted_word"
  | "added_word"
  | "skipped_passage";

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
  | "madd_natural";

export type MistakeClass = MemorizationErrorClass | PronunciationErrorClass;

export type ActiveMistake = {
  id: string;
  errorClass: MistakeClass;
  location: string;
  ref: WordRef;
  expected?: string;
  observed?: string;
  confidence: number;
};

export type GateResolveReason =
  | "self-corrected"
  | "retry"
  | "hint"
  | "uncertain";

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
};

export type RawCheckerUpdate = {
  id: string;
  state: "suspected" | "confirmed" | "resolved" | "uncertain";
  errorClass: MistakeClass;
  location: WordRef;
  expected?: string;
  observed?: string;
  confidence: number;
};

export type TrackerSessionOptions = {
  mode?: "free" | "passage";
  passage?: MemorizationPassage;
  tier?: ModelTierPreference;
  onProgress?: (progress: DownloadProgress) => void;
  signal?: AbortSignal;
  onLevel?: (db: number) => void;
};

export type TrackerSessionHandle = {
  stop: () => Promise<void>;
  dispose: () => void;
};

export type TrackerEngineCallbacks = {
  onStatus?: (status: EngineStatus) => void;
  onProgress?: (progress: DownloadProgress) => void;
  onModelReady?: (info: TrackerModelInfo) => void;
  onPosition: (update: RawPositionUpdate) => void;
  onChecker: (update: RawCheckerUpdate) => void;
  onError: (error: TrackerError) => void;
  onSessionEnded?: () => void;
};

export type RecitationTrackerEngine = {
  start: (
    options: TrackerSessionOptions,
    callbacks: TrackerEngineCallbacks,
  ) => Promise<TrackerSessionHandle>;
  prewarm?: (tier?: ModelTierPreference) => Promise<void>;
  dispose: () => Promise<void>;
};
