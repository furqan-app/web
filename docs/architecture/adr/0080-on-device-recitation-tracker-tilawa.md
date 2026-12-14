# ADR 0080: On-Device Offline Recitation Tracking via @tilawa/core

**Date:** 2026-12-02
**Status:** Accepted

## Context

Epic #225 requires real-time, word-by-word Quran recitation tracking and memorization error detection (`wrong_word`, `omitted_word`, `added_word`, `skipped_passage`) to drive the reader's Ayah Hiding ("إخفاء الآيات") mode. Furqan deploys on Hostinger Business shared hosting (no Docker, Python, or GPU workers), treats offline PWA reliability as a hard product requirement, and renders three mushaf editions (`1`, `2`, `19`) that share identical `surah:ayah:pos` word locations across all 77,430 words in `public/quran/words.json`.

## Options Considered

**Option A — Standalone Python FastAPI + Whisper WebSocket microservice (`#646`)**
Streams browser audio over WebSocket to `tarteel-ai/whisper-base-ar-quran` and aligns transcripts against `words.json`. Requires separate cloud hosting outside Hostinger, breaks offline usage completely, adds ongoing server cost/latency, and relies on chunked encoder-decoder transcription that can hallucinate expected words rather than flagging recitation errors.

**Option B — On-device streaming Zipformer2 + Phoneme CTC engine (`@tilawa/core`) behind a Furqan adapter**
Runs quantized ONNX phoneme-CTC models (`lite` ~25 MB / `full` ~68 MB, opt-in and cached in Cache Storage) directly in the browser via `onnxruntime-web`, wrapped behind an internal `RecitationTrackerEngine` interface (`app/lib/recitation-tracker/`).

## Decision

Adopt **Option B** — on-device offline recitation tracking via `@tilawa/core@2.0.1` and `onnxruntime-web@1.30.0` behind `RecitationTrackerEngine`, consolidating `#646` and `#647` into `#647`.

Load-bearing constraints:
- **Pin exact compatible package versions:** `@tilawa/core` `2.0.1` paired with `onnxruntime-web` `1.30.0`. `https://tilawa.dev/v2/runtime/ort/1.30.0/ort-wasm-simd-threaded.jsep.{wasm,mjs}` serves `1.30.0` (other versions 404 on that host).
- **Lazy load on user intent only (ADR 0049):** Load `@tilawa/core/web` via dynamic `import()` only when the user starts Memorization Mode. Zero initial bundle growth and zero mount-time network requests on any route.
- **Provider-agnostic adapter boundary:** Wrap `@tilawa/core` inside `app/lib/recitation-tracker/` (`RecitationTrackerEngine`) so a future optional online backend can be added without modifying `#648` or `#649`.
- **4-verse QDC word-location mapper:** Empirically, 6,232 of 6,236 verses in `@tilawa/core` `ref-v3.json` align 1-to-1 with Furqan's `public/quran/words.json` across all three mushaf editions (`1`, `2`, `19`). Only four verses diverge because QDC merges two words into one slot (`2:181` words `3`+`4`→`3` and `5..14`→`pos - 1`; `8:6` words `4`+`5`→`4` and `6..12`→`pos - 1`; `13:37` words `8`+`9`→`8` and `10..20`→`pos - 1`; `37:130` words `3`+`4`→`3`). Translate every engine `WordRef` through this pure mapper before emitting locations to the reader.
- **Service Worker (`app/sw.ts`) rules ahead of `...defaultCache`:** `defaultCache` intercepts cross-origin GETs with a 10s `NetworkFirst` rule (`cross-origin` cache). Register `NetworkOnly` for `tilawa.dev/v2/models/*` and `/v2/reference/*` (avoiding timeouts and duplicate storage alongside Tilawa's own `tilawa-models` Cache API store) and `CacheFirst` (`tilawa-ort-v1`) for `tilawa.dev/v2/runtime/ort/*` so offline launches succeed after first download. Keep `globPublicPatterns` in `next.config.mjs` strictly untouched.
- **Tarteel-style session default & strict Reveal Gate:** Default to `startFreeRecitation` with `confirm: { after: "next-word" }` and `countSelfCorrections: false` (supporting optional `passage` mode via `startMemorization`). A Furqan `RevealGate` state machine locks forward word-reveal progression at any confirmed mistake (`wrong_word`, `omitted_word`, `skipped_passage`, `added_word`) until self-corrected or bypassed via Hint.
- **Imperative DOM-ready event stream & mutual exclusion (ADR 0021):** High-frequency word reveal/error events emit via imperative listeners (`subscribe`), never per-word React state down `QuranSafha`/`QuranWord`. Low-frequency session/download status stays in hook state, and starting microphone tracking stops any active QDC playback in `RecitationContext`.
- **No COOP/COEP headers:** Keep cross-origin isolation off so Google OAuth and QDC audio remain unaffected; `@tilawa/core` safely falls back to single-threaded WASM SIMD.
- **Next.js 14 Webpack 5 JSON import-attribute shim:** `@tilawa/core@2.0.1` ships ES2025 `with { type: "json" }` import attributes in `dist/{registry,runtime/registry,tilawa}.js`, which Next.js 14's bundled `acorn` and SWC parsers reject. A scoped Webpack rule in `next.config.mjs` applies `scripts/webpack/strip-json-import-attrs.cjs` strictly to `@tilawa/core/dist/*.js` so Webpack 5 resolves the JSON imports natively.

## Consequences

- **+** Zero backend hosting cost on Hostinger Business shared hosting; full offline PWA parity once opt-in model bytes are cached.
- **+** Phoneme-level streaming avoids Whisper chunk hallucinations and detects missing/wrong/added/skipped words cleanly across all 3 mushaf editions.
- **-** Model scope is Hafs `ʿan ʿĀṣim` and primarily evaluated on adult voices; single-threaded WASM has higher latency on low-end mobile devices.
- **-** Requires `CC BY 4.0` attribution for `@tilawa/core` model weights in the UI/About surface (`#649`), and carries the minimal `strip-json-import-attrs.cjs` Webpack loader until Next.js upgrades past Webpack/acorn without JSON import-attribute support.

## Addendum: no background pre-warm on reader routes (#833)

The #825 performance pass added an idle background `prewarm()` that loaded the Tilawa ONNX model
and ORT WASM ~2.5 s after any reader visit whenever the model was cached (falling back to the
main thread if the Worker failed to boot), and re-armed after every session stop. On mobile
(installed PWA and Android Capacitor) this made page swipes visibly slow while the user was only
reading. Confirmed by A/B: deleting the cached model restored fast swipes.

**Decision (supersedes the idle pre-warm):** never warm the tracker in the background. Warm only
on explicit intent — `pointerdown` on the Memorize trigger, when the resolved tier's model and ORT
runtime are already cached, and in the Worker only (a Worker boot failure must not fall back to
main-thread loading from a pre-warm; the main-thread fallback stays reserved for `start()`).
`start()` still shares an in-flight pre-warm. The first Memorize tap after app launch pays the
cold warm-up again; every other #825 gain (Worker inference, far-page prefetch, quality-gated
reveal) is kept. This restores this ADR's original "lazy load on user intent only" rule.

## Addendum 2: 16 kHz single-pass capture & pure-WASM self-hosted ORT runtime (#843)

After #825 moved `@tilawa/core/web` into a dedicated Worker (`tilawa.worker.ts`), mobile word
tracking regressed on the 25 MB `lite` model because `mic-capture.ts` streamed native 48 kHz PCM
into `session.pushAudio(samples, 48000)`. Inside `@tilawa/core@2.0.1`, any `sampleRate !== 16000`
runs a 102-tap `Math.sin`/`Math.cos` windowed-sinc `Resampler` **twice** on the single WASM Worker
thread (`session.js` `tapIn` — discarded when no `onAudio` tap exists — and `runtime/listener.js`
`push`), burning ~64–72 ms/s on desktop (~200–320 ms/s on mobile) and backing up `session.js`'s
unbounded FIFO queue. Separately, aliasing `onnxruntime-web/all` to `ort.all.min.js` (819 KB JS)
forced cold starts to fetch and compile the 28.3 MB WebGPU/JSEP binary
(`ort-wasm-simd-threaded.jsep.wasm`) even though `@tilawa/core/web` hardcodes `providers: ["wasm"]`.

**Decision:**
- **16 kHz boundary at Worker ingress:** `acquirePreparedMicrophoneSync` requests
  `new AudioContext({ sampleRate: 16000 })` (falling back to default constructor options if
  rejected). Whenever `ctx.sampleRate !== 16000`, `mic-capture.ts` downsamples **once** through a
  precomputed-kernel FIR/polyphase resampler (zero per-sample trig; ~58× faster than the double
  sinc pass) before emitting `~16 ms` chunks (`sampleRate: 16000`) to `tilawa.worker.ts`, so both
  internal `@tilawa/core` resamplers are bypassed. `tilawa.worker.ts` coalesces pending audio chunks
  while an inference step is in flight.
- **Pure-WASM ORT runtime served same-origin (`/ort/1.30.0/`):** Alias `onnxruntime-web/all` to
  `dist/ort.wasm.min.js` (49 KB JS, zero `import.meta`) and default `wasmPaths` to same-origin
  `/ort/1.30.0/` loading `ort-wasm-simd-threaded.{wasm,mjs}` (14.2 MB — half the JSEP binary),
  while `isTilawaOrtRuntimeUrl` keeps legacy/mirror `runtime/ort/` matching for backwards
  compatibility. A build-time script (`scripts/copy-ort-wasm.mjs`, gitignored output under
  `public/ort/1.30.0/`, excluded from `globPublicPatterns`) copies those two pinned files from
  `node_modules/onnxruntime-web/dist/`. Bump `TILAWA_ORT_CACHE_VERSION` from `1` to `2`
  (`tilawa-ort-v2`, `CacheFirst` in `app/sw.ts`) so the old 28.3 MB JSEP cache is purged on SW
  activation; `tilawa.dev` remains untouched for model/reference downloads (`tilawa-models`).
- **No background pre-warm restored:** Cold-start wins come strictly from the half-size pure-WASM
  runtime, eliminating serial startup stalls (synchronous `pointerdown` intent warm when local
  cache state is already known, skipping redundant Worker/budget Cache API enumerations on cache
  hits, parallel mic/AudioWorklet init with deferred audio-graph connection until Worker ready),
  and a fast pure-WASM bootstrap (`tilawa-fast-boot.ts` using `@tilawa/core` public `fetchModel`,
  `ortBackend`, `createEngine`): (a) caches the pre-built packed `ReferenceIndex` (`PackedGramMap`
  + `Int32Array` words, keyed by `ref.sha256`) in IndexedDB (`tilawa-ref-index-v1`, cleared by
  `clearTilawaModelCache()`, persisted off the first-inference window) so repeat cold launches skip
  `TextDecoder` + `JSON.parse(8.5 MB)` + 77k-word index construction; (b) reads already-cached
  model bytes directly via `storage.get(key)` (byte-length verified) to skip `fetchModel`'s
  `storage.keys()` budget scan; (c) passes `graphOptimizationLevel: "basic"` to `ortBackend` to
  avoid multi-second single-thread `"all"` re-optimization of already-quantized int8 Zipformer2
  weights; and (d) skips `@tilawa/core/web`'s synthetic silent `warmup()` window (which only
  existed to detect WebGPU kernel failures, unused under pure `"wasm"`). Swipe smoothness remains
  non-negotiable.
