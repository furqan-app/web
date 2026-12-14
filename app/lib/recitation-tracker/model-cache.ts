import {
  TILAWA_MODEL_CACHE_NAME,
  TILAWA_ORT_CACHE_NAME,
} from "@constants/offline";
import { clearCachedReferenceIndex } from "@/app/lib/recitation-tracker/reference-index-cache";
import type {
  ModelTierPreference,
  ResolvedModelTier,
} from "@/app/lib/recitation-tracker/types";

type NavigatorTierInfo = {
  userAgent?: string;
  maxTouchPoints?: number;
  deviceMemory?: number;
  userAgentData?: { mobile?: boolean };
};

/**
 * Matches `@tilawa/core`'s Apple mobile detection, including iPadOS which
 * reports a desktop Macintosh user agent with `maxTouchPoints > 1`.
 */
export function isAppleMobileDevice(
  nav: NavigatorTierInfo | undefined = typeof navigator !== "undefined"
    ? (navigator as NavigatorTierInfo)
    : undefined,
): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? "";
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)
  );
}

/**
 * Resolves `"auto"` tier selection identically to `@tilawa/core/web` so the
 * main thread can resolve iPadOS (`maxTouchPoints > 1`) before calling a Worker.
 */
export function resolveAutoModelTier(
  nav: NavigatorTierInfo | undefined = typeof navigator !== "undefined"
    ? (navigator as NavigatorTierInfo)
    : undefined,
): ResolvedModelTier {
  if (!nav) return "full";
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory < 4) {
    return "lite";
  }
  if (isAppleMobileDevice(nav)) {
    return "lite";
  }
  const mobile =
    nav.userAgentData?.mobile ??
    /Android|Mobile/i.test(nav.userAgent ?? "");
  return mobile ? "lite" : "full";
}

/** Resolves any `ModelTierPreference` to a concrete `"lite"` or `"full"` tier. */
export function resolveConcreteModelTier(
  preference: ModelTierPreference = "auto",
  nav?: NavigatorTierInfo,
): ResolvedModelTier {
  if (preference === "lite" || preference === "full") {
    return preference;
  }
  return resolveAutoModelTier(nav);
}

/** Returns the approximate download size in MB for a concrete model tier. */
export function getModelTierApproxSizeMb(tier: ResolvedModelTier): number {
  return tier === "full" ? 68 : 25;
}

function matchesTierModelKey(
  path: string,
  tier?: ModelTierPreference,
): boolean {
  const looksLikeModel = path.endsWith(".onnx") || path.includes("tilawa-v");
  if (!looksLikeModel) return false;
  if (!tier || tier === "auto") return true;
  return path.includes(`-${tier}-`) || path.includes(`/${tier}/`);
}

/**
 * Checks whether `@tilawa/core` has already stored both a quantized ONNX model
 * (optionally matching `tier`) and a phoneme reference index inside `tilawa-models`.
 */
export async function isTilawaModelCached(
  tier?: ModelTierPreference,
): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(TILAWA_MODEL_CACHE_NAME);
    const keys = await cache.keys();
    let hasModel = false;
    let hasReference = false;
    for (const req of keys) {
      const path = new URL(req.url).pathname;
      if (matchesTierModelKey(path, tier)) {
        hasModel = true;
      }
      if (path.includes("ref-")) {
        hasReference = true;
      }
    }
    return hasModel && hasReference;
  } catch {
    return false;
  }
}

/**
 * Checks whether the pinned ONNX Runtime Web WASM binary is already stored in
 * `tilawa-ort-v2`, ensuring intent pre-warming triggers zero network requests.
 */
export async function isTilawaOrtRuntimeCached(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(TILAWA_ORT_CACHE_NAME);
    const keys = await cache.keys();
    return keys.some((req) => new URL(req.url).pathname.endsWith(".wasm"));
  } catch {
    return false;
  }
}

/**
 * Clears cached `@tilawa/core` weights, phoneme reference, and pre-built
 * IndexedDB `ReferenceIndex`. Leaves the Service-Worker-managed ORT runtime
 * cache (`tilawa-ort-v2`) intact.
 */
export async function clearTilawaModelCache(): Promise<void> {
  await Promise.all([
    (async () => {
      if (typeof caches === "undefined") return;
      try {
        await caches.delete(TILAWA_MODEL_CACHE_NAME);
      } catch {
        // Ignore storage deletion failures on restricted origins.
      }
    })(),
    clearCachedReferenceIndex(),
  ]);
}
