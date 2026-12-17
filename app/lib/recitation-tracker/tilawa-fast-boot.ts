import * as ort from "onnxruntime-web/all";
import {
  createEngine,
  DEFAULTS,
  fetchModel,
  loadReferenceIndex,
  memoryStorage,
  MODEL_REGISTRY,
  ModelBudgetError,
  ModelIntegrityError,
  ortBackend,
  REFERENCES,
  TilawaLoadError,
  withBase,
  type LoadProgress,
  type LoadedModel,
  type ModelStorage,
  type OrtModule,
  type PhraseAsset,
  type ReferenceAsset,
  type ReferenceAssetV3,
  type ReferenceFile,
  type ReferenceIndex,
  type Tilawa,
  type TilawaModelInfo,
  type TilawaOptions,
  type TilawaSession,
} from "@tilawa/core";
import { cacheStorage, startMicrophone } from "@tilawa/core/web";
import bundledPhrasesJson from "@tilawa/core/assets/phrases-v1.json";
import {
  readCachedReferenceIndex,
  writeCachedReferenceIndex,
} from "@/app/lib/recitation-tracker/reference-index-cache";
import { isAbortError } from "@/app/lib/recitation-tracker/tilawa-mappers";
import { resolveConcreteModelTier } from "@/app/lib/recitation-tracker/model-cache";

const BUNDLED_PHRASES = bundledPhrasesJson as PhraseAsset;
const DEFAULT_DEFERRED_REF_INDEX_WRITE_DELAY_MS = 2_500;

function abortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error && signal.reason.name === "AbortError") {
    return signal.reason;
  }
  return new DOMException("Aborted", "AbortError");
}

async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = new Uint8Array(await subtle.digest("SHA-256", copy));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function readBodyWithProgress(
  res: Response,
  total: number,
  onProgress: (loaded: number) => void,
): Promise<Uint8Array> {
  if (!res.body) {
    return new Uint8Array(await res.arrayBuffer());
  }
  const parts: Uint8Array[] = [];
  let loaded = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    if (loaded > total) {
      throw new ModelIntegrityError(
        `Download larger than the expected ${total} bytes`,
      );
    }
    onProgress(loaded);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function loadOrBuildReferenceIndex(args: {
  ref: ReferenceFile;
  assetBase: string;
  storage: ModelStorage;
  signal?: AbortSignal;
  onProgress: (loaded: number, total: number, fromCache: boolean) => void;
  onBuiltIndex?: (index: ReferenceIndex) => void;
}): Promise<ReferenceIndex> {
  const { ref, assetBase, storage, signal, onProgress, onBuiltIndex } = args;

  // Fast path: read the pre-built packed ReferenceIndex from IndexedDB so cold
  // launches skip TextDecoder + JSON.parse(8.5 MB) + 77k-word index construction.
  const prebuilt = await readCachedReferenceIndex(ref.path, ref.sha256);
  if (prebuilt) {
    onProgress(ref.bytes, ref.bytes, true);
    return prebuilt;
  }

  let bytes = await storage.get(ref.path);
  let fromCache = true;
  if (!bytes || bytes.length !== ref.bytes) {
    if (bytes) {
      await storage.delete(ref.path);
    }
    fromCache = false;
    const url = assetBase + ref.path;
    const res = await fetch(url, signal ? { signal } : undefined);
    if (!res.ok) {
      throw new Error(`${res.status} fetching ${url}`);
    }
    bytes = await readBodyWithProgress(res, ref.bytes, (n) =>
      onProgress(n, ref.bytes, false),
    );
    if (bytes.length !== ref.bytes) {
      throw new ModelIntegrityError(
        `Truncated ${ref.path}: ${bytes.length} of ${ref.bytes} bytes`,
      );
    }
    const digest = await sha256Hex(bytes);
    if (digest !== null && digest !== ref.sha256) {
      throw new ModelIntegrityError(`Checksum mismatch for ${ref.path}`);
    }
    await storage.put(ref.path, bytes);
  }

  onProgress(bytes.length, bytes.length, fromCache);
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as
    | ReferenceAsset
    | ReferenceAssetV3;
  const index = loadReferenceIndex(parsed);
  onBuiltIndex?.(index);
  return index;
}

export type FastTilawaOptions = TilawaOptions & {
  graphOptimizationLevel?: "disabled" | "basic" | "extended" | "all";
  /**
   * Delay (ms) before persisting a newly-built `ReferenceIndex` to IndexedDB so
   * packing ~77k words does not contend with ORT session init or first inference.
   */
  referenceIndexWriteDelayMs?: number;
};

/**
 * Fast pure-WASM `@tilawa/core` bootstrap built strictly from public
 * `@tilawa/core` exports (`fetchModel`, `ortBackend`, `createEngine`).
 *
 * Mirrors `@tilawa/core@2.0.1` (`createTilawaWith` / `fetchModel` v2 cache-key
 * format `${id}@${version}/${manifest.file}` and `REFERENCES[inventory]`).
 *
 * Cuts mobile cold-start latency vs default `createTilawa()` by:
 * 1. Reusing a pre-built packed `ReferenceIndex` from IndexedDB (`tilawa-ref-index-v1`),
 *    and deferring cache persistence on first build off the first-inference window.
 * 2. Reading already-cached model bytes directly via `storage.get(key)` (verified
 *    by exact byte length) to skip `fetchModel`'s `storage.keys()` budget scan.
 * 3. Using `graphOptimizationLevel: "basic"` (avoiding multi-second single-thread
 *    `"all"` graph re-optimization of already-quantized int8 Zipformer2 weights).
 * 4. Skipping `@tilawa/core/web`'s synthetic silent `warmup()` window (which
 *    existed only to detect WebGPU kernel failures, unused under pure `"wasm"`).
 */
export async function createFastTilawa(
  options: FastTilawaOptions = {},
): Promise<Tilawa> {
  const signal = options.signal;
  if (signal?.aborted) {
    throw abortError(signal);
  }

  const assetBase = (options.assetBase ?? DEFAULTS.assetBase).replace(
    /\/?$/,
    "/",
  );
  const registry = withBase(MODEL_REGISTRY, assetBase);
  const requestedTier = options.tier ?? DEFAULTS.tier;
  const tier = resolveConcreteModelTier(requestedTier);
  const storage: ModelStorage =
    options.storage ??
    (typeof caches !== "undefined"
      ? cacheStorage(DEFAULTS.cacheName)
      : memoryStorage());

  const emitProgress = (
    stage: LoadProgress["stage"],
    loaded: number,
    total: number,
    fromCache: boolean,
  ) => {
    options.onProgress?.({
      stage,
      loaded,
      total,
      fraction: total > 0 ? Math.min(1, loaded / total) : 1,
      fromCache,
    });
  };

  const expectedInventory =
    options.model?.manifest.inventory ??
    registry.tiers.find((t) => t.tier === tier)?.manifest.inventory;
  const refSpec =
    expectedInventory !== undefined ? REFERENCES[expectedInventory] : undefined;
  if (!refSpec) {
    throw new TilawaLoadError(
      "reference",
      new Error(`No reference for model inventory ${String(expectedInventory)}`),
    );
  }

  const tierSpec = registry.tiers.find((t) => t.tier === tier);
  const loadModelStage = async (): Promise<{
    model: LoadedModel;
    info: TilawaModelInfo;
  }> => {
    try {
      // Cache-hit fast path: skip fetchModel's storage.keys() budget scan when
      // the exact model key is already cached with the expected byte length.
      let fetched: Awaited<ReturnType<typeof fetchModel>> | null = null;
      if (tierSpec) {
        const key = `${tierSpec.id}@${tierSpec.version}/${tierSpec.manifest.file}`;
        const cachedBytes = await storage.get(key);
        if (cachedBytes && cachedBytes.length === tierSpec.bytes) {
          fetched = { tier: tierSpec, bytes: cachedBytes, fromCache: true };
        }
      }
      if (!fetched) {
        fetched = await fetchModel({
          tier,
          registry,
          storage,
          fetch: (url) => fetch(url, signal ? { signal } : undefined),
          onProgress: (n, total) => emitProgress("model", n, total, false),
        });
      }
      emitProgress(
        "model",
        fetched.bytes.length,
        fetched.bytes.length,
        fetched.fromCache,
      );
      emitProgress("warmup", 0, 1, fetched.fromCache);

      if (signal?.aborted) {
        throw abortError(signal);
      }

      const version = ort.env.versions?.web;
      const wasmPaths =
        options.wasmPaths ??
        (version ? `${assetBase}runtime/ort/${version}/` : undefined);
      if (wasmPaths) {
        ort.env.wasm.wasmPaths = wasmPaths;
      }
      ort.env.wasm.numThreads = globalThis.crossOriginIsolated
        ? (options.threads ?? 1)
        : 1;

      const backend = await ortBackend(
        ort as unknown as OrtModule,
        fetched.bytes,
        "onnxruntime-web/wasm",
        {
          executionProviders: ["wasm"],
          graphOptimizationLevel: options.graphOptimizationLevel ?? "basic",
        },
      );

      emitProgress("warmup", 1, 1, fetched.fromCache);
      const t = fetched.tier;
      return {
        model: {
          manifest: t.manifest,
          backend,
          supported: t.supported,
        },
        info: {
          id: t.id,
          version: t.version,
          sha256: t.sha256,
          tier: t.tier,
          backend: backend.name,
          fallbacks: [],
        },
      };
    } catch (err) {
      if (
        isAbortError(err) ||
        err instanceof ModelBudgetError ||
        err instanceof ModelIntegrityError ||
        err instanceof TilawaLoadError
      ) {
        throw err;
      }
      throw new TilawaLoadError("model", err);
    }
  };

  let builtReferenceToPersist: ReferenceIndex | null = null;

  const loadRefStage = async (): Promise<ReferenceIndex> => {
    try {
      if (options.reference) {
        return loadReferenceIndex(options.reference);
      }
      return await loadOrBuildReferenceIndex({
        ref: refSpec,
        assetBase,
        storage,
        signal,
        onProgress: (loaded, total, fromCache) =>
          emitProgress("reference", loaded, total, fromCache),
        onBuiltIndex: (index) => {
          builtReferenceToPersist = index;
        },
      });
    } catch (err) {
      if (
        isAbortError(err) ||
        err instanceof ModelBudgetError ||
        err instanceof ModelIntegrityError ||
        err instanceof TilawaLoadError
      ) {
        throw err;
      }
      throw new TilawaLoadError("reference", err);
    }
  };

  const [modelResult, refResult] = await Promise.allSettled([
    loadModelStage(),
    loadRefStage(),
  ]);

  const ownedBackend =
    modelResult.status === "fulfilled" ? modelResult.value.model.backend : null;

  const fail = async (err: unknown): Promise<never> => {
    await ownedBackend?.release().catch(() => {});
    throw err;
  };

  if (modelResult.status === "rejected") {
    return fail(modelResult.reason);
  }
  if (refResult.status === "rejected") {
    return fail(refResult.reason);
  }
  if (signal?.aborted) {
    return fail(abortError(signal));
  }

  const { model, info } = modelResult.value;
  const reference = refResult.value;

  let engine;
  try {
    engine = createEngine({
      reference,
      phrases: options.phrases ?? BUNDLED_PHRASES,
      model,
      recordEvidence: options.recordEvidence,
      info: {
        backend: info.backend,
        ...(info.tier && { tier: info.tier }),
        ...(info.version && { modelRelease: info.version }),
        ...(info.sha256 && { modelSha256: info.sha256 }),
      },
    });
  } catch (err) {
    return fail(new TilawaLoadError("reference", err));
  }

  const sessions = new Set<TilawaSession>();
  let disposed = false;

  // Defer persisting a freshly built ReferenceIndex past ORT session creation
  // and first-inference audio frames so packing ~77k words never steals CPU
  // right when "listening" starts.
  let deferredPersistTimer: ReturnType<typeof setTimeout> | null = null;
  if (builtReferenceToPersist) {
    const indexToPersist = builtReferenceToPersist;
    const delayMs =
      options.referenceIndexWriteDelayMs ??
      DEFAULT_DEFERRED_REF_INDEX_WRITE_DELAY_MS;
    deferredPersistTimer = setTimeout(() => {
      deferredPersistTimer = null;
      if (!disposed) {
        void writeCachedReferenceIndex(
          refSpec.path,
          refSpec.sha256,
          indexToPersist,
        );
      }
    }, delayMs);
  }

  const live = () => {
    if (disposed) {
      throw new Error("This Tilawa instance was disposed");
    }
  };

  const track = (s: TilawaSession): TilawaSession => {
    sessions.add(s);
    s.onEnded(() => sessions.delete(s));
    return s;
  };

  return {
    startFreeRecitation: (policy) => {
      live();
      return track(engine.startFreeRecitation(policy));
    },
    startMemorization: (passage, policy) => {
      live();
      return track(engine.startMemorization(passage, policy));
    },
    listen: (session, listenOpts) => startMicrophone(session, listenOpts),
    get capabilities() {
      return engine.capabilities;
    },
    model: info,
    async dispose() {
      if (disposed) return;
      disposed = true;
      if (deferredPersistTimer !== null) {
        clearTimeout(deferredPersistTimer);
        deferredPersistTimer = null;
      }
      for (const s of Array.from(sessions)) {
        s.dispose();
      }
      sessions.clear();
      await model.backend.release();
    },
  };
}
