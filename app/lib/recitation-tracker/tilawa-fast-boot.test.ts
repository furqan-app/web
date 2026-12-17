import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ModelStorage,
  ReferenceAssetV3,
  ReferenceIndex,
} from "@tilawa/core";

const {
  mockFetchModel,
  mockOrtBackend,
  mockCreateEngine,
  mockReadCachedReferenceIndex,
  mockWriteCachedReferenceIndex,
  mockOrtEnv,
  mockRegistry,
  mockReferences,
  sampleRefBytes,
} = vi.hoisted(() => {
  const sampleAsset: ReferenceAssetV3 = {
    version: "ref-v3",
    profile: { rewaya: "hafs" },
    inventory: {
      id: "tilawa-atomic-v3",
      size: 6,
      compact_tokens: "|abcde",
    },
    ayahs: [
      {
        s: 1,
        a: 1,
        w: ["بِسْمِ"],
        p: "abcd",
        o: [0],
        iso: [["abcd"]],
        waqf: [["abc"]],
        wm: [0],
        we: "",
        aux: {
          gem: "0000",
          madd: "0000",
          tafkheem: "0000",
          ghunna: "0000",
          qalqalah: "0000",
        },
      },
    ],
  };
  const encodedRef = new TextEncoder().encode(JSON.stringify(sampleAsset));
  return {
    mockFetchModel: vi.fn(),
    mockOrtBackend: vi.fn(),
    mockCreateEngine: vi.fn(),
    mockReadCachedReferenceIndex: vi.fn(),
    mockWriteCachedReferenceIndex: vi.fn(),
    mockOrtEnv: {
      versions: { web: "1.30.0" },
      wasm: {
        wasmPaths: "" as string | Record<string, string>,
        numThreads: 1,
      },
    },
    mockRegistry: {
      tiers: [
        {
          id: "tilawa-v2-lite",
          version: "2.0.1",
          tier: "lite" as const,
          bytes: 64,
          sha256: "model-sha",
          base: "https://tilawa.dev/v2/models/lite/",
          supported: true,
          manifest: {
            file: "model.int8.onnx",
            inventory: "tilawa-atomic-v3",
            sampleRate: 16000,
          },
        },
      ],
    },
    mockReferences: {
      "tilawa-atomic-v3": {
        path: "reference/ref-v3.json",
        bytes: encodedRef.length,
        sha256: "ref-sha",
      },
    },
    sampleRefBytes: encodedRef,
  };
});

vi.mock("onnxruntime-web/all", () => ({
  env: mockOrtEnv,
}));

vi.mock("@tilawa/core", async () => {
  const actual = await vi.importActual<typeof import("@tilawa/core")>("@tilawa/core");
  return {
    ...actual,
    MODEL_REGISTRY: mockRegistry,
    REFERENCES: mockReferences,
    withBase: (reg: unknown) => reg,
    fetchModel: (...args: unknown[]) => mockFetchModel(...args),
    ortBackend: (...args: unknown[]) => mockOrtBackend(...args),
    createEngine: (...args: unknown[]) => mockCreateEngine(...args),
  };
});

vi.mock("@/app/lib/recitation-tracker/reference-index-cache", () => ({
  readCachedReferenceIndex: (...args: unknown[]) =>
    mockReadCachedReferenceIndex(...args),
  writeCachedReferenceIndex: (...args: unknown[]) =>
    mockWriteCachedReferenceIndex(...args),
}));

import { createFastTilawa } from "@/app/lib/recitation-tracker/tilawa-fast-boot";

function createFakeEngine() {
  const disposeSession = vi.fn();
  const makeSession = () => ({
    subscribe: vi.fn(() => () => {}),
    onEnded: vi.fn(() => () => {}),
    pushAudio: vi.fn().mockResolvedValue(undefined),
    end: vi.fn().mockResolvedValue(undefined),
    dispose: disposeSession,
  });
  return {
    capabilities: { mode: "free" },
    startFreeRecitation: vi.fn(makeSession),
    startMemorization: vi.fn(makeSession),
    disposeSession,
  };
}

describe("createFastTilawa", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockFetchModel.mockReset();
    mockOrtBackend.mockReset();
    mockCreateEngine.mockReset();
    mockReadCachedReferenceIndex.mockReset();
    mockWriteCachedReferenceIndex.mockReset();
    mockOrtEnv.wasm.wasmPaths = "";
    mockOrtEnv.wasm.numThreads = 1;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses direct storage.get cache-hit fast path (skipping storage.keys & fetchModel) and IndexedDB ReferenceIndex hit", async () => {
    const liteTier = mockRegistry.tiers[0];
    const expectedKey = `${liteTier.id}@${liteTier.version}/${liteTier.manifest.file}`;
    const fakeBytes = new Uint8Array(liteTier.bytes);
    const keysSpy = vi.fn().mockResolvedValue([expectedKey]);

    const storage: ModelStorage = {
      get: vi.fn(async (k: string) => (k === expectedKey ? fakeBytes : null)),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      keys: keysSpy,
    };

    const cachedIndex = { version: "ref-v3" } as unknown as ReferenceIndex;
    mockReadCachedReferenceIndex.mockResolvedValue(cachedIndex);

    const releaseBackend = vi.fn().mockResolvedValue(undefined);
    mockOrtBackend.mockResolvedValue({
      name: "onnxruntime-web/wasm",
      release: releaseBackend,
    });
    const fakeEngine = createFakeEngine();
    mockCreateEngine.mockReturnValue(fakeEngine);

    const tilawa = await createFastTilawa({
      tier: "lite",
      storage,
      wasmPaths: "https://furqan.athar-group.com/ort/1.30.0/",
    });

    expect(keysSpy).not.toHaveBeenCalled();
    expect(mockFetchModel).not.toHaveBeenCalled();
    expect(mockOrtEnv.wasm.wasmPaths).toBe(
      "https://furqan.athar-group.com/ort/1.30.0/",
    );
    expect(mockOrtBackend).toHaveBeenCalledTimes(1);
    expect(mockOrtBackend.mock.calls[0][1]).toBe(fakeBytes);
    expect(mockOrtBackend.mock.calls[0][2]).toBe("onnxruntime-web/wasm");
    expect(mockOrtBackend.mock.calls[0][3]).toMatchObject({
      executionProviders: ["wasm"],
      graphOptimizationLevel: "basic",
    });
    expect(mockCreateEngine).toHaveBeenCalledWith(
      expect.objectContaining({ reference: cachedIndex }),
    );
    expect(mockWriteCachedReferenceIndex).not.toHaveBeenCalled();

    await tilawa.dispose();
    expect(releaseBackend).toHaveBeenCalledTimes(1);
  });

  it("falls back to fetchModel on cache miss and defers ReferenceIndex persistence off the first-inference window", async () => {
    const liteTier = mockRegistry.tiers[0];
    const refSpec = mockReferences["tilawa-atomic-v3"];

    const storage: ModelStorage = {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      keys: vi.fn().mockResolvedValue([]),
    };

    mockFetchModel.mockResolvedValue({
      tier: liteTier,
      bytes: new Uint8Array(64),
      fromCache: false,
    });
    mockReadCachedReferenceIndex.mockResolvedValue(null);
    mockWriteCachedReferenceIndex.mockResolvedValue(undefined);

    const releaseBackend = vi.fn().mockResolvedValue(undefined);
    mockOrtBackend.mockResolvedValue({
      name: "onnxruntime-web/wasm",
      release: releaseBackend,
    });
    mockCreateEngine.mockReturnValue(createFakeEngine());

    vi.stubGlobal("crypto", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        body: null,
        arrayBuffer: async () => sampleRefBytes.buffer,
      }),
    );

    const tilawa = await createFastTilawa({
      tier: "lite",
      storage,
      referenceIndexWriteDelayMs: 2500,
    });

    expect(mockFetchModel).toHaveBeenCalledTimes(1);
    expect(mockWriteCachedReferenceIndex).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2500);
    expect(mockWriteCachedReferenceIndex).toHaveBeenCalledTimes(1);
    expect(mockWriteCachedReferenceIndex).toHaveBeenCalledWith(
      refSpec.path,
      refSpec.sha256,
      expect.anything(),
    );

    await tilawa.dispose();
  });

  it("cancels deferred ReferenceIndex write on dispose() and aborts cleanly when signal is already aborted", async () => {
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      createFastTilawa({ tier: "lite", signal: aborted.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(mockFetchModel).not.toHaveBeenCalled();

    const liteTier = mockRegistry.tiers[0];
    const refSpec = mockReferences["tilawa-atomic-v3"];

    const storage: ModelStorage = {
      get: vi.fn(async (k: string) => (k === refSpec.path ? sampleRefBytes : null)),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      keys: vi.fn().mockResolvedValue([]),
    };
    mockFetchModel.mockResolvedValue({
      tier: liteTier,
      bytes: new Uint8Array(64),
      fromCache: true,
    });
    mockReadCachedReferenceIndex.mockResolvedValue(null);
    mockOrtBackend.mockResolvedValue({
      name: "onnxruntime-web/wasm",
      release: vi.fn().mockResolvedValue(undefined),
    });
    mockCreateEngine.mockReturnValue(createFakeEngine());

    const tilawa = await createFastTilawa({
      tier: "lite",
      storage,
      referenceIndexWriteDelayMs: 2500,
    });
    await tilawa.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mockWriteCachedReferenceIndex).not.toHaveBeenCalled();
  });
});
