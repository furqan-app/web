import type {
  CheckerEvent,
  PositionEvent,
  SessionPolicy,
  Tilawa,
  TilawaOptions,
} from "@tilawa/core";
import {
  normalizeTilawaAssetBase,
  TILAWA_DEFAULT_ASSET_BASE,
  TILAWA_LOCAL_ORT_BASE_PATH,
  TILAWA_MIRROR_ASSET_BASE,
} from "@/app/constants/offline";
import type {
  RawCheckerUpdate,
  RawPositionUpdate,
  TrackerError,
  TrackerErrorCode,
} from "@/app/lib/recitation-tracker/types";

export const DEFAULT_SESSION_POLICY: SessionPolicy = {
  confirm: { after: "next-word" },
  countSelfCorrections: false,
  // Floor matches `strict` strictness (0.42) so RevealGate filters events
  // live across all 3 strictness levels without restarting the mic.
  minConfidence: 0.42,
};

export function createTrackedError(
  code: TrackerErrorCode,
  message: string,
): TrackerError {
  return { code, message };
}

function getErrorClassName(error: unknown): string {
  if (!(error instanceof Error)) return "";
  return error.constructor?.name ?? "";
}

/** Checks whether an error represents a user-triggered or signal-triggered abort. */
export function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError";
}

export function isSessionEndedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "SessionEndedError" ||
    getErrorClassName(error) === "SessionEndedError"
  );
}

export function mapUnknownError(error: unknown): TrackerError {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    typeof (error as TrackerError).code === "string" &&
    typeof (error as TrackerError).message === "string"
  ) {
    return error as TrackerError;
  }

  const errObj = error instanceof Error ? error : null;
  const name = errObj?.name ?? "";
  const ctorName = getErrorClassName(error);
  const message = errObj?.message ?? String(error);

  if (
    (name === "MicrophoneError" || ctorName === "MicrophoneError") &&
    "reason" in (errObj as object)
  ) {
    const reason = (errObj as { reason?: unknown }).reason;
    if (reason === "denied") return createTrackedError("mic-denied", message);
    if (reason === "insecure-context") {
      return createTrackedError("insecure-context", message);
    }
    return createTrackedError("mic-unavailable", message);
  }

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return createTrackedError("mic-denied", message);
  }

  if (name === "SecurityError") {
    const code: TrackerErrorCode =
      globalThis.isSecureContext === false ? "insecure-context" : "mic-denied";
    return createTrackedError(code, message);
  }

  if (
    name === "TilawaLoadError" ||
    ctorName === "TilawaLoadError" ||
    name === "ModelBudgetError" ||
    ctorName === "ModelBudgetError" ||
    name === "ModelIntegrityError" ||
    ctorName === "ModelIntegrityError"
  ) {
    const isOffline =
      typeof navigator !== "undefined" && navigator.onLine === false;
    return createTrackedError(
      isOffline ? "offline-model-missing" : "model-load-failed",
      message,
    );
  }

  return createTrackedError("inference-failed", message);
}

export function toRawPositionUpdate(event: PositionEvent): RawPositionUpdate {
  const best = event.observed[0];
  return {
    state: event.state,
    word: best ? best.word : null,
    spanStart: best ? best.span.start : null,
    per: best?.per,
    cost: best?.cost,
    hold: event.hold === "start",
  };
}

export function toRawCheckerUpdate(event: CheckerEvent): RawCheckerUpdate {
  return {
    id: event.id,
    state: event.state,
    errorClass: event.errorClass,
    location: event.location,
    expected: event.expected,
    observed: event.observed,
    confidence: event.confidence,
  };
}

function resolveDefaultWasmPaths(): string | undefined {
  if (
    typeof self !== "undefined" &&
    typeof self.location?.origin === "string" &&
    /^https?:\/\//.test(self.location.origin)
  ) {
    return new URL(TILAWA_LOCAL_ORT_BASE_PATH, self.location.origin).href;
  }
  return undefined;
}

/**
 * Initializes `@tilawa/core` against the configured mirror `assetBase` when set,
 * falling back transparently to `https://tilawa.dev/v2/` if the mirror fails
 * while online (never falling back on explicit `AbortError` cancellations).
 * Defaults `wasmPaths` to same-origin `/ort/1.30.0/` for the 14.2 MB pure-WASM
 * runtime (ADR 0080 Addendum 2).
 */
export async function createTilawaWithFallback<
  TOptions extends TilawaOptions & { wasmPaths?: string },
>(
  createTilawaFn: (options?: TOptions) => Promise<Tilawa>,
  options: TOptions,
  mirrorAssetBase: string | undefined = TILAWA_MIRROR_ASSET_BASE,
): Promise<Tilawa> {
  const defaultWasmPaths =
    options.wasmPaths === undefined ? resolveDefaultWasmPaths() : undefined;
  const baseOptions: TOptions =
    defaultWasmPaths !== undefined
      ? ({ ...options, wasmPaths: defaultWasmPaths } as TOptions)
      : options;

  const normalizedMirror = normalizeTilawaAssetBase(mirrorAssetBase);
  const effectiveMirror =
    normalizedMirror && normalizedMirror !== TILAWA_DEFAULT_ASSET_BASE
      ? normalizedMirror
      : undefined;

  if (!effectiveMirror || baseOptions.assetBase !== undefined) {
    return createTilawaFn(baseOptions);
  }

  try {
    return await createTilawaFn({
      ...baseOptions,
      assetBase: effectiveMirror,
    });
  } catch (err) {
    if (
      isAbortError(err) ||
      baseOptions.signal?.aborted ||
      (typeof navigator !== "undefined" && navigator.onLine === false)
    ) {
      throw err;
    }
    return createTilawaFn({
      ...baseOptions,
      assetBase: TILAWA_DEFAULT_ASSET_BASE,
    });
  }
}
