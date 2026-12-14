import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isTilawaModelOrReferenceUrl,
  isTilawaOrtRuntimeUrl,
  normalizeTilawaAssetBase,
  TILAWA_MODEL_CACHE_NAME,
  TILAWA_ORT_CACHE_NAME,
} from "@constants/offline";
import {
  clearTilawaModelCache,
  getModelTierApproxSizeMb,
  isAppleMobileDevice,
  isTilawaModelCached,
  isTilawaOrtRuntimeCached,
  resolveAutoModelTier,
  resolveConcreteModelTier,
} from "./model-cache";

function mockCaches(urls: string[]) {
  const deletedNames: string[] = [];
  const open = vi.fn().mockResolvedValue({
    keys: vi.fn().mockResolvedValue(urls.map((url) => ({ url }))),
  });
  const del = vi.fn(async (name: string) => {
    deletedNames.push(name);
    return true;
  });

  vi.stubGlobal("caches", { open, delete: del });
  return { open, del, deletedNames };
}

describe("model-cache", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns false when Cache Storage is unavailable", async () => {
    vi.stubGlobal("caches", undefined);
    await expect(isTilawaModelCached()).resolves.toBe(false);
    await expect(clearTilawaModelCache()).resolves.toBeUndefined();
  });

  it("requires both a model and reference entry in tilawa-models", async () => {
    mockCaches(["https://tilawa.models/tilawa-v2-lite-c16-l128-int8/1/model.onnx"]);
    await expect(isTilawaModelCached()).resolves.toBe(false);

    mockCaches(["https://tilawa.models/reference/ref-v3.json"]);
    await expect(isTilawaModelCached()).resolves.toBe(false);

    mockCaches([
      "https://tilawa.models/models/tilawa-v2-lite-c16-l128-int8/1/model.onnx",
      "https://tilawa.models/reference/ref-v3.json",
    ]);
    await expect(isTilawaModelCached()).resolves.toBe(true);
  });

  it("checks tier specificity when lite or full is requested", async () => {
    mockCaches([
      "https://tilawa.models/models/tilawa-v2-lite-c16-l128-int8/1/model.onnx",
      "https://tilawa.models/reference/ref-v3.json",
    ]);

    await expect(isTilawaModelCached("lite")).resolves.toBe(true);
    await expect(isTilawaModelCached("full")).resolves.toBe(false);
    await expect(isTilawaModelCached("auto")).resolves.toBe(true);
  });

  it("returns false when caches.open rejects", async () => {
    vi.stubGlobal("caches", {
      open: vi.fn().mockRejectedValue(new Error("storage blocked")),
      delete: vi.fn().mockRejectedValue(new Error("storage blocked")),
    });

    await expect(isTilawaModelCached()).resolves.toBe(false);
    await expect(clearTilawaModelCache()).resolves.toBeUndefined();
  });

  it("clearTilawaModelCache deletes tilawa-models only and preserves tilawa-ort-v2", async () => {
    const { deletedNames } = mockCaches([]);
    await clearTilawaModelCache();
    expect(deletedNames).toEqual([TILAWA_MODEL_CACHE_NAME]);
    expect(deletedNames).not.toContain(TILAWA_ORT_CACHE_NAME);
  });

  it("resolves auto tier and Apple mobile devices accurately", () => {
    expect(isAppleMobileDevice({ userAgent: "Mozilla/5.0 (iPhone)" })).toBe(true);
    expect(
      isAppleMobileDevice({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isAppleMobileDevice({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
        maxTouchPoints: 0,
      }),
    ).toBe(false);

    expect(
      resolveAutoModelTier({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
        maxTouchPoints: 0,
        deviceMemory: 8,
      }),
    ).toBe("full");
    expect(
      resolveAutoModelTier({
        userAgent: "Mozilla/5.0 (Linux; Android 14)",
        deviceMemory: 8,
      }),
    ).toBe("lite");
    expect(
      resolveAutoModelTier({
        userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
        deviceMemory: 2,
      }),
    ).toBe("lite");

    expect(resolveConcreteModelTier("full", { userAgent: "iPhone" })).toBe("full");
    expect(resolveConcreteModelTier("lite", { userAgent: "Linux" })).toBe("lite");
    expect(getModelTierApproxSizeMb("lite")).toBe(25);
    expect(getModelTierApproxSizeMb("full")).toBe(68);
  });

  it("checks whether the ORT runtime wasm binary is cached in tilawa-ort-v2", async () => {
    expect(TILAWA_ORT_CACHE_NAME).toBe("tilawa-ort-v2");
    mockCaches(["https://furqan.athar-group.com/ort/1.30.0/ort-wasm-simd-threaded.mjs"]);
    await expect(isTilawaOrtRuntimeCached()).resolves.toBe(false);

    mockCaches([
      "https://furqan.athar-group.com/ort/1.30.0/ort-wasm-simd-threaded.wasm",
    ]);
    await expect(isTilawaOrtRuntimeCached()).resolves.toBe(true);

    vi.stubGlobal("caches", undefined);
    await expect(isTilawaOrtRuntimeCached()).resolves.toBe(false);
  });

  it("matches same-origin /ort/ runtime paths while rejecting cross-origin /ort/", () => {
    expect(
      isTilawaOrtRuntimeUrl(
        new URL("https://furqan.athar-group.com/ort/1.30.0/ort-wasm-simd-threaded.wasm"),
        undefined,
        true,
      ),
    ).toBe(true);
    expect(
      isTilawaOrtRuntimeUrl(
        new URL("https://evil.example.com/ort/1.30.0/ort-wasm-simd-threaded.wasm"),
        undefined,
        false,
      ),
    ).toBe(false);
  });

  it("normalizes mirror assetBase URLs and matches default, HF mirror, and HF CDN redirect routes", () => {
    expect(normalizeTilawaAssetBase("")).toBeUndefined();
    expect(normalizeTilawaAssetBase("http://evil.example.com/v2")).toBeUndefined();
    expect(
      normalizeTilawaAssetBase("https://huggingface.co/furqan/tilawa-v2/resolve/main/v2"),
    ).toBe("https://huggingface.co/furqan/tilawa-v2/resolve/main/v2/");

    const mirror = "https://huggingface.co/furqan/tilawa-v2/resolve/main/v2/";
    expect(
      isTilawaModelOrReferenceUrl(
        new URL("https://tilawa.dev/v2/models/tilawa-v2-lite-c16-l128-int8/1/model.onnx"),
        mirror,
      ),
    ).toBe(true);
    expect(
      isTilawaModelOrReferenceUrl(
        new URL(`${mirror}reference/ref-v3.json`),
        mirror,
      ),
    ).toBe(true);
    expect(
      isTilawaModelOrReferenceUrl(
        new URL("https://us.aws.cdn.hf.co/xet-bridge-us/abc/model.onnx"),
        mirror,
      ),
    ).toBe(true);
    expect(
      isTilawaOrtRuntimeUrl(
        new URL(`${mirror}runtime/ort/1.30.0/ort-wasm-simd-threaded.wasm`),
        mirror,
      ),
    ).toBe(true);
    expect(
      isTilawaOrtRuntimeUrl(
        new URL("https://example.com/v2/runtime/ort/1.30.0/ort.wasm"),
        mirror,
      ),
    ).toBe(false);
  });
});
