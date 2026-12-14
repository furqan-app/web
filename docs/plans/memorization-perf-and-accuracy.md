---
title: Memorization Performance, Worker Offloading, Fast Far-Page Follow & Full Model Option
type: feature
date: 2026-12-12
status: implemented
area: recitation
adr: [0080]
issue: 833
---

# Memorization Performance, Worker Offloading, Fast Far-Page Follow & Full Model Option

## Summary
Improve responsiveness, startup latency, far-page jump speed, and error-detection accuracy for on-device Voice Memorization Mode without sacrificing offline reliability or introducing an ONNX Native Capacitor plugin. This replaces strict 1-word-behind staging with a quality-gated immediate reveal, moves `@tilawa/core/web` + `onnxruntime-web` execution into a dedicated Web Worker with intent-only (`pointerdown`) pre-warming, adds speculative far-page JSON/font prefetching plus immediate first-lock jumps, and exposes page-scoped memorization (`startMemorization`) alongside a `68 MB` (`full`) model tier option in Settings.

## Root Cause / Approach
1. **Delayed current-word reveal**: `MemorizationContext` previously passed `confirmWordBeforeReveal: true` with a `650ms` pause flush, holding every clean word back until the next word started or speech paused, while `dom-controller.ts` ran a full-DOM `syncDom()` on every reveal and `globals.css` animated opacity/background over `150ms`.
   - **Approach**: Introduce `revealStrategy: "quality-gated"` in `RevealGate` (reveals clean words immediately; holds high-`per`, high-`cost`, rising-`cost`, `hold`, or `suspected` words until confirmed or flushed at `450ms`), target same-ayah small-span reveals via `syncLocation`, and shorten transitions to `75ms`.
2. **Slow cold-start preparation**: Importing `@tilawa/core/web`, parsing `ref-v3.json` (`8.2 MB`), building its 4-gram index, loading the `25–68 MB` ONNX model, and running `warmup()` only happened on tap on the main thread.
   - **Approach**: Offload `@tilawa/core/web` inference to a dedicated module Web Worker (`tilawa.worker.ts`) fed by a batched `~40ms` `AudioWorklet` capture helper (with automatic main-thread fallback if Worker init fails), deduplicate `prewarm()` with `start()`, and pre-warm only on explicit intent — `pointerdown` on the Memorize trigger — strictly when both the resolved tier model (`tilawa-models`) and ORT runtime (`tilawa-ort-v1`) are already cached (zero network traffic, skipped for `"full"` on Apple mobile to protect WebKit memory). Pre-warm runs in the Worker only; it never falls back to the main thread. It never runs in the background: an idle reader-route pre-warm (the first #825 iteration) loaded the model while the user was only reading and made mobile swipes slow (#833).
3. **Slow far-page navigation**: `trackedPage` only updated on `reveal` (after `confirmWordBeforeReveal` delay) and `ReaderPager` only prefetched `±1` neighbors.
   - **Approach**: Surface `prefetchPage` during `acquiring`/`ambiguous`/`locked` to speculatively warm far-page JSON + fonts via `MemorizationFollow.onPrefetch`, and emit `trackedPage` immediately on the initial unanchored `locked` position.
4. **Weak error detection**: Sessions always ran `startFreeRecitation` even when reciting the open page, and mobile devices were forced onto the `25 MB` `lite` model.
   - **Approach**: Add a persisted Tracking Scope (`"free"` vs `"page"` using `startMemorization` on single-surah pages with safe fallback to `"free"` on multi-surah pages) and a persisted Model Quality setting (`"auto"` / `"lite"` 25 MB / `"full"` 68 MB) with dynamic size disclosure in Settings and `MemorizationConsentDialog`.

## Decision Tree / Algorithm
- **Quality-Gated Reveal (`RevealGate`, `revealStrategy: "quality-gated"`)**:
  - If `hold === true` or `hasSuspectedAtOrBefore(best)` or `isAcousticSpike`: block/stage as before.
  - Else evaluate quality against active `StrictnessProfile`:
    - `perSuspicious = update.per !== undefined && update.per > 0.25`
    - `costSuspicious = update.cost !== undefined && (update.cost > profile.maxImmediateRevealCost || (prevCost !== null && update.cost - prevCost >= 0.05))`
  - If `!perSuspicious && !costSuspicious`: `commitReveal(best, spanStart)` immediately.
  - Else: stage into `pendingReveal` and reveal only when the next clean word arrives or `flushPendingReveal()` runs after `450ms` without a `suspected` error.
- **Intent Pre-Warming (`MemorizationContext.prewarmOnIntent`, wired to `onPointerDown` of `.fq-memorization-trigger`)**:
  - Runs only if `isModelCached && status === "idle"`; skips if `isAppleMobileDevice() && resolvedModelTier === "full"`.
  - Verifies `isTilawaModelCached(resolvedModelTier)` and (when `navigator.serviceWorker?.controller`) `isTilawaOrtRuntimeCached()`, re-checks that the status is still `"idle"` after those async checks, then calls `prewarm(modelTier)`.

  | Situation | Behaviour |
  |---|---|
  | User is only reading (any reader route, any cache state) | No Tilawa load at all |
  | `pointerdown` on the Memorize trigger, model + ORT cached, tier allowed (not `"full"` on Apple mobile) | Start `prewarm` **in the Worker only** |
  | Same, but the Worker failed / cannot boot | Do nothing on pointerdown; `start()` handles the main-thread fallback |
  | `pointerdown` then no `click` (pointer cancelled, e.g. a swipe started on the trigger) | Pre-warm may continue in the Worker — off the main thread, harmless; no retry loop |
  | Model not cached | No pre-warm; tap opens the consent dialog |
  | `click` → `requestStart` while a pre-warm is in flight | `start()` reuses the in-flight pre-warm (existing dedupe) |
  | Session started while the intent's async cache check was pending | No pre-warm |
  | Session stops | Nothing re-arms |
- **Tracking Scope (`start`)**:
  - `scope === "free"` → `{ mode: "free", tier: modelTier }`.
  - `scope === "page"` → read `getActivePanelWordBounds()`. If `bounds && bounds.first.surah === bounds.last.surah` → `{ mode: "passage", passage: { surah, fromAyah, toAyah }, tier: modelTier }`; else fallback to `{ mode: "free", tier: modelTier }`.

- **Sharp Acoustic Spikes & Rewind-Gated Resolve (`RevealGate`)**:
  - On `"strict"`, a sharp jump from a clean baseline (`cost >= 0.20`, `delta >= 0.16`) flags a `wrong_word` on the immediately preceding word (including across ayah/surah boundaries when `best.word === 1`), matching `@tilawa/core`'s alignment-anchor scoring delay.
  - Marked word errors persist across forward continuation and distant repeated-clause jumps (`> 2` words ahead); clearing via `reason: "retry"` requires in-place recovery, an immediate backstep (`<= 2` words), forward arrival onto an `omitted_word`, or a genuine backward rewind (`best < prevPos`) followed by a local pass across the marked word.

## Verified Test Cases
- Clean locked word under `quality-gated` (`cost: 0.12`, `per: 0`) reveals immediately without awaiting next word.
- High-cost (`cost: 0.35`) or rising-cost (`0.12 -> 0.20`) or high-`per` (`0.30`) locked word under `quality-gated` stays staged in `pendingReveal` until next clean word or `450ms` pause flush (`confirm-all` also flushes on pause).
- Rewind-gated resolve keeps a red word marked on forward continuation, duplicate-frame flicker, and distant repeated-clause jumps (`4:79:12 -> 4:79:6`), while resolving on genuine local rewind or forward arrival onto an `omitted_word`.
- Sharp acoustic jump (`0 -> 0.219`) on `"strict"` marks the preceding word (`4:78:11`, and across ayah boundaries `4:79:18 -> 4:80:1`) without flagging decaying tails.
- Single-surah page under `scope: "page"` starts with `mode: "passage"` and exact `{ surah, fromAyah, toAyah }`; multi-surah page safely falls back to `mode: "free"`.
- Switching `modelTier` from `"auto"`/`"lite"` to `"full"` re-checks `isTilawaModelCached("full")` and updates consent dialog size to `68 MB`; speculative `prefetchPage` debounces, dedupes, and suppresses visible-page prefetches without leaking `acquiring`/`ambiguous` candidates into `trackedPage`.
- `prewarm` and `start` on Worker-backed `tilawa-adapter` share an in-flight load without double initialization, and Worker construction failure falls back to starting a main-thread `@tilawa/core/web` session, while `prewarm` never loads on the main thread (constructor throw or async Worker boot error); `mic-capture` releases `MediaStream`/`AudioContext` on post-acquisition setup errors and flushes on `stop()`.
- Model cached, تسميع idle, swipe 20+ pages: no Tilawa/ORT requests, no Worker `prewarm` message (user A/B baseline: swipes fast without the model).
- Model cached, tap Memorize: `prewarm` is sent at `pointerdown`, then `start` reuses it.
- Model not cached, tap Memorize: no pre-warm, consent dialog opens.

## Files to Change
- `app/lib/recitation-tracker/types.ts` — new types/constants (`RevealStrategy`, `MemorizationScope`, `ResolvedModelTier`, `MODEL_TIER_ORDER`, `prewarm` on engine)
- `app/lib/recitation-tracker/model-cache.ts` — device tier resolution, `isAppleMobileDevice`, `getModelTierApproxSizeMb`, `isTilawaOrtRuntimeCached`
- `app/lib/recitation-tracker/gate.ts` — `revealStrategy: "quality-gated"` and `maxImmediateRevealCost`
- `app/lib/recitation-tracker/dom-controller.ts` — targeted `syncLocation` on small same-ayah reveals
- `app/lib/recitation-tracker/tilawa-worker-protocol.ts` — typed Worker message protocol
- `app/lib/recitation-tracker/tilawa.worker.ts` — dedicated Worker running `@tilawa/core/web`
- `app/lib/recitation-tracker/mic-capture.ts` — batched `~40ms` `AudioWorklet` capture for Worker mode
- `app/lib/recitation-tracker/tilawa-adapter.ts` — Worker engine + Worker-only `prewarm` (no Worker or failed boot returns without touching the main thread) + transparent `start()` fallback
- `app/lib/recitation-tracker/index.ts` — export additions
- `app/hooks/use-recitation-tracker.ts` — `revealStrategy`, `prefetchPage`, immediate initial-lock `trackedPage`, `prewarm`, tier cache re-check
- `app/contexts/MemorizationContext.tsx` — `scope`, `modelTier`, `resolvedModelTier`, `prefetchPage`, cache-gated `prewarmOnIntent`, passage-mode start options
- `app/components/reader/MemorizationFollow.tsx` — speculative `onPrefetch` for off-screen `prefetchPage`
- `app/components/reader/ReaderPager.tsx` — stable `prefetchPageForMemorization` callback passed to `MemorizationFollow`
- `app/components/RecitationPlayerBar.tsx` — `onPointerDown={prewarmOnIntent}` on the `.fq-memorization-trigger` button
- `app/components/offline/OfflineMemorizationSection.tsx` — Tracking Scope & Model Quality controls
- `app/components/recitation/MemorizationConsentDialog.tsx` — dynamic `~25 MB` / `~68 MB` size text
- `app/globals.css` — `75ms` memorization word opacity/cursor transitions
- `messages/ar.json`, `messages/en.json` — localized UI strings
- Unit tests across `app/lib/recitation-tracker/`, `app/hooks/`, `app/contexts/`, `app/components/offline/`, `app/components/recitation/`
- `docs/architecture/decisions/recitation.md` — document updated constraints

## Constraints
- Preserve ADR 0021 (imperative DOM updates only), ADR 0028 (`MemorizationFollow` isolated leaf), ADR 0033 (`useVersePages`), ADR 0049 (zero network requests on root mount / prewarm), and ADR 0080 (pinned `@tilawa/core@2.0.1` + `onnxruntime-web@1.30.0`, no COOP/COEP headers).
- Keep backward compatibility for `confirmWordBeforeReveal: true` (`"confirm-all"`) when `revealStrategy` is not explicitly set.
- ADR 0049 / ADR 0080 (and its #833 Addendum): zero network or model loading without explicit user intent; never from root mount or idle timers.
- The iOS gesture rule is unchanged: `primeMemorizationCueAudio()` + `start()` stay synchronous inside the `click` handler.

## What NOT to Do
- Do not build an ONNX Native Capacitor plugin in this iteration (validate Web Worker + intent pre-warming first).
- Do not add `COOP` / `COEP` headers (breaks third-party embeds/auth per ADR 0080).
- Do not call `useVersePages(true)` unconditionally on mount (violates ADR 0049).
- Do not pass multi-surah bounds to `startMemorization(passage)`.
- Do not restore any idle, timer-based, `requestIdleCallback`-based, or route-entry pre-warm, even if delayed or "lighter".
- Do not pre-warm on the main thread from an intent signal.
- Do not move `start()` to `pointerdown` (this breaks click semantics and iOS gesture handling).

## Decisions Made
- Chose Web Worker + cache-gated pre-warming over ONNX Native Capacitor plugin to ship across Web, PWA, Android, and iOS in a single TypeScript codebase first.
- Chose `quality-gated` reveal (`per <= 0.25` and `cost <= maxImmediateRevealCost` and `delta < 0.05`) instead of blind immediate reveal so misspoken words still get held back for confirmation.
- Chose `pointerdown` intent-warming over removing pre-warm entirely: it gives a ~100–300 ms head start for a few lines of code (user-approved).
- The first Memorize tap after launch pays the cold warm-up again; accepted. Swipe smoothness is non-negotiable.

## Revision History
- 2026-12-14 (#833): folded the "remove background pre-warm" addendum. **Supersedes the idle cache-gated background pre-warm on reader routes** (made mobile swipes slow) with Worker-only intent pre-warm on `pointerdown` of the Memorize trigger.
