import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TILAWA_MODEL_CACHE_NAME,
  TILAWA_ORT_CACHE_NAME,
} from "@constants/offline";
import { clearTilawaModelCache, isTilawaModelCached } from "./model-cache";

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

  it("clearTilawaModelCache deletes tilawa-models only and preserves tilawa-ort-v1", async () => {
    const { deletedNames } = mockCaches([]);
    await clearTilawaModelCache();
    expect(deletedNames).toEqual([TILAWA_MODEL_CACHE_NAME]);
    expect(deletedNames).not.toContain(TILAWA_ORT_CACHE_NAME);
  });
});
