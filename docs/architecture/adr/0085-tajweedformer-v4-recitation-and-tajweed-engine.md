# ADR 0085: TajweedFormer V4 as Default On-Device Recitation & Tajweed Engine

**Date:** 2026-12-17
**Status:** Accepted

## Context

Furqan's Memorization Mode ([ADR 0080](0080-on-device-recitation-tracker-tilawa.md)) currently tracks word recall via `@tilawa/core@2.0.1`, which detects missed/wrong/skipped words and basic pronunciation mismatches but cannot evaluate real Tajweed rules (madd lengths, ghunna, ikhfa, idgham, qalqalah, tafkheem, shadda) or explain per-word mistakes in Arabic/English.

Users want real-time Tajweed feedback during open-ended recitation from any position in the mushaf — while preserving Furqan's core invariants: offline PWA reliability, smooth mobile page swipes (zero background pre-warming), Capacitor compatibility, zero server-side audio processing, and zero paywalls.

## Options Considered

**Option A — Dual-model hybrid (`@tilawa/core` + `HisnLabs/tajweed-v2`)**
Keeps `@tilawa/core` for live word tracking and runs `HisnLabs/tajweed-v2` (25 MB browser-compatible `model-int8-matmul.onnx`, Apache 2.0) asynchronously after each verse boundary.
- *Rejected as primary* because feedback arrives after verse completion rather than live during recitation, requires two concurrent ONNX runtimes in mobile/iOS Safari memory (~100–150 MB extra RAM), and depends on fragile audio slicing across verse boundaries.

**Option B — Quran Lab `TajweedFormer V4` (`@quran-lab/tajweedformer`, NPL-1.3) as default engine + `@tilawa/core` kept as opt-in alternative & cache-verified offline fallback**
Uses a single ~55.5 MB streaming on-device model (160–320 ms chunks) via `@quran-lab/tajweedformer` (API 4) behind Furqan's existing provider-agnostic `RecitationTrackerEngine` interface, paired with Quran Lab's 1 MB signed reference pack (`model.reference`) and calibration thresholds (`model.calibration`).

## Decision

Adopt **Option B**: integrate `@quran-lab/tajweedformer` (`TajweedFormer V4`, API 4) behind `RecitationTrackerEngine` (`app/lib/recitation-tracker/tajweedformer-adapter.ts`) as the default memorization & live Tajweed feedback engine, keeping `@tilawa/core` (`tilawa-adapter.ts`) intact as a Settings-selectable alternative and cache-verified offline fallback.

Load-bearing constraints:
- **NPL-1.3 compliance (non-negotiable):**
  - Never charge for the model, access to it, or any feature powered by it.
  - Never present automated output as an authoritative religious ruling; display a clear disclaimer in consent and session summary surfaces that automated feedback can be wrong and does not replace a qualified teacher.
  - Never use the model or its outputs to train, fine-tune, or distill another model, and never publish public comparisons/benchmarks against models outside NPL-1.3.
  - Run strictly on-device through the official Quran Lab SDK; never process audio server-side or store/collect model outputs in `furqan_app`.
  - Support optional learner-controlled recording sharing (`client.sharing.ask()` strictly after completed sessions when due, never mid-recitation, plus an explicit on/off toggle and delete action in Settings).
- **Origin-bound key & graceful degradation:** Configure via `NEXT_PUBLIC_QURANLAB_KEY` (registered for `https://furqan.athar-group.com`, Capacitor WebView origin `capacitor://localhost`, and `http://localhost:*` in dev). When `NEXT_PUBLIC_QURANLAB_KEY` is absent (CI, local dev without key, forks), resolve default engine transparently to `"tilawa"` without errors.
- **Cache-verified offline fallback:** Because `@tilawa/core` also requires a prior online download, never present an "offline fallback to Tilawa" button unless `await isTilawaModelCached()` **and** `await isTilawaOrtRuntimeCached()` confirm the fallback engine is actually cached on-device. When offline with neither engine runnable (`needs_connection` on TajweedFormer and Tilawa uncached), surface an honest offline reconnect notice instead of a broken switch action.
- **Zero background pre-warming (ADR 0049, ADR 0080 #833):** Never load `https://web.quranlab.ai/4/loader.js` or call `TajweedClient.create()` on mount, reader navigation, or idle timers. Load lazily strictly on explicit user intent (`pointerdown` only when previously initialized/cached, or `click` → `start()`). Keep `primeMemorizationCueAudio()` and `model.listen()` inside the user click gesture for iOS Safari.
- **Service Worker (`app/sw.ts`) rules ahead of `...defaultCache`:** Register `StaleWhileRevalidate` (`QURANLAB_LOADER_CACHE_NAME` = `quranlab-loader-v1`) specifically for `https://web.quranlab.ai/4/loader.js` (and pinned `/4/loader@*.js`) so cold offline launches retain the bootstrap loader script, followed immediately by `NetworkOnly` for all other Quran Lab SDK hosts (`*.quranlab.ai`, `*.tajweedformer.com`, `*.r2.cloudflarestorage.com`) so Serwist's 10s cross-origin `NetworkFirst` rule never times out or interferes with Quran Lab's own iframe Service Worker and encrypted model storage. Leave `globPublicPatterns` untouched and keep COOP/COEP headers off.
- **Cached phonetic index & imperative DOM updates (ADR 0021, ADR 0080 #843):** Build the compact full-Quran phonetic trigram search index derived from `model.reference` once on first free-mode acquisition and cache it in IndexedDB (`tajweedformer-ref-index-v1`, keyed by model `build` + schema version, written after the first-inference window and deleted on cache clear; Web Worker offload deferred until real mobile stalls are observed). Keep word reveals, active cursor, `.fq-word-error`, and `.fq-word-tajweed-error` strictly imperative via `dom-controller.ts` live `querySelectorAll` (never per-word React state down `QuranSafha`/`QuranWord`). `attr_tafkheem` feedback is deferred until acoustically calibrated.
- **QDC word-location alignment:** Validate `model.reference.words(surah, ayah)` word counts against `public/quran/words.json` across all 6,236 verses and map any divergence through a pure edition-invariant mapper so all three mushaf editions (`1`, `2`, `19`) highlight exact `[data-fq-word]` locations.
- **Distinct visual hierarchy & semantic tokens (`docs/standards/styling.md`):** Memorization and major pronunciation mistakes (*lahn jali*) render with `.fq-word-error` (`--destructive` solid underline, highest precedence); Tajweed rule mistakes render with `.fq-word-tajweed-error` (`--warning` solid underline, distinct from `.fq-word-hinted`'s dashed `--warning` underline). Never use raw hex or `amber-*` classes.

## Consequences

- **+** Single ~55.5 MB streaming model delivers live Tajweed rule feedback (madd 2/4/6, ghunna, ikhfa, idgham, qalqalah sughra/kubra, tafkheem, shadda, waqf/wasl forms) while keeping mobile RAM lower than a dual-model setup.
- **+** Works offline after first online load via Quran Lab's frame Service Worker & renewable lease, while `@tilawa/core` remains available as a self-hosted, lease-free alternative.
- **-** Introduces an external SDK origin (`web.quranlab.ai`) and periodic lease renewal requirement on Web; mitigated by keeping `@tilawa/core` behind the same `RecitationTrackerEngine` interface.
- **-** Scope is Hafs `ʿan ʿĀṣim`; Warsh support remains future scope.
