---
title: "Recitation Tracker: On-Device Offline Engine Adapter, Reveal Gate & Session Hook"
type: feature
date: 2026-12-02
status: implemented
area: recitation
issue: 647
adr: [0080]
---

# Recitation Tracker: On-Device Offline Engine Adapter, Reveal Gate & Session Hook

## Summary

Implement the on-device offline recitation tracking engine, QDC word-index mapper, strict Reveal Gate, Service Worker offline caching rules, and `useRecitationTracker` React hook in `app/lib/recitation-tracker/` and `app/hooks/use-recitation-tracker.ts`, consolidating and superseding the cancelled Python/Whisper microservice (`#646`) under [ADR 0080](../architecture/adr/0080-on-device-recitation-tracker-tilawa.md).

## Approach

### Adapter & Module Layout (`app/lib/recitation-tracker/`)
- `types.ts`: Provider-agnostic `RecitationTrackerEngine`, `TrackerSessionOptions` (`mode: "free" | "passage"`, optional `passage: { surah, fromAyah, toAyah }`, `tier?: "auto" | "lite" | "full"`), `EngineStatus` (`"idle" | "downloading" | "warming-up" | "listening" | "error"`), `TrackerError` (`"mic-denied" | "mic-unavailable" | "insecure-context" | "offline-model-missing" | "model-load-failed" | "inference-failed"`), `GateEvent` (discriminated union covering `reveal`, `suspected`, `error`, `resolve`, and `reset`), `DownloadProgress`, and `TrackerModelInfo`. Keeping the reader hook coded against this interface allows an optional online backend later without touching `#648` or `#649`.
- `word-map.ts`: Pure `mapTilawaWordToFurqanLocation(ref)` translating Tilawa `ref-v3` 1-based `{ surah, ayah, word }` coordinates to Furqan `"surah:ayah:pos"` keys (`data-fq-word`), plus `compareWordRef(a, b)` and `parseWordLocation(loc)`. Handles the four empirically verified merged-word verses so all 6,236 verses align 100% across mushaf editions `1`, `2`, and `19`.
- `gate.ts`: Pure, unit-testable `RevealGate` state machine tracking `revealedUpTo`, `blockedError`, and `hintedLocations`. Consumes normalized position and memorization checker updates (ignoring pronunciation classes per ADR 0080) and emits imperative events (`reveal`, `suspected`, `error`, `resolve`, `reset`) plus `revealHint()` and `reset()`.
- `model-cache.ts`: Safe Cache Storage helpers (`isTilawaModelCached(tier?)`, `clearTilawaModelCache()`) inspecting/clearing Tilawa's `tilawa-models` Cache API bucket when `caches` is defined (preserving the SW-managed `tilawa-ort-v1` cache).
- `tilawa-adapter.ts`: Lazy-loaded wrapper using `await import("@tilawa/core/web")` implementing `RecitationTrackerEngine`. Calls `prepareMicrophone()` synchronously inside `start()` on the user's tap before any async work (iOS Safari requirement), releases the prepared microphone on abort/error, configures `confirm: { after: "next-word" }`, `countSelfCorrections: false`, and `tier: "auto"`, translates `@tilawa/core` errors (`MicrophoneError`, `TilawaLoadError`, `AbortError`, offline missing model) into `TrackerError`, and exposes `dispose()`.
- `index.ts`: Barrel exporting public types, `createTilawaTrackerEngine`, `RevealGate`, `mapTilawaWordToFurqanLocation`, and cache helpers.

### React Hook (`app/hooks/use-recitation-tracker.ts`)
- Holds only low-frequency React state (`status`, `trackerState`, `downloadProgress`, `trackedPage` resolved through the active mushaf edition's `useVersePages`, `blockedError`, `error`, `modelInfo`, `isModelCached`, `activeTier`).
- Exposes an imperative `subscribe(listener)` channel for high-frequency word reveal/error/resolve events so `#648`/`#649` can toggle `[data-fq-word]` DOM classes directly without React re-renders down `QuranSafha`/`QuranWord` (ADR 0021).
- Exposes `start(options?)`, `stop()`, `cancelDownload()`, `revealHint()`, and `clearCache()`.
- Integrates with `useRecitation()` (`stop()` any active QDC audio playback before opening the microphone) and `useVersePages()` (edition-aware `trackedPage` resolution per ADR 0033).
- Cleans up active microphone capture and session on unmount and supports aborting in-flight model downloads via `AbortController`.

### Service Worker & Offline Constants (`app/constants/offline.ts`, `app/sw.ts`)
- Add `TILAWA_ASSET_HOST = "tilawa.dev"`, `TILAWA_ORT_CACHE_VERSION = 1`, `TILAWA_ORT_CACHE_PREFIX = "tilawa-ort-v"`, and `TILAWA_ORT_CACHE_NAME = "tilawa-ort-v1"` to `app/constants/offline.ts`.
- Register two rules in `app/sw.ts` ahead of `...defaultCache`:
  - `NetworkOnly` for `url.hostname === TILAWA_ASSET_HOST && (url.pathname.startsWith("/v2/models/") || url.pathname.startsWith("/v2/reference/"))` so large model/reference downloads bypass the 10s cross-origin `NetworkFirst` timeout and avoid duplicating Tilawa's `tilawa-models` Cache API storage.
  - `CacheFirst({ cacheName: TILAWA_ORT_CACHE_NAME })` for `url.hostname === TILAWA_ASSET_HOST && url.pathname.startsWith("/v2/runtime/ort/")` so ORT WASM/JS assets (`1.30.0`) remain available offline after first session launch.
- Delete stale `TILAWA_ORT_CACHE_PREFIX` caches inside the `activate` handler alongside `TAFSIR_DOWNLOAD_CACHE_PREFIX`.

### Next.js 14 Webpack Compatibility Check
- `@tilawa/core@2.0.1/dist/registry.js` uses `import v2 from "./models-v2.json" with { type: "json" }`. Immediately after installing `@tilawa/core@2.0.1` and `onnxruntime-web@1.30.0`, run a targeted Next.js build/webpack verification; if Next.js 14's Webpack 5 parser rejects the `with { type: "json" }` import attribute, add minimal transpilation/webpack handling in `next.config.mjs` (without touching `globPublicPatterns`) and record the exact adjustment.

## Decision Tree / Algorithm

See [ADR 0080](../architecture/adr/0080-on-device-recitation-tracker-tilawa.md) for the governing architectural constraints (`@tilawa/core@2.0.1` + `onnxruntime-web@1.30.0` pinning, lazy import, SW rules, no COOP/COEP).

### 1. Engine & Microphone Lifecycle State Machine

| Current State | Event | Next State & Behaviour |
|---|---|---|
| `idle` | `start()` with no cached model | Call `prepareMicrophone()` synchronously; stop QDC playback if active; transition to `downloading` with `AbortController` and emit `DownloadProgress` |
| `idle` | `start()` with cached model | Call `prepareMicrophone()` synchronously; stop QDC playback if active; transition to `warming-up` and load from `tilawa-models` + `tilawa-ort-v1` offline |
| `downloading` | `cancelDownload()` | Abort fetch, call `prepared.release()`, clear partial state, return to `idle` |
| `downloading` | Network failure / offline | Call `prepared.release()`, transition to `error` (`"offline-model-missing"` when `!navigator.onLine`, else `"model-load-failed"`) |
| `downloading` | Model + reference ready | Transition to `warming-up` and initialize ONNX session |
| `warming-up` | `listen()` resolves | Transition to `listening` |
| `any` | Mic permission denied / unavailable / non-HTTPS | Transition to `error` (`"mic-denied"` / `"mic-unavailable"` / `"insecure-context"`) without hanging |
| `listening` | `stop()` or unmount | Stop mic (`mic.stop()`), drain final session events, return to `idle` |

### 2. Reveal Gate State Machine

| Gate State | Incoming Event | Outcome on Reveal & Tracking |
|---|---|---|
| Open (`blockedError === null`) | `position` in `acquiring` / `ambiguous` / `lost` | Update `trackerState`; emit no word reveal and keep `trackedPage` unchanged |
| Open | `position` in `locked` (`observed[0].word`) | Map via `mapTilawaWordToFurqanLocation`; advance `revealedUpTo`; emit `reveal` carrying `location` and `spanStart` for consumer span expansion and update `trackedPage` |
| Open | `checker` in `suspected` | Hold without locking gate yet; wait for confirmation or resolution |
| Open | `checker` in `confirmed` (`wrong_word` / `omitted_word` / `skipped_passage` / `added_word`) | Lock gate at mapped `location`; set `blockedError`; emit `error` and block revealing any later words |
| Blocked (`blockedError !== null`) | Subsequent `position` past `blockedError.location` | Suppress forward `reveal` events while `blockedError` stays active; keep `blockedError` surfaced |
| Blocked | `checker` in `resolved` for `blockedError.id` (or clean retry matching blocked location) | Clear `blockedError`; emit `resolve`; reopen gate so subsequent locked words reveal |
| Blocked | `revealHint()` called by user | Mark `blockedError.location` in `hintedLocations`, emit `reveal` for that word, clear `blockedError`, and reopen gate |

### 3. 4-Verse QDC Word-Location Mapping (`ref-v3` → `public/quran/words.json`)

| Verse (`surah:ayah`) | Merged Arabic Phrase | Tilawa Word Position(s) | Furqan Word Position (`words.json`) | Subsequent Words Offset |
|---|---|---|---|---|
| `2:181` | `بَعْدَ مَا` | `3`, `4` | `3` | Tilawa `5..14` → Furqan `4..13` (`-1`) |
| `8:6` | `بَعْدَ مَا` | `4`, `5` | `4` | Tilawa `6..12` → Furqan `5..11` (`-1`) |
| `13:37` | `بَعْدَ مَا` | `8`, `9` | `8` | Tilawa `10..20` → Furqan `9..19` (`-1`) |
| `37:130` | `إِلْ يَاسِينَ` | `3`, `4` | `3` | None (last words of verse) |
| All other `6,232` verses | Exact 1:1 parity | `w` | `w` | `0` |

Note: `words.json` carries a QDC data quirk at `2:181:14` (`"١٨١"`), which is never recited as a spoken word; mapping Tilawa `14` → `13` (`عَلِيمٌۭ`) stops cleanly on the final spoken word.

## Verified Test Cases

1. **Al-Anfal `8:6` merged word + index shift (all 3 mushaf editions `1`, `2`, `19`):** Tilawa emits `8:6:4` (`بَعْدَ`) and `8:6:5` (`مَا`) → mapper returns `"8:6:4"` for both; Tilawa emits `8:6:6` (`تَبَيَّنَ`) → mapper returns `"8:6:5"`, and `8:6:12` (`يَنظُرُونَ`) → `"8:6:11"`. Identical across editions `1`, `2`, and `19`.
2. **Al-Baqarah `2:181` / `13:37` / `37:130` merged words:**
   - `2:181`: Tilawa `3` & `4` → `"2:181:3"`, Tilawa `5` (`سَمِعَهُۥ`) → `"2:181:4"`, Tilawa `14` (`عَلِيمٌۭ`) → `"2:181:13"`.
   - `13:37`: Tilawa `8` & `9` → `"13:37:8"`, Tilawa `20` (`وَاقٍۢ`) → `"13:37:19"`.
   - `37:130`: Tilawa `3` & `4` → `"37:130:3"`.
3. **Al-Baqarah `2:2` omitted word + Reveal Gate lock/recover/hint:** User skips `رَيْبَ` (`2:2:4`) and recites `فِيهِ` (`2:2:5`). `confirm: { after: "next-word" }` confirms `omitted_word` at `2:2:4`; `RevealGate` locks at `"2:2:4"`, emits `error`, and suppresses `reveal` for `"2:2:5"` and `"2:2:6"`. When the user re-recites `"2:2:4"` (`resolved`) or invokes `revealHint()`, `RevealGate` clears `blockedError`, reveals `"2:2:4"`, and resumes forward progression.
4. **Offline launch after initial download:** Browser is offline; `tilawa-models` Cache Storage holds model + `ref-v3.json`, and `tilawa-ort-v1` holds `1.30.0` ORT `.jsep.{wasm,mjs}`. `start()` completes `warming-up` → `listening` offline; when offline without cached model, `start()` fails cleanly with `TrackerError = "offline-model-missing"`.
5. **Mutual exclusion & mic permission denial:** Starting tracker while `RecitationContext` QDC audio is playing calls `stop()` on playback first; denying mic permission surfaces `"mic-denied"` and releases any `AudioContext`.

## Files to Change

- `package.json` & `package-lock.json` — add `@tilawa/core@2.0.1` and `onnxruntime-web@1.30.0` (exact versions).
- `app/constants/offline.ts` — add `TILAWA_ASSET_HOST`, `TILAWA_ORT_CACHE_VERSION`, `TILAWA_ORT_CACHE_PREFIX`, `TILAWA_ORT_CACHE_NAME`.
- `app/sw.ts` — add `NetworkOnly` (`/v2/models/*`, `/v2/reference/*`) and `CacheFirst` (`/v2/runtime/ort/*`) rules for `tilawa.dev` ahead of `...defaultCache`, plus `activate` cleanup for `TILAWA_ORT_CACHE_PREFIX`.
- `app/lib/recitation-tracker/types.ts` — provider-agnostic tracker interfaces, events, and error types.
- `app/lib/recitation-tracker/word-map.ts` — 4-verse QDC word-location mapper and `WordRef` helpers.
- `app/lib/recitation-tracker/gate.ts` — `RevealGate` state machine.
- `app/lib/recitation-tracker/model-cache.ts` — `tilawa-models` Cache API inspection/clear utilities.
- `app/lib/recitation-tracker/tilawa-adapter.ts` — lazy-loaded `@tilawa/core/web` engine adapter (`prepareMicrophone()`, `createTilawa()`, `startFreeRecitation`/`startMemorization`).
- `app/lib/recitation-tracker/index.ts` — public barrel exports.
- `app/hooks/use-recitation-tracker.ts` — session lifecycle hook, imperative subscriber bridge, `useVersePages()` edition page tracking, and `RecitationContext` mutual exclusion.
- `app/lib/recitation-tracker/word-map.test.ts` — unit tests covering all 4 divergent verses and 1:1 verses.
- `app/lib/recitation-tracker/gate.test.ts` — unit tests covering lock, suppression, self-correction recovery, and hint bypass.
- `app/lib/recitation-tracker/tilawa-adapter.test.ts` — unit tests with mocked `@tilawa/core/web` covering iOS `prepareMicrophone`, abort, error mapping, and disposal.
- `app/lib/recitation-tracker/model-cache.test.ts` — unit tests covering `isTilawaModelCached` (tier-aware + error/missing-caches guards) and `clearTilawaModelCache` (`tilawa-models` only).
- `app/hooks/use-recitation-tracker.test.ts` — hook tests using mocked `RecitationTrackerEngine` for lifecycle, QDC playback stop, and edition-aware `trackedPage`.
- `docs/architecture/decisions/pwa.md` — document the `app/sw.ts` `tilawa.dev` runtime caching rules and `activate` cleanup.
- `scripts/webpack/strip-json-import-attrs.cjs` — scoped Webpack loader stripping ES2025 `with { type: "json" }` from `@tilawa/core/dist/*.js`.
- `scripts/webpack/strip-json-import-attrs.test.mjs` — Vitest regression test verifying Next.js 14 `acorn` parses all transformed `@tilawa/core` dist files.
- `next.config.mjs` — register the scoped Webpack loader for `node_modules/@tilawa/core/dist/*.js` with `globPublicPatterns` and `headers()` untouched.

## Constraints

- Pin `@tilawa/core` to `2.0.1` and `onnxruntime-web` to `1.30.0` (exact versions).
- Dynamic `import("@tilawa/core/web")` only — never statically import `@tilawa/core/web` or `onnxruntime-web` in root/page bundles (ADR 0049).
- High-frequency word reveal/error updates emit strictly through imperative callbacks, never React state down `QuranSafha`/`QuranWord` (ADR 0021).
- `trackedPage` resolves via active mushaf edition `useVersePages` (ADR 0033).
- Keep `globPublicPatterns` in `next.config.mjs` untouched (ADR 0078 / ADR 0014) and never add COOP/COEP headers.
- Always call `prepareMicrophone()` synchronously inside `start()` before awaiting `createTilawa()` for iOS Safari compatibility.
- Model weights carry `CC BY 4.0` attribution (to be surfaced in `#649` UI/About).

## What NOT to Do

- Do NOT build a Python/FastAPI/Whisper service (`services/asr/`) or WebSocket client — superseded by ADR 0080.
- Do NOT add `tilawa-models` or ORT files to `globPublicPatterns` in `next.config.mjs`.
- Do NOT add COOP/COEP HTTP headers (breaks Google OAuth and QDC cross-origin audio).
- Do NOT push per-word tracking updates into React context/page props.
- Do NOT implement reader masking CSS, `QuranWord` DOM styles, toolbar toggles, or Hint UI buttons here (scoped to `#648` and `#649`).
- Do NOT upgrade `onnxruntime-web` past `1.30.0` without verifying `tilawa.dev/v2/runtime/ort/<ver>/` availability.
- Do NOT fetch or execute real 25–68 MB ONNX downloads inside unit/CI tests — inject a mock `RecitationTrackerEngine`.

## Decisions Made

- **Consolidated `#646` into `#647`:** Closed `#646` as superseded by ADR 0080 (`@tilawa/core` on-device engine) and scoped `#647` to deliver both the engine adapter/mapper/SW rules and `useRecitationTracker`.
- **Empirical 6,236-verse parity audit:** Verified against `public/quran/words.json` and `public/quran/pages/{1,2,19}/*.json` that editions `1`, `2`, and `19` share identical 77,430 `surah:ayah:pos` locations, and only `2:181`, `8:6`, `13:37`, and `37:130` differ between Tilawa `ref-v3.json` and QDC `words.json`.
- **Live CDN/version verification:** Confirmed via `curl` that `https://tilawa.dev/v2/runtime/ort/1.30.0/ort-wasm-simd-threaded.jsep.{wasm,mjs}` returns `200` (whereas `1.31.1` and `<=1.25.0` return `404`), and `tilawa.dev` serves `access-control-allow-origin: *` with `Content-Length` exposed.
- **Step 3b sweep:** Checked `tests/` and `app/` — no existing unit or e2e test asserts `tilawa.dev` or `defaultCache` rules. Caught `defaultCache`'s cross-origin 10s `NetworkFirst` handler upfront and added explicit `app/sw.ts` rules. Flagged Next.js 14 Webpack 5 `with { type: "json" }` verification right after package install during implementation.
- **Implementation verification:** Verified with `next/dist/compiled/acorn` and `next/dist/build/swc` that `@tilawa/core@2.0.1` (`dist/{registry,runtime/registry,tilawa}.js`) fails Next 14 parsing due to `with { type: "json" }` (`onnxruntime-web@1.30.0/dist` passed with 0 errors), and added `scripts/webpack/strip-json-import-attrs.cjs` scoped in `next.config.mjs`. Also verified during hook testing that passing an updater function to `setBlockedError` caused an extra React render per word; added `blockedErrorRef` to skip `setBlockedError` unless the blocked error changes (0 per-word React re-renders).
