import { TILAWA_MODEL_CACHE_NAME } from "@constants/offline";
import type { ModelTierPreference } from "@/app/lib/recitation-tracker/types";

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
 * Clears cached `@tilawa/core` weights and phoneme reference from `tilawa-models`.
 * Leaves the Service-Worker-managed ORT runtime cache (`tilawa-ort-v1`) intact.
 */
export async function clearTilawaModelCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    await caches.delete(TILAWA_MODEL_CACHE_NAME);
  } catch {
    // Ignore storage deletion failures on restricted origins.
  }
}
