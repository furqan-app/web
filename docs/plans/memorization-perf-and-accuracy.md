---
title: Memorization Performance, Worker Offloading, Fast Far-Page Follow & Full Model Option
type: bug
date: 2026-12-14
status: implemented
area: recitation
adr: [0080]
issue: 843
---

# Memorization Performance, Worker Offloading, Fast Far-Page Follow & Full Model Option

## Summary
Improve responsiveness, mobile word-tracking speed, cold-start warmup latency, far-page jump speed, and error-detection accuracy for on-device Voice Memorization Mode without sacrificing offline reliability, reader page-swipe smoothness, or introducing an ONNX Native Capacitor plugin. This replaces strict 1-word-behind staging with a quality-gated immediate reveal (with a clean-cost floor on rising-delta staging), offloads `@tilawa/core` + `onnxruntime-web` execution into a dedicated Web Worker fed by a 16 kHz ~16 ms single-pass audio boundary with Worker-side chunk coalescing, serves the half-size 14.2 MB pure-WASM ORT runtime same-origin at `/ort/1.30.0/` (`tilawa-ort-v3`) via `app/ort/[...path]/route.ts` from gitignored `.ort-runtime/1.30.0/` with explicit MIME headers (`text/javascript; charset=utf-8` / `application/wasm`) and `ort.wasm.min.js`, boots the Worker through `createFastTilawa` (pre-built IndexedDB `ReferenceIndex`, direct `storage.get` cache-hit fast path, `graphOptimizationLevel: "basic"`, no WebGPU `warmup()`), eliminates serial startup stalls (synchronous `pointerdown` intent warm when local cache state is known, parallel mic/AudioWorklet init with deferred audio-graph connection), caches active-panel word bounds and batches multi-word DOM selectors on the main thread, adds speculative far-page JSON/font prefetching plus immediate first-lock jumps, and exposes page-scoped memorization (`startMemorization`) alongside a `68 MB` (`full`) model tier option in Settings.

## Root Cause / Approach
1. **Delayed current-word reveal & over-sensitive rising-edge staging**: `MemorizationContext` previously passed `confirmWordBeforeReveal: true` with a `650ms` pause flush, holding every clean word back until the next word started or speech paused; `dom-controller.ts` ran up to 6 separate `querySelectorAll` calls per 2–5 word reveal; `getActivePanelWordBounds()` ran forced synchronous layout (`getClientRects()`) on every position update; and `RevealGate`'s initial `quality-gated` rising-delta check (`cost - prevCost >= 0.05`) had no minimum cost floor, staging clean low-cost bumps (`0.04 -> 0.09` on `easy`).
   - **Approach**: Use `revealStrategy: "quality-gated"` in `RevealGate` with `risingCostFloor = profile.maxImmediateRevealCost * 0.6` (clean words reveal immediately; high-`per`, high-`cost`, rising-`cost` at/above floor, `hold`, or `suspected` words stage up to `450ms`), cache active-panel word bounds with `MutationObserver` + `resize` invalidation, batch multi-word same-ayah reveals into a single live comma-separated `querySelectorAll` call (ADR 0021), and keep `75ms` transitions.
2. **Mobile word-tracking lag from double Worker-thread resampling**: Passing 48 kHz / 44.1 kHz PCM into `activeSession.pushAudio(samples, sampleRate)` triggered TWO 102-tap `Math.sin`/`Math.cos` windowed-sinc `Resampler` passes inside `@tilawa/core@2.0.1` on the single WASM Worker thread (`session.js:tapIn` discarded + `runtime/listener.js:push`), burning ~200–320 ms/s on mobile and backing up `session.js`'s unbounded FIFO queue, compounded by `40ms` worklet batching and uncoalesced per-chunk `pushAudio` calls.
   - **Approach**: Request `new AudioContext({ sampleRate: 16000, latencyHint: "interactive" })` (with graceful fallbacks), lower worklet batching to `~16ms`, downsample once via a precomputed-kernel FIR/polyphase resampler (`resampler.ts`, ~58× faster than the double sinc pass) whenever hardware rate differs from `16000` Hz, and coalesce queued audio chunks in `tilawa.worker.ts` (with a per-drain token guard across session transitions) while `pushAudio` is in flight.
3. **Cold-start warmup latency (JSEP binary, serial stalls, and repeated 8.5 MB index rebuilds)**: Aliasing `onnxruntime-web/all` to `ort.all.min.js` (819 KB) fetched and compiled the 28.3 MB WebGPU/JSEP binary (`ort-wasm-simd-threaded.jsep.wasm`) despite hardcoded `providers: ["wasm"]`; `createTilawa()` ran `TextDecoder` + `JSON.parse(8.5 MB)` + 77k-word index construction, `storage.keys()` budget scans, `"all"` ORT graph optimization, and a synthetic WebGPU `warmup()` window on every cold start; and `pointerdown` prewarm, Cache API checks, and mic/AudioWorklet setup ran serially.
   - **Approach**:
     - Alias `onnxruntime-web/all` → `dist/ort.wasm.min.js` (49 KB, zero `import.meta`), copy `ort-wasm-simd-threaded.{wasm,mjs}` (14.2 MB) at build/install time via `scripts/copy-ort-wasm.mjs` into gitignored `.ort-runtime/1.30.0/` (outside `public/` so Hostinger's static layer cannot intercept and serve them as `text/plain`, removing any stale `public/ort/` copy), serve them via `app/ort/[...path]/route.ts` (`runtime = "nodejs"`, `dynamic = "force-dynamic"`, strict version + filename allowlist, `node_modules/onnxruntime-web/dist/` version-checked fallback, explicit `text/javascript; charset=utf-8` / `application/wasm` MIME types, `Cache-Control: public, max-age=31536000, immutable` on `200`, `no-store` on `404`, `X-Content-Type-Options: nosniff`, `GET` + `HEAD`, excluded in `middleware.ts`, untouched `globPublicPatterns`), and bump `TILAWA_ORT_CACHE_VERSION` to `3` (`tilawa-ort-v3`, `CacheFirst` in `app/sw.ts`, automatically pruning poisoned `tilawa-ort-v2`).
     - Boot `tilawa.worker.ts` via `createFastTilawa` (`tilawa-fast-boot.ts`, built strictly from public `@tilawa/core` exports): reuses a pre-built packed `ReferenceIndex` (`PackedGramMap` + `Int32Array` words, SHA-256 + schema-version validated) from IndexedDB (`tilawa-ref-index-v1`, persisted after a 2.5s delay off the first-inference window and cleared by `clearTilawaModelCache()`), reads already-cached models directly via `storage.get(key)` (length-verified) to skip `fetchModel`'s `storage.keys()` budget scan, passes `graphOptimizationLevel: "basic"` to `ortBackend`, and skips the WebGPU `warmup()` window.
     - Keep pre-warm strictly on explicit intent (`pointerdown` on `.fq-memorization-trigger`, Worker-only, synchronous when local model + ORT cache state is already known, skipped for `"full"` on Apple mobile, never in the background on reader routes per #833). Overlap Worker spawn with `checkModelCached(tier)`, forward `cached` to skip the Worker's duplicate cache scan, and run `startBatchedMicCapture` (`startPaused: true`, deferring `source.connect()` until unpaused) in parallel with Worker `"start"` (handling `workerBootFailed` cleanly without handing a released mic to main-thread fallback).
4. **Slow far-page navigation**: `trackedPage` only updated on `reveal` and `ReaderPager` only prefetched `±1` neighbors.
   - **Approach**: Surface `prefetchPage` during `acquiring`/`ambiguous`/`locked` to speculatively warm far-page JSON + fonts via `MemorizationFollow.onPrefetch`, and emit `trackedPage` immediately on the initial unanchored `locked` position.
5. **Weak error detection**: Sessions always ran `startFreeRecitation` even when reciting the open page, and mobile devices were forced onto the `25 MB` `lite` model.
   - **Approach**: Add a persisted Tracking Scope (`"free"` vs `"page"` using `startMemorization` on single-surah pages with safe fallback to `"free"` on multi-surah pages) and a persisted Model Quality setting (`"auto"` / `"lite"` 25 MB / `"full"` 68 MB) with dynamic size disclosure in Settings and `MemorizationConsentDialog`.

## Decision Tree / Algorithm
See [ADR 0080](../architecture/adr/0080-on-device-recitation-tracker-tilawa.md) (and Addenda 1 & 2) for architectural invariants; operational branching below:

- **Audio Capture & 16 kHz Boundary (`mic-capture.ts`, `resampler.ts`, `tilawa.worker.ts`)**:
  - `acquirePreparedMicrophoneSync` requests `new AudioContext({ sampleRate: 16000, latencyHint: "interactive" })`, falling back to `{ sampleRate: 16000 }` and then `new AudioContext()`.
  - Worklet batch target: `~16 ms` (`Math.max(128, Math.round(sampleRate * 0.016))`).
  - When `startPaused: true`, `startBatchedMicCapture` prepares `getUserMedia` + `AudioWorklet.addModule` + nodes in parallel with Worker warmup but defers `source.connect(tap) -> mute -> destination` until `setPaused(false)` so the audio render thread does not steal startup CPU.
  - On each worklet chunk: if `ctx.sampleRate === 16000`, emit `(chunk, 16000)` directly; otherwise downsample once via `FastAudioResampler` (31-tap symmetric FIR for integer ratios like `48000 -> 16000`; 64-phase × 31-tap polyphase table for non-integer ratios like `44100 -> 16000`) and emit `(pcm16k, 16000)`.
  - `tilawa.worker.ts` buffers incoming 16 kHz chunks into `pendingAudio` while `pushAudio` is draining, concatenates queued chunks into one `Float32Array` per drain step, and guards `activeDrainToken` across session transitions so a retiring session's `finally` never clears or stalls a new session's drain.
- **Fast Pure-WASM Worker Bootstrap (`tilawa-fast-boot.ts`, `reference-index-cache.ts`, `tilawa-mappers.ts`)**:
  - `createTilawaWithFallback` defaults `wasmPaths` to same-origin `/ort/1.30.0/` in HTTP(S) browser/Worker contexts and preserves it across mirror → `tilawa.dev` fallback.
  - `loadModelStage` checks `storage.get("${id}@${version}/${file}")` first; on exact byte-length match it skips `fetchModel()` and its `storage.keys()` budget scan; on miss/truncation it delegates to `fetchModel()`.
  - `loadRefStage` checks IndexedDB `tilawa-ref-index-v1` (`ref.path` + `ref.sha256` + `schemaVersion`); on hit it unpacks `PackedGramMap` + `words` directly; on miss it builds via `loadReferenceIndex()` and defers `writeCachedReferenceIndex()` by `2500 ms` (cancelled on `dispose()`).
  - Initializes `ortBackend` with `executionProviders: ["wasm"]` and `graphOptimizationLevel: "basic"`, skipping the synthetic WebGPU `warmup()` window.
- **Quality-Gated Reveal (`RevealGate`, `revealStrategy: "quality-gated"`)**:
  - If `hold === true` or `hasSuspectedAtOrBefore(best)` or `isAcousticSpike`: block/stage as before.
  - Else evaluate quality against active `StrictnessProfile`:
    - `risingCostFloor = profile.maxImmediateRevealCost * 0.6` (`0.192` easy, `0.156` medium, `0.132` strict).
    - `perSuspicious = update.per !== undefined && update.per > 0.25`
    - `costSuspicious = update.cost !== undefined && (update.cost > profile.maxImmediateRevealCost || (prevCost !== null && update.cost >= risingCostFloor && update.cost - prevCost >= 0.05))`
  - If `!perSuspicious && !costSuspicious`: `commitReveal(best, spanStart)` immediately.
  - Else: stage into `pendingReveal` and reveal only when the next clean word arrives or `flushPendingReveal()` runs after `450ms` without a `suspected` error.
- **Main-Thread Bounds Cache & Batched DOM Sync (`MemorizationContext.tsx`, `dom-controller.ts`)**:
  - Cache active-panel `{ first, last }` bounds while `status === "listening"`, invalidated on `.fq-reader-pager-strip`/`document.body` `childList` mutations, `status`/`trackedPage` changes, and `window resize`.
  - Combine multi-word same-ayah reveals (2–5 words + `prevCurrent`) into one live comma-separated `root.querySelectorAll(...)` call (preserving ADR 0021).
- **Intent Pre-Warming (`MemorizationContext.prewarmOnIntent`, wired to `onPointerDown` of `.fq-memorization-trigger`)**:
  - Runs only if `isModelCached && status === "idle"`; skips if `isAppleMobileDevice() && resolvedModelTier === "full"`.
  - Tracks `isOrtRuntimeCachedRef` locally while idle (strictly local Cache API check, zero network): when `isModelCached` and (no SW controller or `isOrtRuntimeCachedRef.current === true`), calls `prewarm(modelTier)` synchronously on `pointerdown`; falls back to the async check + `statusRef.current !== "idle"` guard only when `isOrtRuntimeCachedRef` is still unknown.

  | Situation | Behaviour |
  |---|---|
  | User is only reading (any reader route, any cache state) | No Tilawa load at all |
  | `pointerdown` on the Memorize trigger, model + ORT cached, tier allowed (not `"full"` on Apple mobile) | Start `prewarm` **in the Worker only** (synchronously when local cache state is already known) |
  | Same, but the Worker failed / cannot boot | Do nothing on pointerdown; `start()` handles the main-thread fallback |
  | `pointerdown` then no `click` (pointer cancelled, e.g. a swipe started on the trigger) | Pre-warm may continue in the Worker — off the main thread, harmless; no retry loop |
  | Model or ORT runtime not cached | No pre-warm; tap opens the consent dialog or surfaces load progress/error |
  | `click` → `requestStart` while a pre-warm is in flight | `start()` reuses the in-flight pre-warm (existing dedupe) |
  | Session started while the intent's async cache check was pending | No pre-warm |
  | Session stops | Worker/model stays warm in memory for instant repeat starts; nothing re-arms idle pre-warm |
- **Tracking Scope (`start`)**:
  - `scope === "free"` → `{ mode: "free", tier: modelTier }`.
  - `scope === "page"` → read `getActivePanelWordBounds()`. If `bounds && bounds.first.surah === bounds.last.surah` → `{ mode: "passage", passage: { surah, fromAyah, toAyah }, tier: modelTier }`; else fallback to `{ mode: "free", tier: modelTier }`.
- **Sharp Acoustic Spikes & Rewind-Gated Resolve (`RevealGate`)**:
  - On `"strict"`, a sharp jump from a clean baseline (`cost >= 0.20`, `delta >= 0.16`) flags a `wrong_word` on the immediately preceding word (including across ayah/surah boundaries when `best.word === 1`), matching `@tilawa/core`'s alignment-anchor scoring delay.
  - Marked word errors persist across forward continuation and distant repeated-clause jumps (`> 2` words ahead); clearing via `reason: "retry"` requires in-place recovery, an immediate backstep (`<= 2` words), forward arrival onto an `omitted_word`, or a genuine backward rewind (`best < prevPos`) followed by a local pass across the marked word.

## Verified Test Cases
- Clean locked word under `quality-gated` (`cost: 0.12`, `per: 0`) and clean low-cost fluctuation on `easy` (`0.04 -> 0.09`, below `0.192` floor) reveal immediately without awaiting next word.
- High-cost (`cost: 0.35`), rising-cost at/above floor (`0.12 -> 0.19` on `medium`, `0.15 -> 0.25` on `easy`), or high-`per` (`0.30`) locked word under `quality-gated` stays staged in `pendingReveal` until next clean word or `450ms` pause flush (`confirm-all` also flushes on pause).
- Rewind-gated resolve keeps a red word marked on forward continuation, duplicate-frame flicker, and distant repeated-clause jumps (`4:79:12 -> 4:79:6`), while resolving on genuine local rewind or forward arrival onto an `omitted_word`.
- Sharp acoustic jump (`0 -> 0.219`) on `"strict"` marks the preceding word (`4:78:11`, and across ayah boundaries `4:79:18 -> 4:80:1`) without flagging decaying tails.
- Single-surah page under `scope: "page"` starts with `mode: "passage"` and exact `{ surah, fromAyah, toAyah }`; multi-surah page safely falls back to `mode: "free"`.
- Switching `modelTier` from `"auto"`/`"lite"` to `"full"` re-checks `isTilawaModelCached("full")` and updates consent dialog size to `68 MB`; speculative `prefetchPage` debounces, dedupes, and suppresses visible-page prefetches without leaking `acquiring`/`ambiguous` candidates into `trackedPage`.
- Mobile 16 kHz boundary (`resampler.test.ts`, `mic-capture.test.ts`): `acquirePreparedMicrophoneSync` requests `{ sampleRate: 16000, latencyHint: "interactive" }` with fallbacks; 48 kHz and 44.1 kHz hardware audio downsamples once to 16 kHz; `startPaused: true` defers `source.connect()` until `setPaused(false)` and `detach()` preserves `MediaStream`/`AudioContext` for fallback handoff.
- Worker coalescing & cross-session safety (`tilawa.worker.test.ts`): chunks arriving while `pushAudio` is in flight coalesce into one batch; a new session's queued audio drains immediately when a prior session's in-flight drain finishes or errors; `req.cached` skips duplicate `isTilawaModelCached()`.
- Fast pure-WASM bootstrap & IndexedDB index (`tilawa-fast-boot.test.ts`, `reference-index-cache.test.ts`): direct `storage.get` cache-hit path skips `storage.keys()` and `fetchModel()`, passes `graphOptimizationLevel: "basic"` and same-origin `wasmPaths`, reuses IndexedDB `PackedGramMap` (`sha256` + `schemaVersion` validated), and defers IndexedDB persistence off the first-inference window (cancelling on `dispose()`).
- Worker lifecycle & fallback (`tilawa-adapter.test.ts`): `prewarm` and `start` deduplicate; warm Worker is reused across `stop()` → `start()`; mirror fallback preserves same-origin `/ort/1.30.0/` `wasmPaths`; Worker boot failure does not pass an already-released mic to main-thread fallback if parallel capture also failed; `prewarm` never runs on the main thread.
- Cached active-panel word bounds invalidate on DOM panel mutation or `resize`; `dom-controller.ts` batches multi-word same-ayah reveals into a single live `querySelectorAll`.
- Model cached, تسميع idle, swipe 20+ pages: no Tilawa/ORT requests, no Worker `prewarm` message; tapping Memorize fires synchronous `prewarm` on `pointerdown` when cached and loads the 14.2 MB pure-WASM binary from `tilawa-ort-v3`; offline tap with uncached ORT runtime does not trigger background prewarm.
- Route handler (`app/ort/[...path]/route.test.ts`): valid `.mjs` returns `200` + `text/javascript; charset=utf-8` + `immutable`; valid `.wasm` returns `200` + `application/wasm` + `immutable`; `HEAD` returns identical headers with empty body; traversal/unknown filename/wrong segment count returns `404` + `no-store` without filesystem access; version-checked fallback to `node_modules/onnxruntime-web/dist/` works when `.ort-runtime` is absent.

## Files to Change
- `scripts/copy-ort-wasm.mjs` — idempotent build-time copier for `ort-wasm-simd-threaded.{wasm,mjs}` → `.ort-runtime/1.30.0/` (and cleans stale `public/ort/`)
- `app/ort/[...path]/route.ts` & `app/ort/[...path]/route.test.ts` — Node.js route handler serving `/ort/1.30.0/ort-wasm-simd-threaded.{mjs,wasm}` with explicit MIME & cache headers plus unit tests
- `.gitignore` — ignore `/public/ort/` and `/.ort-runtime/`
- `package.json` — invoke `scripts/copy-ort-wasm.mjs` in `postinstall`, `predev`, `prebuild`, `build:local`, `e2e:build`
- `middleware.ts` — exclude `ort/*` from `intl-middleware` matcher so `/ort/1.30.0/*` reaches the route handler directly
- `next.config.mjs` — alias `onnxruntime-web/all` → `dist/ort.wasm.min.js`, leave `globPublicPatterns` untouched (headers for `/ort/*` owned exclusively by `app/ort/[...path]/route.ts`)
- `app/constants/offline.ts` — bump `TILAWA_ORT_CACHE_VERSION` to `3` (`tilawa-ort-v3`), add `TILAWA_LOCAL_ORT_BASE_PATH = "/ort/1.30.0/"`, match same-origin `/ort/` in `isTilawaOrtRuntimeUrl`
- `app/sw.ts` — pass `sameOrigin` to `isTilawaOrtRuntimeUrl` for `CacheFirst` `tilawa-ort-v3` (pruning `tilawa-ort-v1` / `tilawa-ort-v2` on activate)
- `app/lib/recitation-tracker/types.ts` — types/constants (`RevealStrategy`, `MemorizationScope`, `ResolvedModelTier`, `MODEL_TIER_ORDER`, `prewarm`)
- `app/lib/recitation-tracker/resampler.ts` — precomputed-kernel FIR + polyphase 16 kHz resampler
- `app/lib/recitation-tracker/reference-index-cache.ts` — IndexedDB pre-built packed `ReferenceIndex` cache (`PackedGramMap`, `Int32Array` words, SHA-256 + schema-version validated)
- `app/lib/recitation-tracker/tilawa-fast-boot.ts` — pure-WASM `@tilawa/core` bootstrap (`createFastTilawa`)
- `app/lib/recitation-tracker/model-cache.ts` — device tier resolution, `isAppleMobileDevice`, `getModelTierApproxSizeMb`, `isTilawaOrtRuntimeCached`, and IndexedDB cleanup in `clearTilawaModelCache()`
- `app/lib/recitation-tracker/gate.ts` — `revealStrategy: "quality-gated"`, `maxImmediateRevealCost`, and `risingCostFloor` (`0.6 × maxImmediateRevealCost`)
- `app/lib/recitation-tracker/dom-controller.ts` — batched same-ayah live `querySelectorAll` sync
- `app/lib/recitation-tracker/tilawa-worker-protocol.ts` — typed Worker message protocol (including `cached?: boolean` on `"start"`)
- `app/lib/recitation-tracker/tilawa-mappers.ts` — default same-origin `/ort/1.30.0/` `wasmPaths` in `createTilawaWithFallback`
- `app/lib/recitation-tracker/tilawa.worker.ts` — dedicated Worker booting via `createFastTilawa`, coalescing queued audio with per-drain token guard, skipping duplicate cache scan when `req.cached` is passed
- `app/lib/recitation-tracker/mic-capture.ts` — 16 kHz `interactive` `AudioContext` with fallback, ~16 ms `AudioWorklet` batching, single-pass `FastAudioResampler`, `startPaused`/`setPaused` (deferred graph connect), `detach()`
- `app/lib/recitation-tracker/tilawa-adapter.ts` — Worker engine + Worker-only `prewarm` + parallel mic init + safe `workerBootFailed` fallback
- `app/lib/recitation-tracker/index.ts` — export additions
- `app/hooks/use-recitation-tracker.ts` — `revealStrategy`, `prefetchPage`, immediate initial-lock `trackedPage`, `prewarm`, tier cache re-check
- `app/contexts/MemorizationContext.tsx` — `scope`, `modelTier`, `resolvedModelTier`, `prefetchPage`, cached active-panel word bounds, local `isOrtRuntimeCachedRef` + synchronous `prewarmOnIntent`, passage-mode start options
- `app/components/reader/MemorizationFollow.tsx`, `app/components/reader/ReaderPager.tsx`, `app/components/RecitationPlayerBar.tsx`, `app/components/offline/OfflineMemorizationSection.tsx`, `app/components/recitation/MemorizationConsentDialog.tsx`, `app/globals.css`, `messages/ar.json`, `messages/en.json`
- Unit tests across `app/lib/recitation-tracker/` (`resampler`, `mic-capture`, `reference-index-cache`, `tilawa-fast-boot`, `tilawa.worker`, `gate`, `dom-controller`, `model-cache`, `tilawa-adapter`), `app/hooks/`, `app/contexts/`, `app/components/offline/`, `app/components/recitation/`
- `docs/architecture/adr/0080-on-device-recitation-tracker-tilawa.md`, `docs/architecture/decisions/recitation.md`, `docs/architecture/decisions/pwa.md`

## Constraints
- Preserve ADR 0021 (imperative DOM updates via live `querySelectorAll` only), ADR 0028 (`MemorizationFollow` isolated leaf), ADR 0033 (`useVersePages`), ADR 0049 (zero network requests on root mount / prewarm), and ADR 0080 (pinned `@tilawa/core@2.0.1` + `onnxruntime-web@1.30.0`, pure-WASM `/ort/1.30.0/`, 16 kHz Worker audio boundary, no COOP/COEP headers).
- Keep backward compatibility for `confirmWordBeforeReveal: true` (`"confirm-all"`) when `revealStrategy` is not explicitly set.
- ADR 0049 / ADR 0080 (and its #833 Addendum): zero network or model loading without explicit user intent; never from root mount or idle timers.
- The iOS gesture rule is unchanged: `primeMemorizationCueAudio()` + `start()` stay synchronous inside the `click` handler.

## What NOT to Do
- Do not build an ONNX Native Capacitor plugin in this iteration (validate Web Worker + pure-WASM + intent pre-warming first).
- Do not add `COOP` / `COEP` headers (breaks third-party embeds/auth per ADR 0080).
- Do not call `useVersePages(true)` unconditionally on mount (violates ADR 0049).
- Do not pass multi-surah bounds to `startMemorization(passage)`.
- Do not restore any idle, timer-based, `requestIdleCallback`-based, overlay-open, or route-entry pre-warm, even if delayed or "lighter" (ADR 0080 #833 Addendum stands).
- Do not pre-warm on the main thread from an intent signal.
- Do not move `start()` to `pointerdown` (this breaks click semantics and iOS gesture handling).
- Do not commit `public/ort/1.30.0/` or `.ort-runtime/1.30.0/` binaries into git (copy from `node_modules/onnxruntime-web/dist/` at build/install time).
- Do not keep copied files in `public/ort/` or rely on `next.config.mjs` `headers()` for `/ort/:path*` (Hostinger's static layer intercepts `public/` before Next.js and serves `.mjs`/`.wasm` as `text/plain`).
- Do not point fallback to `https://tilawa.dev/v2/runtime/ort/1.30.0/ort-wasm-simd-threaded.mjs` (404 on that host).
- Do not add `public/ort/**` to `globPublicPatterns` in `next.config.mjs`.
- Do not pass `sampleRate !== 16000` into `activeSession.pushAudio()` in `tilawa.worker.ts`.
- Do not replace `dom-controller.ts`'s live `querySelectorAll` with a single-element ref map (violates ADR 0021).

## Decisions Made
- Chose Web Worker + cache-gated intent pre-warming over ONNX Native Capacitor plugin to ship across Web, PWA, Android, and iOS in a single TypeScript codebase first.
- Chose `quality-gated` reveal (`per <= 0.25`, `cost <= maxImmediateRevealCost`, and rising-delta staging gated by `risingCostFloor = 0.6 × maxImmediateRevealCost`) instead of blind immediate reveal so clean low-cost fluctuations reveal immediately while misspoken words still stage for confirmation.
- Chose `pointerdown` intent-warming (synchronous when local model + ORT cache state is already known) over removing pre-warm entirely: gives a ~100–300 ms head start for a few lines of code without touching reader swipe smoothness.
- Chose a 16 kHz single-pass capture boundary (`AudioContext({ sampleRate: 16000, latencyHint: "interactive" })` + precomputed FIR/polyphase fallback, ~16 ms chunks, Worker coalescing) to eliminate `@tilawa/core`'s double 102-tap trig resampler on the single WASM thread.
- Chose pure-WASM `ort.wasm.min.js` + build-copied `.ort-runtime/1.30.0/` served via `app/ort/[...path]/route.ts` with explicit MIME headers (`tilawa-ort-v3`, 14.2 MB) and `createFastTilawa` (IndexedDB `tilawa-ref-index-v1` with deferred write, direct `storage.get` cache-hit fast path, `graphOptimizationLevel: "basic"`, no WebGPU `warmup()`) to cut cold-start warmup from ~10s to ~6s on mobile while preventing Hostinger's static layer from serving `.mjs`/`.wasm` as `text/plain`.

## Revision History
- 2026-12-14 (#833): folded the "remove background pre-warm" addendum. **Supersedes the idle cache-gated background pre-warm on reader routes** (made mobile swipes slow) with Worker-only intent pre-warm on `pointerdown` of the Memorize trigger.
- 2026-12-14 (#843): folded the mobile tracking lag & cold-start warmup addendum. **Supersedes 40 ms native-rate mic capture** with a 16 kHz ~16 ms single-pass boundary + Worker chunk coalescing (eliminates `@tilawa/core` double 102-tap trig resampling); **supersedes `ort.all.min.js` / 28.3 MB JSEP `tilawa-ort-v1`** with 49 KB pure-WASM `ort.wasm.min.js` + self-hosted 14.2 MB `/ort/1.30.0/` (`tilawa-ort-v2`); **supersedes default Worker `createTilawa()`** with `createFastTilawa` (IndexedDB `tilawa-ref-index-v1`, direct `storage.get` cache-hit fast path, `graphOptimizationLevel: "basic"`, no WebGPU `warmup()`); adds rising-cost floor (`0.6 × maxImmediateRevealCost`), cached active-panel word bounds, and batched same-ayah `querySelectorAll` DOM sync.
- 2026-12-18 (#854): folded the Hostinger ORT MIME fix addendum. **Supersedes static `public/ort/1.30.0/` hosting and `tilawa-ort-v2`** (Hostinger intercepts `public/` before Next.js and serves `.mjs`/`.wasm` as `text/plain`) with gitignored `.ort-runtime/1.30.0/` served via `app/ort/[...path]/route.ts` (`text/javascript; charset=utf-8` / `application/wasm`, `immutable` on `200`, `no-store` on `404`, `node_modules/onnxruntime-web/dist/` version-checked fallback) and `tilawa-ort-v3` (auto-evicts poisoned `tilawa-ort-v2`).

