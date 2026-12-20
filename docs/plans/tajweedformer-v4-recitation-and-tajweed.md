---
title: On-Device TajweedFormer V4 Recitation & Live Tajweed Feedback Engine
type: feature
date: 2026-12-17
status: implemented
area: recitation
issue: 850
adr: [0085]
---

# On-Device TajweedFormer V4 Recitation & Live Tajweed Feedback Engine

## Summary

Integrate Quran Lab's `TajweedFormer V4` (`@quran-lab/tajweedformer`, API 4, NPL-1.3) behind Furqan's provider-agnostic `RecitationTrackerEngine` as the default on-device recitation tracking and live Tajweed feedback engine, while keeping `@tilawa/core` intact as a Settings-selectable alternative and cache-verified offline fallback. Using the single ~55.5 MB streaming model plus its 1 MB reference pack (`model.reference`) and signed calibration (`model.calibration`), the engine supports full-Quran cold-start search locked to the visible page once acquired, live 3-level strictness judging (`easy` word recall, `medium` major pronunciation / *lahn jali*, `strict` full Tajweed rules: madd 2/4/6, ghunna, ikhfa, idgham, qalqalah sughra/kubra, tafkheem, shadda, and legal waqf/wasl forms), distinct mushaf underlines (`.fq-word-error` vs `.fq-word-tajweed-error`), a live mistake counter pill and auto-fading micro-toast in `MemorizationControlsBar`, a polished end-of-session review sheet (`MemorizationSessionSummarySheet`) with word-audio playback and jump-to-word navigation, and optional learner-controlled Quran Lab recording sharing (`client.sharing`).

## Root Cause / Approach

1. **Engine Abstraction & Dual-Provider Selection (`tajweedformer-adapter.ts`, `MemorizationContext.tsx`)**
   - Add a persisted engine preference (`furqan:memorization-engine`: `"tajweedformer" | "tilawa"`, defaulting to `"tajweedformer"` when `NEXT_PUBLIC_QURANLAB_KEY` is configured and falling back transparently to `"tilawa"` when the env var is unset).
   - Implement `createTajweedFormerEngine()` behind the existing `RecitationTrackerEngine` interface so `useRecitationTracker`, `RevealGate`, `MemorizationFollow`, and `dom-controller.ts` remain provider-agnostic.
   - Load `@quran-lab/tajweedformer` strictly via lazy dynamic `import()` on explicit user intent (never on mount or idle timers, preserving ADR 0049 and ADR 0080 #833).
   - When `TajweedFormer` raises `needs_connection` (uncached model or expired lease while offline) or `model-load-failed`, check `await isTilawaModelCached() && await isTilawaOrtRuntimeCached()` before surfacing any fallback CTA: only offer one-tap fallback to Tilawa when Tilawa is genuinely cached on-device; otherwise display a clear reconnect message.

2. **Full-Quran Cold-Start Search & Page-Locked Alignment (`tajweedformer-index.ts`, `tajweedformer-aligner.ts`)**
   - Download `model.reference.fetch()` once per install (~1 MB, kept across model removals) and build a compact phonetic trigram inverted index over all 6,236 verses, cached in IndexedDB (`tajweedformer-ref-index-v1`, keyed by `model.build` + schema version, persisted off the first-inference window via a deferred write just like `tilawa-ref-index-v1` in #843).
   - Map `model.reference.words(surah, ayah)` indices through a pure QDC word-location mapper (`mapTajweedFormerWordToFurqanLocation`) verified against `public/quran/words.json` across all 6,236 verses so all three mushaf editions (`1`, `2`, `19`) align 1-to-1.
   - In `"free"` scope: match incoming `chunk.decoded.tokens` against the visible page(s) first (instant anchor, zero false mutashabihat jumps); if unmatched after ~2–3 spoken words, query the full-Quran phonetic trigram index to lock onto the recited surah/ayah and trigger `MemorizationFollow` (`prefetchPage` during acquiring, `trackedPage` on lock). Once locked, `RevealGate` enforces visible-panel bounds + sequential rollover to `maxVisiblePage + 1`.
   - In `"page"` scope: restrict candidate search strictly to the visible page(s) from the first chunk.

3. **3-Level Strictness & Calibrated Tajweed Judge (`tajweedformer-judge.ts`)**
   - Evaluate aligned words against `model.reference.words(surah, ayah)` + `model.reference.crossAyah(surah, ayah)` + `model.calibration` (implementing Quran Lab's official feedback engine spec: dual-head fused LLR `α * LLR(log_probs) + (1 - α) * LLR(inter1_log_probs)`, timing-based madd counts relative to the reciter's median short-vowel span, and attribute heads `gem`, `attr_qalqalah`, `attr_ghunna`, `attr_tafkheem`).
   - Attach `crossAyah().next` forms to the current ayah's last word and `crossAyah().previous` forms to the next ayah's first word. Select the legal ending form from the observed boundary (`pausedAfter`): wasl when continuing, waqf when stopping. Preserve CTC detection of a genuinely wrong letter during wasl; do not mute all final ه/ت checks.
   - In `strict`, retain the SDK's calibrated madd counts, but do not report madd lazim when its calibration status is `off`: the live Al-Haqqah results showed that overriding that gate misreports long holds as 4 counts. Keep timing-based madd feedback off in `medium`.
   - Reveal aligned words immediately, but do not use the judge's no-next-word timeout as evidence of a pause during active speech. Wait for a matched next word, confirmed silence, or finalization. Where the previous word is too long to include in the scorer's path, bound left padding by its known end.
   - Respect every legal `word.forms` entry (`ibtida`/`wasl`/`waqf`, `sukun`/`rawm`/`ishmam`, `crossAyah`) so natural pauses never false-flag wasl-only rules.
   - Switch strictness live mid-session without restarting the microphone or reloading the model.

4. **Polished Live Error UI & End-of-Session Review (`dom-controller.ts`, `MemorizationControlsBar.tsx`, `MemorizationSessionSummarySheet.tsx`, `globals.css`)**
   - Follow `docs/design/design-principles.md`, `docs/standards/styling.md`, and ADR 0081 (semantic tokens only, zero raw hex/`amber-*`, max UI weight `600`, `11px` floor, RTL/LTR parity, `44px` touch targets, `prefers-reduced-motion`, `.fq-panel-cast` / `.fq-section-group` / `.fq-section-row` / `fq-scroll-nice`).
   - **Mushaf underlines (imperative DOM only, ADR 0021):**
     - `.fq-word-error` (existing solid `--destructive` underline) = memorization & *lahn jali* mistakes (highest visual precedence).
     - `.fq-word-tajweed-error` (solid `--warning` underline, `background-image: none`, visually distinct from `.fq-word-hinted`'s dashed `--warning` underline) = Tajweed rule mistakes; reveals hidden glyph (`opacity: 1`) cleanly with zero reflow and clears on genuine self-correction retry.
   - **Live bar feedback (`MemorizationControlsBar.tsx`):**
     - **No floating toast over the mushaf page** — keep the reading surface 100% unobstructed.
     - Compact, tappable **live error counter button** (localized numerals via `toLocaleNumeral`, showing split counts with `--destructive` dot and `--warning` dot when active; stacks vertically inside `<= 42px` in the `56px` desktop vertical rail with zero horizontal overflow, and sits inline in mobile/tablet bottom bars).
     - Tapping the error counter button opens the Mistakes Review Modal (`MemorizationSessionSummarySheet`) immediately **live during recitation** (and the same modal opens automatically on Stop when ≥1 word was recited).
     - **Never display raw phonetic tokens** (`ءiنa`, `aa`, etc.) anywhere in the UI — always resolve authentic Uthmani Arabic word text (`data-fq-word-text` / `public/quran/words.json`).
   - **End-of-Session Review Sheet (`MemorizationSessionSummarySheet.tsx`):**
     - Opens cleanly on Stop when at least 1 word was recited (dismissible via Escape/back-gesture via `useCloseOnBackGesture`).
     - Top KPI strip (`tabular-nums`, `font-semibold`): words recited, memorization/*lahn jali* error count (`--destructive`), and Tajweed remark count (`--warning`), or a calm empty state when 0 mistakes occurred.
     - Filterable segmented tabs (`الكل` / `الحفظ` / `التجويد`) rendering an ordered list in reading order (`surah:ayah:pos`) using `.fq-section-group` + `.fq-section-row` inside `fq-scroll-nice`: each item shows the Uthmani word (`dir="rtl"`), Surah + Ayah label, semantic rule badge + human-friendly Arabic/English note, a **Listen** button (playing `word-audio.ts`), and a **Jump** button (focusing the verse/page via `commitTo`).
     - Includes a subtle bottom NPL-1.3 disclaimer line ("التصحيح الآلي قد يخطئ ولا يغني عن شيخ متقن").

5. **Settings, Consent, SW & Optional Quran Lab Sharing (`MemorizationConsentDialog.tsx`, `OfflineMemorizationSection.tsx`, `app/sw.ts`)**
   - Update `MemorizationConsentDialog` dynamically by active engine: TajweedFormer shows `~56 MB`, Tajweed + memorization disclaimer, and Quran Lab NPL-1.3 attribution (`https://quranlab.ai`); Tilawa retains its existing Lite/Full tier picker (`~25 MB` / `~68 MB`) and `CC BY 4.0` attribution.
   - Add an Engine selector (`التجويد اللحظي` vs `تلاوة`) and optional Quran Lab recording-sharing toggle + "Delete what I shared" action (`client.sharing.setOn()` / `client.sharing.delete()`) in `OfflineMemorizationSection`, hiding Tilawa's Lite/Full tier row when TajweedFormer is active. The SDK's `isOn` is the consent source of truth; Furqan must not keep a parallel consent flag.
   - Resolve `client.sharing` lazily only on explicit TajweedFormer/session or Settings intent. Respect `isAvailable` for offering/turning sharing on, while keeping deletion reachable because the SDK permits deletion even when new sharing is globally paused.
   - After a successfully finished TajweedFormer take with recited words closes, wait 3 seconds with no new take before calling `client.sharing.ask()`; never call it mid-session or after cancellation/error. The SDK itself decides whether the learner is eligible (first prompt no earlier than its completed-session rules, later re-asks capped at three total) and returns `null` without showing anything when no ask is due.
   - Add `NetworkOnly` rules in `app/sw.ts` ahead of `...defaultCache` for `*.quranlab.ai`, `*.tajweedformer.com`, and `*.r2.cloudflarestorage.com`.

## Decision Tree / Algorithm

See [ADR 0085](../architecture/adr/0085-tajweedformer-v4-recitation-and-tajweed-engine.md) for architectural and NPL-1.3 invariants. Operational branching:

### 1. Engine Resolution & Offline Fallback
- Read `storedEngine = localStorage["furqan:memorization-engine"]` (`"tajweedformer" | "tilawa"`).
- If `!process.env.NEXT_PUBLIC_QURANLAB_KEY` → resolve `activeEngine = "tilawa"`.
- Else if `storedEngine === "tilawa"` → resolve `activeEngine = "tilawa"`.
- Else → resolve `activeEngine = "tajweedformer"`.
- On TajweedFormer `start()` failure with `code === "needs_connection"` (`needs: "model" | "lease"`) or `code === "model-load-failed"`:
  - Probe `fallbackReady = (await isTilawaModelCached()) && (await isTilawaOrtRuntimeCached())`.
  - If `fallbackReady === true` → show error state with explicit one-tap **"التبديل للتسميع العادي بدون إنترنت"** button that switches the active session to Tilawa immediately.
  - If `fallbackReady === false` → show honest offline reconnect error (`needs === "lease"` → "تحتاج اتصالًا لحظيًا لتجديد محرك التجويد"; `needs === "model"` → "تحتاج للاتصال بالإنترنت لتحميل محرك التسميع لأول مرة") + Retry button; **do not** show a Tilawa fallback button.

### 2. Position Lock & Streaming Alignment
- On each `TajweedChunk` (320 ms default):
  - Read `chunk.decoded.tokens` and accumulate attribute/CTC head frames (`log_probs`, `inter1_log_probs`, `timing_log_probs`, `gem`, `attr_qalqalah`, `attr_ghunna`, `attr_tafkheem`, `conf`).
  - If `lockState === "acquiring"`:
    - Align current token buffer against visible page word sequences (`getActivePanelWordBounds()`).
    - If strong match on visible page → emit `state: "locked"` immediately.
    - Else if `scope === "free"` and buffer has ≥ 6 phoneme tokens (~2–3 words) → query IndexedDB-cached full-Quran trigram index:
      - Unique high-confidence candidate → emit `prefetchPage` and `state: "locked"` on confirmation.
      - Multiple close candidates → emit `state: "ambiguous"` + `prefetchPage` for top candidate until next chunk disambiguates.
  - Once `lockState === "locked"`:
    - Run forward banded DP alignment against the locked ayah and next 2 ayahs (within visible page bounds + sequential rollover to `maxVisiblePage + 1`).
    - Map each aligned `(surah, ayah, wordIndex)` through `mapTajweedFormerWordToFurqanLocation` and emit `RawPositionUpdate` into `RevealGate`.

### 3. Strictness Levels & Error Classification (`ActiveMistake.severity`: `"major" | "tajweed"`)
| Level | Word Recall (`wrong_word`, `omitted_word`, `added_word`, `skipped_passage`) | Major Pronunciation / *Lahn Jali* (letter swap, short-vowel swap, missing shadda, dropped natural madd) | Full Tajweed Rules (madd 2/4/6, ghunna/ikhfa/idgham, qalqalah sughra/kubra, tafkheem) | Calibration Preset |
|---|---|---|---|---|
| `easy` | Checked (forgiving edit distance) | Off | Off | N/A (word alignment only) |
| `medium` | Checked | Checked via fused LLR + `gem` | Off | `balanced` |
| `strict` | Checked | Checked via fused LLR + `gem` | Checked via `timing_log_probs`, `attr_ghunna`, `attr_qalqalah`, `attr_tafkheem`, `reference.words().madd/flags` | `balanced` / `strict` |

- **Waqf / Wasl legal form check:** When the judge selects a legal waqf form that replaces a final short `a` plus noon or ikhfa nasal with `aa`, exclude only the final `aa` → `a` (`long_to_short`) candidate before selecting the best CTC flag. Leave other candidates in that word, wasl, and other waqf endings unchanged. This intentionally does not flag even deliberate shortening on that site; live evidence did not reliably distinguish it from a valid hold.
- **Uncertain waqf madd:** Keep confirmed-stop and connected scoring unchanged. If alignment exactly matched a legal waqf form but the boundary is not confirmed, and that form places this same reference madd immediately before a final consonant, withhold only an excessive fixed-two madd warning when the provider's free-madd calculation accepts the observed duration. Do not select the waqf pronunciation, mark a confirmed pause, suppress other warnings, or alter any threshold. In the supplied connected take `matchedWaqfForm` was false and the natural madd passed; in the stopped take it was true with similarity 1, the estimated gap was 40 ms, and the 4-count warning would be withheld. Decoded alignment can still be wrong, so this may miss a real overlong connected madd; no broad stop-detection accuracy is claimed.
- **Cross-ayah boundary form check:** Attach the reference pack's next/previous cross-ayah forms to the adjacent boundary words. If `pausedAfter` is false, compare against the wasl form; if true, compare against the waqf form. Correct connected `ٱلۡحَآقَّةُ` endings (`69:1:1` and `69:2:2`) must not be flagged for `ه` instead of `ت`; an actual `ه` while connecting remains eligible for a calibrated consonant-substitution warning. Do not hardcode a surah, ayah, word, or blanket ه/ت suppression.
- **Madd lazim in strict mode:** If `madd.cuts.lazim.status` is `off`, do not emit a lazim duration warning. With lazim scoring enabled, report an out-of-range count from SDK timing calibration only in `strict`. Keep the count cuts and unrelated checks unchanged.
- **Delayed next-word recognition:** If the next word matches, judge with the measured gap to that word. If the next word is not yet matched, do not use elapsed time alone: require the existing 3.2 s wait and at least 1.05 s of reported silence since the word ended, or finalize at end of take. If the preceding word is excluded from the scoring path, keep the left padding out of its aligned audio.
- **Self-correction:** Word-recall errors can resolve on a matched retry; pronunciation and Tajweed findings remain until the same acoustic site is checked cleanly. The gate defers their resolution to TajweedFormer without changing Tilawa's retry behavior.
- **Repeated parts and bounded cross-ayah rewind:** Keep the entire initially locked ayah plus up to two prior ayahs in the expected-word sequence and start the cursor at the acquired word; earlier words are available for rewind but are not omitted on initial lock. Compare forward and backward candidates using their position and consecutive-word evidence instead of letting an offset forward match consume an earlier repeated phrase. While settled speech is still plausible evidence for a rewind candidate, defer forward `wrong_word`, omission, and skipped-passage events until the competing paths diverge. Permit rewinding throughout the current ayah and up to two prior ayahs without unbounded cross-ayah searching or Quran-word hardcoding. When rewind wins, align every repeated phrase occurrence to the correct prior word locations and judge it from that occurrence's audio timestamps and consecutive acoustic context, never stale timing or neighbors from the abandoned forward path. Re-evaluate a repeated word before clearing its pronunciation or Tajweed finding; a decoded word match alone is insufficient. Preserve detection of genuine word omissions, wrong words, and error resolution when no plausible rewind remains, and do not clear a finding if its required acoustic evidence is unavailable.
- **Session Summary Trigger:** On `stop()`, if `recitedWordCount > 0`, open `MemorizationSessionSummarySheet` with the deduplicated session mistake ledger (finalized with `session.finish()` full-take heads for highest accuracy on the last recited word).

## Verified Test Cases

1. **Full-Quran Cold Start + Wasl Tajweed (Aal-Imran 3:33–34 recited while open on Page 1, `"free"` scope, `"strict"`):**
   - Spoken stream starts with `ء i ن a ل aa ه a ...` (Aal-Imran 3:33); visible page 1 fails to match, full-Quran trigram index locks onto `3:33`, jumps reader to Page 54 via `MemorizationFollow`, and reveals words live.
   - Spoken `نوحًا وآل` (idgham with ghunna), `مِن بَعْضٍ` (iqlab to mim + ghunna), and `سَمِيعٌ عَلِيمٌ` (izhar) match legal `wasl` forms and pass calibration thresholds → revealed cleanly with **0 errors**.
2. **Child / Beginner in `"easy"` Mode (Al-Fatihah 1:7 without 6-count madd, skipping one word):**
   - Reciting `وَلَا ٱلضَّآلِّينَ` with a short 2-count madd does **not** flag any Tajweed error (`easy` ignores all Tajweed heads).
   - Omitting `غَيْرِ` and jumping straight to `ٱلْمَغْضُوبِ` flags `غَيْرِ` with `.fq-word-error` (red underline), increments the red error counter to `1`, shows live micro-toast, and allows recitation to continue without blocking.
3. **Fluent Reciter in `"strict"` Mode (Missed Ikhfa / Qalqalah / Short Madd + Self-Correction):**
   - Pronouncing clear nun instead of ikhfa in `أُنزِلَ` (Al-Baqarah 2:4), dropping qalqalah kubra on `أَحَدٌ` (Al-Ikhlas 112:1), or cutting a 4-count muttasil madd to 2 counts reveals the word with `.fq-word-tajweed-error` (amber/warning solid underline), increments the Tajweed counter, shows a ~3.5s live micro-toast (e.g. `إخفاء بغنة غير واضح · أُنزِلَ`), and logs it for the session summary.
   - Rewinding and repeating `أُنزِلَ` with proper ikhfa clears `.fq-word-tajweed-error` via `RevealGate` retry and decrements the live counter.
4. **Madd iwad at waqf vs. wasl:**
   - Before the fix, natural and deliberately shortened waqf on `2:79:15 قَلِيلٗاۖ` both selected the legal alternative and flagged. A repeat with final-vowel diagnostics estimated six 20 ms frames for both; fused CTC scores were `4.06` for the natural stop and `3.96` for the shortened stop. Wasl selected the canonical path and passed.
   - Regression coverage: neither final madd iwad shortening candidate is shown for a selected waqf form; an internal shortening in the same word and shortening in other forms remain detectable. Recheck live on the same verse before shipping, then remove the temporary development telemetry. No audio is uploaded or stored.
5. **Offline Fallback Gating (`needs_connection`):**
   - Device is offline and TajweedFormer lease is expired, **and** `isTilawaModelCached() && isTilawaOrtRuntimeCached()` is `true` → displays reconnect notice + working one-tap **"التبديل للتسميع العادي بدون إنترنت"** button that starts Tilawa immediately.
   - Device is offline and TajweedFormer is uncached/expired, **and** Tilawa is **not** cached → displays honest offline reconnect message + Retry button, with **no** broken Tilawa switch button.
6. **End-of-Session Summary Sheet:**
   - Stopping after reciting 25 words with 1 memorization error and 2 Tajweed remarks opens `MemorizationSessionSummarySheet` showing KPI counts (`25` words, `1` memorization, `2` Tajweed), filter tabs (`الكل` / `الحفظ` / `التجويد`), ordered word cards with Arabic/English explanations, working word-audio play & jump-to-word buttons, and the NPL-1.3 disclaimer.
7. **Connected recitation across ayah boundaries (Al-Haqqah 69:1–3, strict):**
   - Reading continuously through `69:1:1 ٱلۡحَآقَّةُ`, `69:2:2 ٱلۡحَآقَّةُ`, and into ayah 3 uses the cross-ayah wasl forms and produces no false `consonant_h_ha` warnings for the correctly pronounced final ت.
   - Stopping after ayah 3 uses its waqf form and does not produce a false ه/ت warning.
   - A deliberately pronounced ه instead of ت while continuing remains detectable when CTC confidence supports it.
   - The supplied `69:2:1` event was not itself flagged (`ctcTop` expected م); its displayed DOM word differed from the alignment text, so it is not treated as a second false Tajweed warning in this fix.
8. **Madd lazim length in strict mode (Al-Haqqah 69:1–3):**
   - The live recheck measured 138, 152 and 160 timing frames for the three holds (ratios 17.25, 19 and 20). All three were treated as 4 counts under the current 4/6 cut of 23.6 even when the reader deliberately prolonged the hold. Do not show any of these warnings while the provider's lazim status is `off`.
   - With lazim scoring enabled, a classified 4 against `[6]` is still reported in `strict`, a classified 6 is clean, and `medium` still gives no timing-based madd warning.
9. **Short words before a long hold (Al-Haqqah 69:2:1 and 69:3:3):**
   - Both instances of `مَا` aligned immediately but were judged as stops before the next `ٱلۡحَآقَّةُ` matched. The next match put the gap at only 240 ms and 120 ms, respectively. With ongoing speech, defer the judgment, then use next-word context when it matches.
   - Silence or end of take still flushes the judge queue. A known previous word omitted from the context (as with `69:3:3` before `69:3:4`) must not be scored as the target word's onset.
10. **Repeating and correcting a portion of an ayah:**
   - A reader who starts mid-ayah can return to its opening without earlier words becoming omissions; a reader can also return more than 20 words within the current ayah.
   - A reader at `3:27` can restart from the opening of `3:26`, and can rewind as far as two prior ayahs, without the abandoned forward cursor producing false wrong/omitted/skipped errors.
   - A repeated earlier phrase wins over a later forward match when its consecutive evidence is stronger or earlier; identical ambiguous phrases wait for disambiguating speech rather than prematurely marking errors.
   - Once the rewind path wins, emitted retries use the prior words' locations and the repeated occurrence's own timestamps. Pronunciation judging receives those timestamps plus only consecutive prior/next words from the selected rewind path, so a later short-vowel warning cannot inherit the abandoned forward occurrence's timing.
   - A repeated word with a persistent pronunciation or Tajweed error remains marked until the relevant acoustic check passes; a clean repeat clears it. Ordinary forward recitation and genuine omitted/skipped words remain detectable.

## Approved Diagnostics-First Investigation: False Omission at 3:28:3

**User approval (2026-12-18):** Add temporary development diagnostics, reproduce by live recitation, and decide the behavioral root fix only after reviewing the exported evidence. This phase must not change alignment, skip, omission, rewind, scoring, or state-transition behavior.

- The repeated failure reads `3:28:1` and `3:28:2` as matched, emits `skipped_passage` for `3:28:3 ٱلۡمُؤۡمِنُونَ`, marks it omitted, then matches `3:28:4`. Existing logs do not include enough decoded-stream or candidate evidence to distinguish token filtering, cursor consumption, word-boundary, candidate-ranking, or state-transition causes.
- Extend only the existing explicitly accessed development log and its existing export path. Capture bounded raw and filtered decoded tokens, settled-token boundary, chunk timestamps, current cursor and consumed-token positions, expected current reference units/forms, available word boundaries, direct and lookahead candidates with scores, and the reasons and before/after state for skip/omission transitions.
- Keep diagnostics development-only and in memory, with explicit per-field/per-entry bounds so a long recitation cannot create an unbounded log. Do not record audio, upload diagnostics, add persistent storage, expose new product UI, or broaden access beyond the existing development log export.
- Add targeted tests proving production builds do not collect the evidence, diagnostic payloads stay bounded, and exported decision entries contain the details needed to diagnose the false omission. The tests must also prove alignment outcomes are unchanged.
- Leave the existing development server on `localhost:3002` untouched. After implementation, the user will reproduce and export the log; no live confirmation is claimed in this phase.

## Files to Change

- `package.json` — add `@quran-lab/tajweedformer` (`4.1.x` pinned)
- `app/constants/offline.ts` — add `QURANLAB_SDK_HOSTS` matcher helper (`isQuranLabSdkUrl`) and `TAJWEEDFORMER_REF_INDEX_DB` constant
- `app/constants/recitation.ts` — add `MEMORIZATION_TAJWEED_ERROR_CLASS = "fq-word-tajweed-error"`, `QURANLAB_ATTRIBUTION_URL`, and Tajweed error class metadata
- `app/sw.ts` — register `NetworkOnly` rule ahead of `...defaultCache` for `isQuranLabSdkUrl(url)`
- `app/lib/recitation-tracker/types.ts` — extend `MistakeClass` with Tajweed rule classes (`madd_short`, `madd_long`, `tajweed_ghunna`, `tajweed_ikhfa`, `tajweed_idgham`, `tajweed_qalqalah`, `tajweed_tafkheem`), add `MistakeSeverity = "major" | "tajweed"`, `MemorizationEngineId = "tajweedformer" | "tilawa"`, `MistakeDetail` (localized rule key + expected/observed counts), `SessionSummaryData`, and `needs-connection` / `lease-expired` error codes
- `app/lib/recitation-tracker/tajweedformer-word-map.ts` — verified QDC word-location mapper for `model.reference.words()` across all 3 mushaf editions (`1`, `2`, `19`)
- `app/lib/recitation-tracker/tajweedformer-index.ts` — compact full-Quran phonetic trigram search index built from `model.reference` + IndexedDB persistence (`tajweedformer-ref-index-v1`, deferred write off first-inference window)
- `app/lib/recitation-tracker/tajweedformer-aligner.ts` — visible-page-first + full-Quran cold-start lock + forward banded DP streaming word aligner
- Existing TajweedFormer development-log implementation and export path — add bounded development-only false-omission evidence without changing alignment behavior
- `app/lib/recitation-tracker/tajweedformer-judge.ts` — 3-level strictness judge implementing fused LLR, timing-based madd ladder, `gem` / `attr_ghunna` / `attr_qalqalah` / `attr_tafkheem` heads, `model.calibration` thresholds, boundary-aware `waqf`/`wasl` form selection, and temporary final-long-vowel timing diagnostics
- `app/lib/recitation-tracker/tajweedformer-adapter.ts` — lazy-loaded `RecitationTrackerEngine` implementation wrapping `@quran-lab/tajweedformer`, attach reference `crossAyah` boundary forms, prefetch progress, cache removal (`removeModels` + IndexedDB index), and optional `sharing` bridge
- `docs/architecture/decisions/recitation.md` — document strict-mode madd lazim behavior alongside the existing TajweedFormer decision
- `app/lib/recitation-tracker/gate.ts` — preserve `severity` (`"major" | "tajweed"`) and mistake metadata through `RevealGate` confirm/resolve lifecycle so self-correction clears both error classes cleanly
- `app/lib/recitation-tracker/dom-controller.ts` — add imperative `.fq-word-tajweed-error` class management (lower precedence than `.fq-word-error`, higher than `.fq-word-hinted`/`.fq-word-current`) across all live `[data-fq-word]` copies
- `app/lib/recitation-tracker/index.ts` — export new TajweedFormer engine, types, and cache helpers
- `app/hooks/use-recitation-tracker.ts` — support engine selection, active mistake ledger + counts (low-frequency state updated only on mistake add/resolve), `lastMistake` for live micro-toast, `fallbackAvailable` cache probe, `sessionSummary` state on stop, lazy SDK-owned sharing state/actions, and the post-completed-take settled `sharing.ask()` lifecycle
- `app/contexts/MemorizationContext.tsx` — persist `engine` (`furqan:memorization-engine`), resolve default `"tajweedformer"` when `NEXT_PUBLIC_QURANLAB_KEY` is set (else `"tilawa"`), wire `switchToFallbackEngine()`, and expose live mistake counts, `latestMistake`, `sessionSummary`, flagged-word tap inspection, and sharing controls
- `app/components/recitation/MemorizationControlsBar.tsx` — add compact tappable live error counter pill (desktop rail + mobile/tablet), auto-fading live mistake micro-toast, and conditional one-tap offline Tilawa fallback button when `fallbackAvailable` is true
- `app/components/recitation/MemorizationSessionSummarySheet.tsx` — new polished end-of-session review sheet (KPI summary strip, segmented tabs, ordered error rows with word-audio playback & jump-to-word, NPL-1.3 disclaimer)
- `app/components/recitation/MemorizationWordFeedbackPopover.tsx` — concise popover/sheet shown when tapping a revealed flagged word during/after a session
- `app/components/recitation/MemorizationConsentDialog.tsx` — dynamic engine-aware copy (`~56 MB` TajweedFormer + NPL-1.3 attribution + updated Tajweed disclaimer vs Tilawa `~25 MB`/`~68 MB` tier selector + `CC BY 4.0`)
- `app/components/offline/OfflineMemorizationSection.tsx` — add Engine selector (`التجويد اللحظي` vs `تلاوة`), hide Tilawa Lite/Full tier row when TajweedFormer is selected, add optional Quran Lab recording-sharing toggle + delete action, and engine-aware cache status/clear button
- `app/components/QuranWord.tsx` — when a revealed word carries an active mistake during/right after memorization, allow tapping to inspect its mistake details cleanly without breaking `MarkModal`
- `app/globals.css` — add `.fq-word-tajweed-error` (`--warning` solid underline + reveal selectors + `prefers-reduced-motion`) ordered strictly between `.fq-word-hinted` and `.fq-word-error`
- `messages/ar.json`, `messages/en.json` — add all Arabic & English i18n keys (engine labels, Tajweed rule names/explanations, live counter/toast, session summary, cache-gated fallback error messages, NPL-1.3 disclaimer, sharing toggle)
- `docs/architecture/adr/0085-tajweedformer-v4-recitation-and-tajweed-engine.md`, `docs/architecture/decisions/recitation.md`, `docs/architecture/decisions/pwa.md`
- Unit tests (new + updated):
  - New: `tajweedformer-word-map.test.ts`, `tajweedformer-index.test.ts`, `tajweedformer-aligner.test.ts`, `tajweedformer-judge.test.ts`, `tajweedformer-adapter.test.ts`, `MemorizationSessionSummarySheet.test.tsx`
  - Extend `tajweedformer-adapter.test.ts` to assert that crossAyah next/previous forms attach only to the correct boundary words, and `tajweedformer-judge.test.ts` to cover wasl, waqf, a real wrong-letter wasl case, and strict-only 4-vs-6 madd lazim classification.
  - Updated (verified in Step 3b sweep): `gate.test.ts`, `dom-controller.test.ts`, `use-recitation-tracker.test.ts`, `MemorizationContext.test.tsx`, `MemorizationControlsBar.test.tsx`, `MemorizationConsentDialog.test.tsx`, `OfflineMemorizationSection.test.tsx`
  - Extend the existing TajweedFormer aligner/adapter/log-export coverage for production disablement, bounded diagnostic data, detailed skip/omission decisions, and unchanged alignment outcomes.

## Constraints

- **All ADR 0085 NPL-1.3 rules are non-negotiable** (no paywalls, teacher/non-fatwa disclaimer, no training/cross-license public benchmarks, on-device SDK only, zero server-side audio/output storage).
- **Preserve all ADR 0080 & #833/#843 performance invariants:** zero background pre-warming on reader routes, zero mount-time network requests (ADR 0049), synchronous gesture handling for iOS Safari, deferred IndexedDB index persistence off the first-inference window, and strictly imperative DOM highlight updates via live `querySelectorAll` (ADR 0021).
- **Preserve `app/sw.ts` ordering & `next.config.mjs`:** keep `NetworkOnly` rules for Quran Lab hosts ahead of `...defaultCache`, leave `globPublicPatterns` untouched, and never add COOP/COEP headers.
- **UI & Design compliance (`docs/design/design-principles.md`, `docs/standards/styling.md`, ADR 0081):** semantic Tailwind/CSS tokens only (`--destructive`, `--warning`, `--primary`, `--card`, `--muted`), zero raw hex or `amber-*` classes, `tailwindcss-animate` is not installed (use Radix `data-[state=open]`/`transition-*` only), `prefers-reduced-motion` honored, RTL/LTR logical properties (`ps-`/`pe-`/`ms-`/`me-`), `dir="rtl"` on Quran text, `44px` minimum touch targets, `fq-scroll-nice` on scroll containers.
- **No silent breakage of existing tests or env-less CI builds:** when `NEXT_PUBLIC_QURANLAB_KEY` is unset, default seamlessly to Tilawa so existing E2E/CI environments stay green.

## What NOT to Do

- **Do not** load `https://web.quranlab.ai/4/loader.js` or call `TajweedClient.create()` on mount, reader route entry, or idle timers (repeats the #833 mobile swipe regression).
- **Do not** offer an offline "Switch to Tilawa" fallback button without first verifying `isTilawaModelCached() && isTilawaOrtRuntimeCached()` (would fail immediately offline when Tilawa isn't downloaded).
- **Do not** run both `TajweedFormer V4` and `@tilawa/core` simultaneously in memory (bloats mobile/iOS Safari RAM).
- **Do not** implement interactive "Teacher/Sheikh pause & play audio" blocking mode in this task (explicitly deferred to a follow-up phase).
- **Do not** store TajweedFormer transcriptions, phonemes, or audio clips on Furqan's server or database (`furqan_app`).
- **Do not** rebuild the 6,236-verse phonetic search index synchronously on the critical startup path every cold start (must cache in IndexedDB and defer writes off the first-inference window, per #843).
- **Do not** add per-word React state down `QuranSafha` / `QuranWord` for `.fq-word-tajweed-error` (violates ADR 0021).
- **Do not** hardcode raw `amber-*` or hex colors for Tajweed underlines or badges (violates `docs/standards/styling.md` token contract across Light/Gold/Dark themes).
- **Do not** suppress all final ه/ت substitutions or add a special case for Surah Al-Haqqah; select the reference form from the actual waqf/wasl boundary and keep genuine CTC-supported errors reportable.
- **Do not** enable timing-based madd checks in medium mode or change the SDK `maddCuts` for any class other than the experimental strict-only lazim 4|6 cut.
- **Do not** delay word reveal or special-case `مَا`; gate only the scoring window while the next word is still being recognized.
- **Do not** implement a behavioral fix for the `3:28:3` false omission until a labelled live export identifies the actual failing stream and transition.

## Decisions Made

- **Single streaming engine (`TajweedFormer V4`) as default over dual-model (`@tilawa/core` + `HisnLabs/tajweed-v2`):** Verified live in-browser with real user recitation (Aal-Imran 3:33–34); single ~55.5 MB streaming engine avoids dual-runtime mobile RAM overhead, delivers real-time feedback during recitation, and ships a 1 MB reference pack (`model.reference`) with legal waqf/wasl forms and signed calibration (`model.calibration`).
- **Keep `@tilawa/core` as opt-in alternative & cache-verified offline fallback:** Mitigates external lease/origin risk without forcing users who never downloaded Tilawa into a broken offline fallback CTA.
- **Defer interactive "pause & play Sheikh voice" mode to a follow-up task:** Keeps Phase 1 focused on rock-solid continuous tracking, calibrated Tajweed detection, live error count/micro-toast, and an organized end-of-session review sheet.
- **Include optional Quran Lab recording sharing (`client.sharing.ask()` + Settings controls):** Cleanly honors the NPL-1.3 ecosystem contribution commitment while keeping learner consent strictly opt-in and never interrupting recitation. Installed SDK 4.1.2 confirms `isAvailable` is Quran Lab's global offering switch, `isOn` is the learner's persisted choice, `setOn(false)` aborts the active upload as far as the platform allows and removes the unsent queue, and `delete()` remains the authoritative "Delete what I shared" action; Furqan therefore stores no duplicate consent state and makes no anonymity claim about shared recordings.
- **Prefer no final madd iwad shortening warning to an unreliable warning:** Equal estimated final-vowel durations and reversed CTC score ordering in the repeated live comparison do not support a timing or CTC cutoff. Suppress only the matching site and class on the chosen legal form; never hardcode a word or location.
- **Resolve cross-ayah pronunciation from the reference boundary API:** The adapter currently loads `reference.words()` but does not expose `reference.crossAyah()`, although ADR 0085 already requires using it. Use SDK-provided boundary forms and `pausedAfter`; no new architectural decision or ADR is needed. The supplied Al-Haqqah logs verify two false consonant warnings at `69:1:1` and `69:2:2`; the `69:2:1` alignment/judge word-label discrepancy is diagnostic text only for this task because that event had no flagged rule and expected م.
- **Experimental lazim hold-time cuts (supersedes the next entry):** The earlier ratio cut of 9.5 was fitted on holds believed to be 4 counts that were actually 2. Labelled takes (2, 4, 6 counts) measured 0.6–0.96 s, 1.64–1.88 s and 2.8–3.0 s, while ratios overlapped for 4 vs 6 (11.75–20.5 vs 17.5–18.75). While the SDK keeps lazim `off`, strict classifies by absolute hold time (4 at 1300 ms, 6 at 2000 ms) and reports only a hold that is too short; medium stays off. Pace dependent, one reciter, needs more reciters.
- **No lazim duration warning without enabled calibration (superseded above):** The follow-up Al-Haqqah diagnostic showed that the local override of `lazimStatus: "off"` cannot distinguish the reported short and deliberately long holds. Respect the status rather than introducing a new threshold. Keep other madd checks intact.
- **Ambiguous ayah-end pause:** A later Al-Haqqah log showed a stop of about 960 ms with a pronounced ه judged as connected (threshold 1050 ms), flagging ت→ه. For ayah-end words, a 500–1050 ms gap now lets the waqf form compete with the cross-ayah wasl form on CTC evidence; the 1050 ms threshold itself is unchanged so ikhfa bridges stay connected.
- **Strict targets controlled tartil:** Absolute hold-time cuts assume about 0.5 s per harakah. Hadr readers choose a lower strictness level; no per-reciter pace tuning and no slower-than-tartil mode.
- **Opening-word madd baseline:** The first `ٱلۡحَآقَّةُ` of a session got no madd reading because it carries too few short vowels of its own for the median baseline, while later words were caught. For that reading only, borrow the neighbouring words' short-vowel spans from the same timing window; the running baseline is unchanged.
- **No omission before the first match:** A connected Al-Haqqah attempt locked late (ambiguous repeated `ٱلۡحَآقَّةُ`) and reported the opening `69:1:1` as omitted although it was recited. Until a word has matched in the lock, leading skipped words are unobserved rather than omitted; omission reporting starts after the first match (`hasMatched` in the aligner state).
- **Skip closing short-vowel deletion:** A later Al-Haqqah attempt reported the closing damma of `ٱلۡحَآقَّةُ` (69:1:1) as dropped in connected recitation. As with madd iwad, prefer no warning to an unreliable one; only the word's last unit is excluded, not inner vowels or substitutions.
- **Judge acoustic pauses, not decoding delays:** SDK chunk speech metadata can distinguish confirmed silence from a long word that has not matched yet. Use it to gate the no-next-word timeout; trust an actual next-word match for the measured gap.
- **Bounded rewind before forward error commitment:** Keep up to two prior ayahs available behind the streaming cursor. If settled tokens plausibly begin a prior phrase, wait for consecutive evidence instead of committing a forward wrong/omission; after disambiguation, emit retries at the selected prior locations and derive judge timing/context only from that repeated acoustic occurrence. This fixes live rewind failures without hardcoding Quran words or weakening genuine forward error detection.
- **Temporary waqf diagnostics:** For a short live comparison of connected and stopped recitation, log SDK chunk-level speech states and timestamps, boundary-gap inputs, madd span timestamps, and same-window acoustic scores for available reference forms. Keep this development-only, in the existing bounded in-memory log, without recording audio or changing scoring, pause detection, or calibrated thresholds. Treat chunk speech flags and form scores as evidence rather than proof of a stop; compare against labelled live takes before designing a general fix, then remove the diagnostics before shipping.
- **Step 3b Sweep findings:**
  - Confirmed `next.config.mjs` currently sets no CSP header, so Quran Lab's hosted frame/loader requires no CSP relaxation, while `app/sw.ts` requires explicit `NetworkOnly` rules for `*.quranlab.ai`, `*.tajweedformer.com`, and `*.r2.cloudflarestorage.com` ahead of `...defaultCache`.
  - Confirmed `app/globals.css` uses `:not(.fq-word-revealed):not(.fq-word-hinted):not(.fq-word-error)` across 4 selectors; all 4 plus the `prefers-reduced-motion` media query must include `.fq-word-tajweed-error`.
  - Confirmed 7 existing test files (`OfflineMemorizationSection.test.tsx`, `MemorizationConsentDialog.test.tsx`, `MemorizationControlsBar.test.tsx`, `MemorizationContext.test.tsx`, `use-recitation-tracker.test.ts`, `gate.test.ts`, `dom-controller.test.ts`) directly assert existing memorization UI/state behavior and are explicitly scheduled for coordinated updates in `Files to Change`.
  - Confirmed `isTilawaModelCached()` alone is insufficient for offline fallback — `isTilawaOrtRuntimeCached()` must also be checked so offline Tilawa launch never fails on a missing WASM runtime.

### Approved session review UI refinement

Redesign the session review sheet around the user's three categories: recall (wrong, omitted, added and skipped words), pronunciation (vowels and consonants) and tajweed (tajweed-severity findings and remaining rule findings). Keep Quran words prominent, organize mistakes by category and Quran location, use semantic theme tokens and explicit labels rather than color alone, provide localized counts, maintain audio and jump actions, keyboard/RTL/mobile accessibility, and retain existing empty and live-session behavior. Inspect the current settings sharing switch and explain its availability and idle requirements without claiming the SDK is available when it is not. Test classification, filters, navigation, translations, and rendering with targeted tests; review the UI iteratively where browser access permits. User approved implementation and requested direct execution and multiple design iterations.

### Proposed correction of false omissions after retry

Live diagnostic take for 3:34:1 recorded a `skipped_passage` when a single partial candidate three words ahead matched, followed 319 ms later by `omitted` at the same location after matching the next word. The user reports the omitted word was recited. Preserve this diagnostic stream as a bounded, audio-free replay fixture and investigate the cursor, token consumption, and anchor selection; require adequate settled, sequential evidence for skip/omission while preserving genuine omissions and retry behavior. Cover both 3:34:1 and genuine skip/omission paths with targeted tests and verify live; do not special-case words or lower thresholds globally. The pictured claim about an unheard noon in 3:34:7 cannot be traced to a flagged judge event in either supplied capped log. Inspect tanwin/wasl vs waqf and only present a letter-specific explanation when the actual selected form and diagnostic evidence support it; request a corresponding uncropped event if needed. Preserve the previously validated madd behavior and defer unrelated sharing investigation until its observed state is provided.

### Proposed rewind eligibility correction

User reports speech from an unseen prior page was treated as rewind while reading the next page. Rewind candidates must stay within the actual single mushaf page currently being read, even when a two-page spread is visible, and may not enter an ayah still hidden after starting the session. Gate candidates and retry/error emissions by page identity and reliable session reveal/read history; do not infer eligible history merely from preloaded reference verses or from their being on the screen. Keep genuine retries of already revealed/read words on the current page and normal forward page transitions; never reveal, move the cursor into, or create errors on an ineligible prior page or hidden ayah. Review initial mid-ayah acquisition, words straddling page/ayah boundaries, same-page previous ayah, spread layout, cross-page forward rollover, and session reset. Add meaningful aligner/adapter/gate tests including the reported scenario, no errors on hidden content, and retained valid rewind. Verify live, keep the active edition and RTL/LTR; preserve other ongoing work.

**User approval and additional requirement (2026-12-18):** Implement the rewind eligibility correction above. Global ambiguity search is for initial acquisition only; once reading is locked, prioritize the current sequential context for recurring phrases (e.g. 3:28–30) rather than stalling or searching hidden or previous-page matches. Preserve meaningful, eligible same-page self-correction and startup disambiguation. Reproduce with streaming tests; distinguish initial-acquisition ambiguity from local forward-versus-eligible-rewind ambiguity instead of simply disabling all ambiguity handling.

**Live regression after approved page-bound rewind change:** A session stalled at 3:31:7 after matching 3:31:6; the diagnostic stream grew from 184 to 418 tokens while cursor and consumed count remained fixed at 81/184 with no decisions. Investigate the new eligible/ineligible rewind waiting paths and cumulative buffer; restore bounded progress and recovery without returning to hidden content or previous page, retaining meaningful rewind and genuine error detection. Replay sanitized real streaming diagnostic data as a regression test, validate existing page-bound behavior, and retest live.

**Self-correction regression:** The user reports an error cannot be corrected after rewinding and reciting it correctly. Investigate the current page-bound eligibility history, error events, gate and judge resolution together. Ensure an actual attempted/revealed error on the current page can be retried and resolved with proper evidence, including wrong/omitted words and pronunciation/tajweed site re-evaluation; never open previously unseen hidden ayahs or past pages. Add realistic streaming regression tests and retain live testing; fix only confirmed failure paths.

**Follow-up live replay for alignment and false feedback:** The user's 3:33 session attributed the opening of a later word to two weakly matched words at the verse start, then emitted pronunciation and ghunna findings for those spans. It also stayed at 3:33:3 while one forward candidate awaited confirmation even after subsequent settled units contradicted it. In the existing approved scope for false error and stall recovery, require neighboring evidence before accepting weak forward matches and expire a lookahead hypothesis once its next word can be tested and fails. Replay the two recorded token windows, including a new correct attempt after the stale prefix. Preserve genuine confirmed omissions, eligible same-page retries, and the existing acoustic judge and madd checks.

**Follow-up live replay for a dropped decoded word:** At 3:33:2 the SDK produced no usable word match, followed by a shortened 3:33:3 and 3:33:4 and a clean 3:33:5. The first lookahead borrowed the opening token of the second word, so confirmation failed and Furqan incorrectly turned an uncertain decoder gap into a held wrong-word finding. In the approved false-error and stall recovery scope, compare neighboring boundaries for the nearest forward candidate. Resume only with three consecutive settled words when that recovery needs an approximate span. Leave the unrecognized word unverified and retryable on its page. Keep ordinary clean omission reporting and withhold pronunciation scoring on the approximate recovery spans.

### Proposed correction after the 3:37 replay

- At the first retained chunk, the forward cursor is on 3:37:8 and the model has already decoded the beginning of 3:37:1. The aligner labels it ineligible, waits about six more seconds, and discards that occurrence. After the last word of 3:37, a new restart is recognized as 3:37:1 but remains in the same wait branch through the end of the log, with 75 settled units pending and no retry event. The log starts after the first lock and omits the active single-page bounds and history, so it cannot prove which eligibility check excluded the word in this take.
- The spread integration derives rewind bounds from the reader's primary page container. The follower deliberately leaves the anchor in place when reading the already visible partner page. This can filter out valid session history on the actual reading page. Choose the visible page containing the last reliably aligned word, using exact word bounds on the active edition, and retain this selection at the end of a verse or page until forward reading genuinely crosses the boundary. Keep hidden verses and earlier physical pages ineligible.
- The 3:37:9 omission followed exact matches on 3:37:10–11. Before those anchors, the decoder produced one fragment covering unknown parts of two expected words. The current implementation can abstain only for the first skipped word and then judges the second omitted without a reliable boundary. Treat the whole ambiguous interval as unverified and reserve confirmed recall feedback for clearly localized omissions and replacements. Acoustically supported clean retries still resolve real errors.
- Give ineligible history waits a bounded exit when no additional speech or eligible continuation can resolve them. Replay both actual token windows. Test partner-page selection, end-of-page restart before the first next-page match, rejection once the reader has actually crossed, ambiguity spanning two words, genuine omissions and recovery from silence. Keep production changes pending user discussion and plan approval.

**User approval & implementation results (2026-12-18):** Approved and implemented focused regression fixes across `MemorizationContext.tsx`, `use-recitation-tracker.ts`, `types.ts`, `gate.ts`, `tajweedformer-aligner.ts`, and `tajweedformer-adapter.ts`:
- `getActiveMushafPageWordBounds(root, targetRef)` now selects the visible physical page container matching `targetRef` (last reliably matched word, falling back to initial lock evidence before the first match — never expected next cursor or reader anchor), checks only pre-mounted `panels[0]` on genuine forward rollover past the visible panel's last word, and never resolves hidden partner pages or `panels[2]`. `tajweedformer-adapter.ts` preserves last resolved page bounds only while the matched reference remains inside them during brief UI transitions and clears them immediately once forward matching crosses onto a new page; `stepLockedWordAlignment` also prunes prior-page eligibility mid-step on same-chunk crossings.
- In `stepLockedWordAlignment`, `k === 2` lookahead gaps containing spoken tokens (`startOffset >= 2` or confident onset on either word) now preserve the whole two-word interval as unverified (`unverifiedBeforeWords`) instead of abstaining only on the first word and calling the second omitted; genuine 1–2 word omissions (no spoken prefix), 1-word close replacements, and 3-word dropout recovery remain intact. `RawPositionUpdate.skipGapDetection` prevents `RevealGate.detectGap()` from synthesizing phantom `omitted_word` errors over TajweedFormer's unverified gaps while keeping Tilawa's gate behavior unchanged, and `RevealGate.resolveMarkedErrorsInPass()` now respects `deferPronunciationResolution` for judge `wrong_word` (`cons_sub`/`cons_del`) findings as well.
- `findIneligibleHistoryEvidence` now bounds waits via confirmed inter-word pauses (`>= 1050 ms`), sustained silence (`>= 1050 ms` with `speech === false`) or stalled decode (`>= 2000 ms`), and settled-word progress (`>= 3` consecutive ineligible words), discarding completed ineligible history while carrying `StreamAlignerState.ineligibleHistoryIndex` across chunks so short (`< 6` units) or slightly noisy (`0.78–0.89`) trailing ineligible words do not drop suppression and synthesize false `wrong_word` events, without consuming new continuations or hiding eligible rewinds; `pendingRewind` also tolerates up to 2 stray leading tokens before an eligible rewind start.
- Verified via targeted Vitest (7 files, 171 tests including both captured 3:37 replay token windows, partner-page double-spread & end-of-page restarts, prior-page rejection, ambiguous 2-word gap vs. genuine omissions/replacements, bounded silence wait, short/noisy progress-bound ineligible continuation + eligible handoff, and real `RevealGate` + `createMemorizationDomController` cursor/ledger checks), scoped ESLint, and `tsc --noEmit`. Live microphone recitation on Aal-Imran 3:37 (double spread 53–54 and rollover to 55) remains required for live confirmation.

### Proposed same-page resynchronization after a false nearby rewind

The user started at the beginning of the page and reports reading 3:37. In the retained log the engine was already held at 3:35:14, then accepted one 3:35:13 retry after the user spoke the shared prefix of 3:37:1. The next expected word at 3:35:14 did not match the continued speech and produced a false wrong-word event. The log begins after the initial divergence and does not establish whether 3:37 had already been revealed.

Investigate a bounded same-page recovery strategy for an already locked or held cursor using the recorded decoded units. Compare short-repeat, forward-continuation, and same-page resynchronization hypotheses using multiple consecutive words and their timestamps before committing a competing location; avoid accepting a one-word shared prefix as decisive while a viable longer alternative is being spoken. Recover forward only on strong sequential evidence within the actual reading page, preserving unmatched skipped spans as uncertain unless actual omission is demonstrable, and do not grant backward eligibility to unseen verses or prior pages. If reliable evidence is absent, avoid fabricated location and error. Include a bounded waiting/recovery policy, actual stream replay, repeated audio updates, legitimate nearby one-word correction, genuine omissions, correct cursor and event lifecycle, and no regression on page and madd rules. Do not infer live success from synthetic tests. User confirmed this plan and clarified that the expected word takes priority over an earlier word.

**Approved correction — next word first and same-page recovery:** The user confirms they read from the page start, reached 3:37, and the recognizer attributed the beginning of 3:37:1 to 3:35:13 then held at 3:35:14. Current expected speech takes precedence while its prefix remains plausible. If the cursor is stuck behind a clearly read sequence, recover inside the current physical page only after several consecutive settled words support one unique location. Keep skipped locations unverified, never infer omissions from the recovery gap, preserve real short retry, hidden/prior-page constraints and real omissions. Replay the captured decoded tokens plus actual reference forms, test streaming chunk boundaries and ambiguous phrases, and require a live microphone check.

**Implemented next-word priority and same-page recovery:** While a near retry may be a prefix of the current or a later word on the actual page, defer commitment until the candidate diverges or is confirmed. If held behind, a unique same-page sequence of three high-similarity settled words can restore forward tracking; keep the intervening words unverified. Bound candidate offsets and waiting, preserve normal forward page progression, and replay the repeated 3:37 phoneme stream from the live report. Live microphone verification remains required.

### Approved compact dev diagnostics, replay harness, and core bug fixes (2026-12-18)

**User approval (2026-12-18):** Implement a lossless development-only diagnostic bundle + offline replay harness together with the confirmed root-cause fixes across the aligner, adapter, judge, gate, hook ledger, and DOM controller:

1. **Compact lossless development trace & optional local audio capture (`tajweedformer-dev-trace.ts`, dev-only UI controls in `MemorizationControlsBar.tsx`):**
   - Strictly `NODE_ENV === "development"` only (zero production footprint, zero server routes or `furqan_app` storage, honoring ADR 0085 NPL-1.3; temporary dev tooling to be stripped before shipping).
   - Store incremental deduplicated decoded tokens, compact chunk timelines, aligner step decisions, judge inputs/outputs, `RevealGate` events, mistake ledger transitions, and user-triggered bug bookmarks (`window.__FQ_TF_DEBUG__` + dev-only controls in `MemorizationControlsBar` with Bookmark, optional local `MediaRecorder` toggle, and Save Bundle download of `fq-trace-*.json` + optional local `fq-audio-*.webm`).
   - Preserve existing `window.__FQ_TF_LOG__` bounded diagnostic behavior for backward compatibility with existing tests.
   - Export `replayDevTrace()` to replay saved JSON traces deterministically through `stepLockedWordAlignment` in Vitest regression tests.
2. **Unblock same-page forward catch-up & prioritize forward recovery (`tajweedformer-aligner.ts`, `tajweedformer-adapter.ts`, `gate.ts`, `types.ts`):**
   - Preserve a bounded 36-token settled sliding tail while held (`heldLocation !== null`) instead of trimming to 4–8 tokens, so three-word same-page recovery and delayed retries of `cur` actually have enough settled tokens to fire.
   - Allow unique 3-consecutive-word same-page forward recovery with per-word similarity `>= 0.84` and 3-word average `>= 0.88`, checked with priority over competing backward rewinds when held.
   - Emit `clearBlockedOnForwardRecovery: true` on verified same-page forward recovery so `RevealGate` clears any blocking `skipped_passage` error (`reason: "uncertain"`) instead of freezing the UI after recovery.
3. **Reliable self-correction & multi-mistake parity (`tajweedformer-adapter.ts`, `tajweedformer-judge.ts`, `gate.ts`, `use-recitation-tracker.ts`, `dom-controller.ts`):**
   - Flush queued retries of words carrying active mistakes after `900 ms` of SDK-reported silence (instead of waiting `3200 ms`), and evaluate any completed active-mistake retry already in `pendingJudgeQueue` before discarding abandoned forward items on a subsequent retry.
   - Report every clean evaluated CTC class (`cls !== bestFlag?.cls`) to `onEvaluatedSite` in `evaluateCalibratedWord` so fixing one class clears it even if a different class triggers.
   - Configure `RevealGate` with `maxRewindAyahs: 2` for TajweedFormer (keeping `1` default for Tilawa) to match `MAX_REWIND_PRIOR_AYAHS = 2`.
   - Track multiple independent mistakes per word location in `RevealGate` and `createMemorizationDomController`, and synchronize `useRecitationTracker`'s mistake ledger exclusively from gate-accepted `GateEvent`s (`error` / `resolve` by `id`) so unconfirmed/rejected events never pollute live counts or summaries, and resolving one mistake on a word preserves any remaining mistake on that same word.

### Approved live-trace fixes from 222-word Aal-Imran 3:33–46 session (2026-12-18)

**User approval (2026-12-18):** Based on the lossless trace + local audio review of the 222-word live session (`3:33–3:46`, `strict` mode), fix the confirmed code issues without hardcoding any word or verse:

1. **Continuous-speech gap gating for `pausedAfter` & idgham-tanwin `hasWaqfMaddIwad` (`tajweedformer-adapter.ts`, `tajweedformer-judge.ts`):**
   - Track SDK-reported speech/silence spans (`chunk.speech === false` vs `true`). When a long inter-word gap (`>= 1050 ms`, e.g. a 1.28 s tartil idgham-with-ghunna bridge on `وَكَهۡلٗا وَمِنَ`) has observed active speech across the gap and `< 350 ms` of reported silence, keep `pausedAfter = false` (`wasl`) instead of forcing a `waqf` form over a better-matching `wasl` form. Preserve existing timestamp-only fallback when `chunk.speech` is absent.
   - Extend `hasWaqfMaddIwad` to also recognize legal `waqf` `[...stem, aa]` replacing a `wasl` `[...stem, a]` form on a tanwin-fath word (`[\u064B\u08F0]`) where the following idgham removes the explicit `ن` from canonical units.
2. **Prevent cross-pause word gluing & support dropped soft glides (`tajweedformer-aligner.ts`):**
   - Reject single-word candidate spans in `bestMatchForWord` that bridge a non-sustained internal pause gap `>= 550 ms` (allowing sustained holds after long vowels `aa`/`ii`/`uu` and before nasals `ن`/`م`/`ں` so madd aared and ghunna mushaddadah stay intact). Prevents abandoned speech before a pause from gluing onto a rewind word (`3:42:1 وَإِذۡ`).
   - Allow `len - 2` slice lengths in `bestMatchForWord` for words with `len >= 6` (still gated by `threshold` and `consecutiveWordEvidence`) so dropped soft glides (e.g. `بِيَحۡيَىٰ` decoding 5 of 7 units) match without consuming the next word's onset, and allow `hasHighConfidenceCurrentWordPrefix` to inspect `tokens[1]` when `tokens[0]` is a single leftover vowel before the lookahead.
3. **Summary pronunciation classification & gentle streaming `cons_sub` floor (`MemorizationSessionSummarySheet.tsx`, `tajweedformer-judge.ts`):**
   - Classify judge `cons_sub` / `cons_del` / `vowel_*` / `short_to_long` / `long_to_short` findings under `pronunciation` ("التشكيل والنطق") even when `errorClass` falls back to `"wrong_word"`.
   - Set streaming `cons_sub` `minFloor` to `2.5` (modest `+0.41` margin over the offline `2.09` threshold) to filter borderline coarticulation (`2.30` on `لَكِ هَٰذَا`) while keeping genuine consonant substitutions caught.
4. **Dev-only audio lifecycle & UI clarity (`tajweedformer-adapter.ts`, `DevRecitationDiagnosticsChip.tsx`):**
   - Guarantee `stopDevAudioCapture()` runs in `finally` of the streaming chunk loop (covering silence timeout and runtime errors as well as manual `stop()`).
   - Keep `DevRecitationDiagnosticsChip` hidden until a recitation session starts (or a trace from a just-finished session exists), allow toggling dev audio capture live during recitation, and visually separate idle "armed" state from active live recording (`REC`).

### Approved live-trace fixes from Al-Baqarah 2:142–144 session (2026-12-19)

**User approval (2026-12-19):** Based on the live trace + audio review of Al-Baqarah `2:142–144` (`strict` mode):

1. **Next-word priority & 2-word requirement for non-adjacent rewinds (`tajweedformer-aligner.ts`):**
   - Never allow a single-word prior prefix (`candidate.count < 2`, e.g. `2:144:12 شَطْرَ`) to override a direct match on the current expected word (`2:144:20 شَطْرَهُۥ`); require `candidate.count >= 2 && candidate.count > forward.count`.
   - Remove the single-word `>= 6`-unit deep-rewind shortcut (`back >= 3`) when held so rewinding 3+ words back always requires two consecutive matched words (`m1` + `m2`), preventing recurring words like `ٱلَّذِينَ` from jumping back across ayahs (`2:143:33`).
2. **Preserve ayah-end `maybePausedAfter` competition & require zero silence for continuous-speech gap suppression (`tajweedformer-adapter.ts`):**
   - Require `silenceMs === 0` inside `[item.lastMs, nextItem.firstMs]` for `hasContinuousSpeechAcrossGap` (so a 1000 ms breath pause containing a 320 ms `speech: false` chunk on `2:143:45 رَّحِيمٌ` is not mistaken for continuous speech, while a 0 ms-silence idgham bridge like `وَكَهۡلٗا وَمِنَ` remains `wasl`).
   - Never let `continuousSpeechGap` suppress `maybePausedAfter`, so cross-ayah `waqf` and `wasl` forms always compete fairly on CTC likelihood whenever `gapToNextMs >= 500 ms`.

### Approved fixes from automated Al-Husary Murattal Page 2 (`2:1–5`) live test & sharing UX (2026-12-19)

**User approval (2026-12-19):** Based on running Mahmoud Khalil Al-Husary Murattal (`2:1–5`, `strict` mode) through the live on-device engine (0 model hallucinations, 0 omissions; 3 code issues identified) plus investigating Quran Lab recording sharing (`flags.contributions: false`, `flags.upload_trust.web: "off"` in signed `quranlab.config`):

1. **Exempt internal Madd Leen holds in `hasDisallowedInternalPauseGap` (`tajweedformer-aligner.ts`):**
   - Allow `>= 550 ms` intra-word token gaps on internal Madd Leen (`i >= start + 2 && i + 1 < end && prev.id === 31 && (cur.id === 28 || cur.id === 29)` — e.g. `2:2:4 رَيۡبَۛ` with 1.24 s hold between fatha and `ي`), while still rejecting word-boundary pre-pause fragments gluing onto `وَ...`/`يَ...` words.
2. **Prevent premature Madd Aared match before final consonant (`tajweedformer-aligner.ts`):**
   - When a direct match reaches the live stream frontier (`direct.endOffset === unconsumed.length`) with `similarity < 0.99`, `timing?.isSilence !== true`, the expected word ends in `[longVowel, finalConsonant]` (or `[longVowel, finalConsonant, shortVowel]`), and the last token of `unconsumed` is still that long vowel (within 3.5 s of the vowel's end), hold instead of committing early before the final consonant arrives (fixes `2:5:8 ٱلۡمُفۡلِحُونَ` matching on `uu` 1.7 s before `ن`).
3. **Preserve sustained Madd audio tails & map multi-letter Huruf Muqatta'ah via `stoppableAfter` (`tajweedformer-word-map.ts`, `tajweedformer-adapter.ts`, `tajweedformer-judge.ts`):**
   - Use `TajweedReferenceWord.stoppableAfter` (`false` between letter names of a muqatta'ah word) via `mapTajweedFormerVerseToFurqanWordNumbers` so all phonetic letters of a muqatta'ah word (e.g. `2:1` `ألف`/`لام`/`ميم`) map to their true QDC mushaf word (`2:1:1 الٓمٓ`) and subsequent words in ayahs like `10:1` align to their true QDC word numbers (`10:1:2`+). Keep `refWordByStreamKey` keyed by phonetic stream key `${surah}:${ayah}:${w.index}` and disambiguate grouped sub-word mistake IDs (`:p${index}`) so sub-words never overwrite each other's reference data or clear each other's mistakes.
   - Never mark `pausedAfter = true` when `item.refWord.stoppableAfter === false && nextItem !== undefined`.
   - When `useNext` is `false`, extend `rawNoNextEnd` past `item.lastMs + 460 ms` (up to `item.lastMs + 4000 ms`, still clamped strictly before `nextBoundaryMs`) when either `item.refWord.stoppableAfter === false` or the word has a multi-count madd / trailing long vowel with active speech continuing past `item.lastMs` (fixes `2:1:2` `الٓمٓ` 6-harakat Madd Lazim truncation and guards against clipping final consonants after long madds).
4. **Surface a small error alert when recording sharing is unavailable (`OfflineMemorizationSection.tsx`, `messages/ar.json`, `messages/en.json`):**
   - Render the unavailable sharing message (`sharingAvailability === "unavailable"`) as a compact `role="alert"` inline error (`text-destructive`) when Quran Lab disables sharing server-side, so attempting to enable sharing gives clear immediate feedback without implying a Furqan crash.
   - Re-run the automated Al-Husary Page 2 (`2:1–5`, cleanly trimmed before `2:6`) live test after these fixes and verify zero false positives (verified: 36/36 words judged, 0 errors).

### Approved fixes from automated Al-Husary Murattal Page 3 (`2:6–16`) live test (2026-12-19)

**User approval (2026-12-19):** Running Al-Husary Murattal across the dense 15-line Page 3 (`2:6–16`, 127 QDC words, `strict` mode) judged 123/127 words with 0 Tajweed and 0 pronunciation errors, and exposed 2 structural bugs (confirmed via raw head inspection on `2:7:1 خَتَمَ`, `2:7:8 أَبۡصَٰرِهِمۡ`, and `2:9:1–2 يُخَٰدِعُونَ ٱللَّهَ`):

1. **`inter1_log_probs` backfill during `log_probs` streaming blank-dropouts (`tajweedformer-adapter.ts`, `tajweedformer-judge.ts`):**
   - After an ayah silence (even with realistic `-62 dB` room tone), TajweedFormer V4's final `log_probs` head can temporarily output all blanks for `0.5–2.7 s` (`2:7:1 خَتَمَ`, `2:9:1–2 يُخَٰدِعُونَ ٱللَّهَ`) while `timing_log_probs` reports active speech (`chunk.speech === true`) and `inter1_log_probs` decodes every phoneme cleanly.
   - Add a pure helper `decodeInter1FallbackTokens` and an append-only, index-safe `inter1_log_probs` backfill in `tajweedformer-adapter.ts` that activates ONLY during confirmed `speech === true` windows where `log_probs` emits 0 unit tokens (either ongoing with a `320 ms` lag or immediately before an unconsumed wake-up `log_probs` token with a `120 ms` pre-handoff margin and same-id seam dedup) AND `inter1_log_probs` decodes `>= 2` tokens including `>= 1` consonant (never triggering on held vowels/ghunna or silence, and never inserting before `consumedTokens`).
   - Tag aligned words overlapping backfilled tokens with `usedInter1Fallback: true`, pass `logProbsDropout: true` to `evaluateCalibratedWord` in `tajweedformer-judge.ts` (skipping the corrupted blank `log_probs` CTC site check and selecting `activeForm` via `inter1LogProbs` while keeping timing/madd/ghunna/qalqalah/gem checks), and disable `usePrev`/`useNext` across any `usedInter1Fallback` neighbor so blank `log_probs` frames never poison adjacent words' 3-word CTC context.
2. **Allow continuous-speech intra-word gaps in `hasDisallowedInternalPauseGap` (`tajweedformer-aligner.ts`, `tajweedformer-adapter.ts`):**
   - Pass `hasContinuousSpeech: hasContinuousSpeechAcrossGap` through `StreamAlignmentTiming` into `bestMatchForWord` -> `hasDisallowedInternalPauseGap`.
   - Allow intra-word gaps `< 1200 ms` when `timing?.hasContinuousSpeech?.(prev.lastMs, cur.firstMs) === true` (zero silence chunks across the gap, fixing `2:7:8 أَبۡصَٰرِهِمۡ` where CTC dropped the held `aa` peak leaving a `600 ms` continuous-speech gap between `ص` and `ر`), while keeping all real pause-gap rejections (`speech === false` or fallback when `timing` is absent).
3. **Verification:** Targeted Vitest unit tests covering both fixes, `tsc --noEmit`, scoped ESLint, live re-run on Al-Husary Page 3 (`2:6–16`, stopping cleanly before WAV loop), and if Page 3 passes cleanly, live test on Al-Husary Page 4 (`2:17–24`). Verified Page 3: **127/127 words judged, 0 errors**.

### Approved fixes from automated Al-Husary Murattal Page 4 (`2:17–24`) live test (2026-12-19)

**User approval (2026-12-19):** Running Al-Husary Murattal across Page 4 (`2:17–24`, 134 QDC words, `strict` mode — including Al-Husary's real mid-ayah breath pause and 5-word repeat in `2:23`, which `deep_rewind_won` tracked cleanly) exposed 4 general code bugs behind all 7 reported errors:

1. **Try `len - 1` when `avail === len` for long words (`tajweedformer-aligner.ts`):**
   - In `bestMatchForWord`, when `avail === len && len >= 4`, also try `sliceLen = len - 1` (previously only tried when `avail >= len + 1`). Prevents a word with 1 dropped CTC token (e.g. `2:19:10 أَصَٰبِعَهُمۡ`, 10 spoken tokens vs 11 ref units) from stealing the opening consonant of the following short word (`2:19:11 فِيٓ`), which caused `2:19:11` to be falsely flagged as `omitted_word`.
2. **Wait for and preserve word-final Iqlab / ghunna nasal tails (`tajweedformer-aligner.ts`, `tajweedformer-adapter.ts`):**
   - Extend premature-frontier holding in `tajweedformer-aligner.ts` (`isPrematureMaddAaredMatch` / `isPrematureFinalSustainedMatch`) so words ending in `[shortVowel, nasal (25/26/30)]` (e.g. Iqlab `2:19:18 مُحِيطُۢ`) hold briefly (up to `1500 ms` while `isSilence !== true`) when the stream frontier is sitting on the short vowel before the nasal arrives.
   - Extend `hasSustainedMaddTail` in `tajweedformer-adapter.ts` to include words with word-final `ghunna` (`flags[last]?.ghunna`) or trailing nasal (`25/26/30`), so `ctxEndMs` and `timingEnd` follow contiguous active speech up to `nextBoundaryMs` instead of clipping Iqlab/Ikhfa/Idgham nasals at `item.lastMs + 460 ms`.
3. **Allow acoustic `wasl`/`waqf` competition on `500–1800 ms` connected bridges (`tajweedformer-adapter.ts`):**
   - When `nextItem !== undefined` (the reciter continued directly into the next word), only force hard `pausedAfter = true` (which bans `wasl` forms) when `gapToNextMs >= 1800 ms` OR actual SDK-reported silence across `[item.lastMs, nextItem.firstMs]` reaches `>= 1050 ms`. For `500 ms <= gapToNextMs < 1800 ms` without >= 1050 ms of confirmed silence (e.g. tartil mushaddadah/idgham bridges `2:21:1 يَٰٓأَيُّهَا ٱلنَّاسُ` and `2:23:10 بِسُورَةٖ مِّن`), keep `pausedAfter = false` and `maybePausedAfter = true` so `wasl` and `waqf` compete fairly on acoustic log-likelihood.
4. **Defer `nearRewind` when `unconsumed` is still a plausible prefix of `cur` (`tajweedformer-aligner.ts`):**
   - Before committing `nearRewind` (`back <= 2`) when `!atEnd`, `timing?.isSilence !== true`, and `unconsumed` starting at `nearRewind.match.startOffset` is shorter than `cur` and is still a plausible prefix of `cur` (e.g. `2:23:11 مِّن` `[25, 32]` matching the opening `[25, 32]` of `2:23:12 مِّثۡلِهِۦ`), hold and wait for `cur` to finish or diverge rather than stealing `cur`'s opening tokens (next-word priority).
5. **Restrict nasal-hold intra-word gap exemption to words containing that nasal (`tajweedformer-aligner.ts`):**
   - Pass `cand.units` into `hasDisallowedInternalPauseGap` and exempt `NASAL_HOLD_TOKEN_IDS.has(cur.id)` ONLY when `candUnits.includes(cur.id)`. Prevents a non-nasal word (`2:23:10 بِسُورَةٖ`) from bridging a 1.56 s gap to swallow the next word's opening nasal (`2:23:11 مِّن`) on Al-Husary's mid-ayah repeat.
6. **Verification:** Targeted Vitest unit tests covering all 5 fixes, `tsc --noEmit`, scoped ESLint, and live re-run on Al-Husary Page 4 (`2:17–24`).

### Approved 4-model consensus on Tajweed error-detection standards & correctness fixes (2026-12-19)

**User approval (2026-12-19):** After 2 rounds of cross-examination across 4 models (`Antigravity`, `gpt-6.2-sol`, `claude-opus-5.5`, `deepseek-v4.1-flash-free`) grounded in live `calibration.json` (`v4.0.0 / c16_l64 / strict`), Al-Husary Murattal replays (Pages 2–5 + Surah Al-Qamar Page 529, 560 words), and live user mic traces (`telawat/1` & `telawat/2`), all 4 models reached unanimous consensus on restoring deliberate Qalqalah & Ghunna recall while fixing the remaining precision bugs (`2:17:16 لَّا`, `54:10:4 مَغۡلُوبٞ`) and internal judge correctness bugs:

1. **Qalqalah (`tajweedformer-judge.ts`):**
   - Use the exact Quran Lab SDK scoring window `[e + 2, e + 14)` (20 ms `attr_qalqalah` frames, `e` = end-exclusive consonant span boundary), computing `B = mean(P(sughra) + P(kubra))` and flagging iff `B < calibration.qalqalahTau` (`0.2646` on live `v4.0.0 / c16_l64 / strict`).
   - Delete both leniency vetoes: `ctcHeardBounce` and `maxBurst < calibration.qalqalahTau * 1.6`. Do not add shift-jitter or peak rescue bands.
   - Select sites from `flags[refU].qalqalahSite` mapped onto `activePath`, plus the final qalqalah letter as kubra when `activeForm.end === "waqf"` (fallback to `QALQALAH_LETTER_IDS` + no following vowel only when `flags` is absent).
   - Abstain (neither flag nor `reportEvaluatedSite`) when all 12 frames are unavailable (`e + 14 > qalqalahHead.frames`) or head coverage is incomplete.
   - If CTC `bestFlag` is `vowel_ins` on the exact same site index, emit only the CTC finding to avoid double-flagging the same letter.
2. **Ghunna / Ikhfa / Idgham / Iqlab (`tajweedformer-judge.ts`):**
   - Tighten the inspection window to `[sp.startFrame - 2, sp.endFrame + 2]` (for word-final `kind 3/4` in wasl, extend end to `nextWordFirstSpan.startFrame + 2`, or to the trusted next-word onset when `nextU.length === 0`).
   - Phase 1 live rule (ship immediately): flag iff the **longest contiguous run** of `1 - P(none) >= 0.40` is shorter than **5 frames (100 ms)** (fixed 5 frames; tempo normalization deferred).
   - Delete the `isHeadBlindWordEndIkhfa` (`maxNasal === 0`) bypass; replace with head-coverage abstention.
   - Skip word-final cross-word `kind 3/4` when `pausedAfter || activeForm.end === "waqf"` (paired with the `waqfPossible` mid-ayah fix below).
   - Abstain (no flag, no `reportEvaluatedSite`) when word-final `kind 3/4` in wasl has no next-word onset or incomplete head coverage.
   - **Parallel `pOblig` replay gate (same pass — verified & activated 2026-12-19):** Empirical replay on Al-Husary Pages 2, 4 & 529 (64/64 scored Ghunna sites, 0 abstained, 0 flagged) showed `pPlainMean <= 0.015` across all sites and `pObligRun === longestRun` on the shortest sites (`min = 5`, 61/64 sites `>= 8`). Live Ghunna detection is therefore switched to `pOblig = P(geminate) + P(ikhfa) + P(idgham) >= 0.50` for `>= 5` contiguous frames (100 ms) whenever the full 5-class head is present, closing the plain-nasal/Izhar loophole with zero Al-Husary precision cost.
3. **Audio-tail & `useNext` boundary separation (`tajweedformer-adapter.ts`, `tajweedformer-judge.ts`):**
   - Separate trusted next-word onset (`audioBoundaryMs` from `nextItem.firstMs`, `retryBoundaryMs`, or corroborated unconsumed tokens) from CTC `useNext`, clamping target audio unconditionally even when `useNext === false` or during flush (fixes `2:17:16 لَّا`).
   - Exclude plain `fixed2` trailing long vowels from `hasSustainedMaddTail`; extend past normal padding only for multi-count madd (`lazim`, `muttasil`, `free`), `cannotPauseAfter` (`stoppableAfter === false`), or word-final nasals/ghunna.
   - For connected word-final `kind 3/4` ghunna/ikhfa/idgham (`54:10:4 مَغۡلُوبٞ`), extend the nasal/ghunna evidence window to the trusted next-word onset (`audioBoundaryMs`) ignoring a single quiet `speech: false` chunk mid-ikhfa, while keeping the `4800 ms` CTC `useNext` cap intact (and adding a `<= 950 ms` gap guard). Abstain when no trusted next onset exists.
   - Defer the 2-frame Viterbi foreign-onset cut.
4. **Judge & adapter correctness fixes (`tajweedformer-judge.ts`, `tajweedformer-adapter.ts`):**
   - **Multi-class `evaluatedClasses`:** Track all CTC classes that crossed threshold (`flaggedClasses`) rather than only the single displayed `bestFlag.cls`, and only report a class clean (`reportEvaluatedSite`) when evaluated AND not flagged.
   - **Mid-ayah `waqfPossible` & `madd` waqf promotion:** Allow legal waqf forms to compete whenever `maybePausedAfter === true` at any stoppable word boundary (not only `crossAyahWasl`), and key `madd` Aared waqf promotion on `pausedAfter || activeForm.end === "waqf"` instead of `pausedAfter` alone.
   - **`sliceHeadWindow` contiguity & coverage check:** Validate segment continuity and boundary coverage (including rolling-buffer eviction past the 100-segment cap) and return `null` on gaps so abstention rules never score spliced/missing audio.
   - **`attr_ghunna` fallback `frameMs`:** Fix `recordChunkHeads` fallback from `40` to `20` ms for `attr_ghunna`.
   - **Fail-closed `parseCalibrationConfig(null/invalid)`:** Default rule statuses (`qalqalahStatus`, `geminationStatus`, `lazimStatus`) to `"off"` when signed calibration is absent or invalid (keep explicit test fixtures in unit tests).
   - **Honor `geminationStatus: "off"`:** Do not override Quran Lab's signed calibration; document that strict mode on this build does not run the standalone Shadda head beyond CTC `cons_*`.
   - **Explicitly deferred:** CTC `minFloor` changes (keep current floors and log margins until paired deliberate-error recordings exist), `fullPath > 52` target-only CTC fallback (log unverified instead), tempo-normalized Ghunna, whole-take `session.finish()` judge wiring, and legacy judge removal.
5. **Verification:** Targeted Vitest unit tests covering every fix above, `tsc --noEmit`, scoped ESLint, and live Al-Husary Murattal replay across Pages 2–5 + Surah Al-Qamar Page 529 (verifying `2:17:16 لَّا` and `54:10:4 مَغۡلُوبٞ` resolved, zero regressions on `2:1 الٓمٓ`, `2:5:8`, `2:19:18`, and measuring `pObligRun` distribution before deciding the `pOblig` switch).

### Approved fixes from live mic traces `telawat/3` & `telawat/4` (2026-12-19)

**User approval (2026-12-19):** Live user recordings of Surah Al-Ikhlas & Surah Al-Falaq (`telawat/3` & `telawat/4`) exposed three concrete issues and empirically confirmed one upstream model limitation:

1. **Brief ayah-end & mid-ayah stops ("الوقفة الخفيفة") (`tajweedformer-adapter.ts`, `tajweedformer-judge.ts`):**
   - Natural brief stops at ayah ends in `telawat/3` measured `240–480 ms` (`112:1:4 أَحَدٌ` `360 ms`, `waqfLL = -11.52` vs `waslLL = -30.04`), which fell below `MAYBE_WAQF_PAUSE_MS = 500 ms` and forced `wasl` (`أَحَدُنِ`), causing false `"لم يُسمَع حرف «ن»"` flags and preventing Qalqalah Kubra site eligibility.
   - Lower the ambiguous-stop threshold at ayah ends (`isAyahEnd`: cross-ayah form present or `nextItem.word.ayah !== item.word.ayah`) to `AYAH_END_MAYBE_WAQF_PAUSE_MS = 180 ms`, and at mid-ayah stoppable boundaries to `MID_AYAH_MAYBE_WAQF_PAUSE_MS = 300 ms` with a `2.0`-nat acoustic margin (`waqfMargin`) when `gapToNextMs < 500 ms` mid-ayah so connected hesitations never falsely flip to `waqf`.
   - Order `candidateForms` so `expectedEnd` (`wasl` when `!pausedAfter`, `waqf` when `pausedAfter`) is always evaluated first so ties preserve the expected boundary.
2. **Immediate Mic button loading spinner (`use-recitation-tracker.ts`, `MemorizationControlsBar.tsx`):**
   - Emit `updateStatus("warming-up")` synchronously at the start of `useRecitationTracker.start()` before `await activeEngine.start(...)` so the bar switches immediately on click while `loader.js` / client / storage / model initialize (still transitioning seamlessly to `"downloading"` with percentage progress if the model isn't cached).
   - Replace the static `<Mic>` icon (desktop rail) and static grey dot (mobile/tablet) during `status === "warming-up"` with a spinning `Loader2` indicator (`animate-spin motion-reduce:animate-none`) until `status === "listening"`.
3. **Word-final Qalqalah window & end-of-take scoring + upstream Kubra limitation (`tajweedformer-adapter.ts`, `tajweedformer-judge.ts`):**
   - Widen `qalqalahEnd` to `Math.max(timingEnd + 320, item.lastMs + 760)` so word-final waqf stops retain the full `[e+2, e+14)` window when `useNext === false`, and pass `isEndOfTake: forceAll` so confirmed end-of-take flushes score `[e+2, min(frames, e+14))` when at least 4 frames are available.
   - **Empirical upstream limitation (no workaround added per user decision):** Raw `MessageChannel` inspection of `@quran-lab/tajweedformer` (`v4.0.0`, `qalqalahStatus: "experimental"`) on `telawat/4` proved the neural `attr_qalqalah` head itself outputs `kubra = 0.92–0.99` across 240+ ms of silence after dry, un-qalqalahed word-final stops (`أَحَدْ`, `يُولَدْ`, `ٱلۡعُقَدْ`), whereas mid-word Qalqalah Sughra (`telawat/2`) drops cleanly to `0.058–0.179`. Leave Qalqalah Kubra on the upstream head until Quran Lab ships a calibrated fix.

### Approved fix from live mic trace `telawat/5` — Madd 'Iwad & closing long-vowel deletion (2026-12-19)

**User approval (2026-12-19):** Stopping with sukun on `3:113:2 سَوَآءٗۗ` (`سَوَاءْ` instead of Madd 'Iwad `سَوَاءَا`) in `telawat/5` went unflagged due to two compounding issues:

1. **Closing long-vowel deletion bug (`tajweedformer-judge.ts`):**
   - `isClosingShortVowel` used `isV && wp === finalSite` (`VOWEL_CLASS_IDS`, which includes long vowels `34/35/36`) instead of `SHORT_VOWEL_IDS.has(orig) && wp === finalSite`. This accidentally disabled `vowel_del` on every word ending in a long vowel, including waqf Madd 'Iwad (`سَوَاءَا`, `عَلِيمَا`) where dropping `aa` scored `fused = +4.54`.
   - Fix `isClosingShortVowel` to check `SHORT_VOWEL_IDS.has(orig) && wp === finalSite`.
2. **Idgham-tanwin-fathah `wasl` sukun check (`tajweedformer-judge.ts`):**
   - On an idgham-tanwin-fathah word (`سَوَآءٗۗ مِّنۡ`, `أَبَشَرٗا مِّنَّا`), `wasl` omits `ن` and ends in short `a` (`31`) while `waqf` ends in Madd 'Iwad `aa` (`34`) — neither legal form allows sukun. On a brief stop (`~720 ms` in `telawat/5`, below `WAQF_PAUSE_MS` and SDK VAD hangover), `wasl` outscores `waqf` when the reciter drops the vowel (`-9.49` vs `-11.97`), and `isClosingShortVowel` suppressed `vowel_del` on `a` (`fused = +2.46..+2.64`).
   - Detect `hasIdghamTanwinWasl` (`activeForm.end !== "waqf"`, `activePath[finalSite] === FATHA_TOKEN_ID`, and a legal `waqf` form in `forms` shares the identical prefix with final `ALIF_MADD_TOKEN_ID` plus tanwin fathah mark in `uthmaniText`) and allow `vowel_del` at `wp === finalSite` with an explicit `minFloor = 1.8` so natural connected coarticulation never false-flags while stopping with sukun is caught.
3. **Arabic grammatical polish (`mistake-copy.ts`):**
   - Use masculine verb `سقط` for long vowels (`aa`/`ii`/`uu`, e.g., `سقط مد الألف على حرف «ء» أثناء النطق.`) and keep feminine `سقطت` for short vowels (`a`/`i`/`u`).
4. **Verification:** Targeted Vitest unit tests (`tajweedformer-judge.test.ts`), `tsc --noEmit`, scoped ESLint, live replay of `telawat/5` (confirming `3:113:2 سَوَآءٗۗ` is flagged) and regression replays of `telawat/3` and Al-Husary Murattal (`page2`, `page4`, `qamar_p529`) confirming zero false positives.

### Approved fixes from live mic trace `telawat/6` — Surah An-Naba Madd 'Iwad hallucination & cross-pause bleed (2026-12-19)

**User approval (2026-12-19):** Live recitation of Surah An-Naba (`78:17–24`, `telawat/6`) intentionally dropping the final alif (Madd 'Iwad) on all 8 ayah endings (`مِيقَٰتٗا`, `أَفۡوَاجٗا`, `أَبۡوَٰبٗا`, `سَرَابًا`, `مِرۡصَادٗا`, `مَـَٔابٗا`, `أَحۡقَابٗا`, `شَرَابًا`) exposed three concrete defects:

1. **Use acoustic `inter1_log_probs` for waqf Madd 'Iwad `vowel_del` (`tajweedformer-judge.ts`):**
   - On rhyming Quranic Madd 'Iwad endings, final `log_probs` hallucinates `aa` (`0.73–0.87`) during dead silence (`rms = 0.0001`), giving `dLp = -0.97 to -2.99` on 7 of 8 dropped words and drowning out `inter1_log_probs` (`dI1 = +4.11 to +5.70` on all 8 dropped words vs `-0.80 to -4.04` on Al-Husary's correct waqf Madd 'Iwad).
   - For `hasWaqfMaddIwad && wp === finalSite && cls === "vowel_del"`, evaluate with `alphaOverride = 0` (`inter1_log_probs`) and `minFloorOverride = 3.0`, cleanly separating dropped Madd 'Iwad (`+4.11..+5.70`) from pronounced Madd 'Iwad (`<= -0.80`).
2. **Do not let long vowels bridge confirmed inter-word silence (`tajweedformer-aligner.ts`):**
   - `hasDisallowedInternalPauseGap` previously exempted `LONG_VOWEL_TOKEN_IDS.has(prev.id)` unconditionally, letting `78:17:5 مِيقَٰتٗا` jump a `1,160 ms` gap containing confirmed silence (`speech = false`) to steal `ي a` from `78:18:1 يَوۡمَ` (false `omitted_word`).
   - Require continuous speech (`!timing?.hasContinuousSpeech || timing.hasContinuousSpeech(prev.lastMs, cur.firstMs)`) for the long-vowel intra-word gap exemption so genuine held madds still pass while inter-ayah pauses reject cross-word token theft.
3. **Preserve post-silence acoustic onset in `ctxStartMs` (`tajweedformer-adapter.ts`):**
   - When `!usePrev` (e.g., `78:23:1 لَّٰبِثِينَ` after a `2.5 s` pause where post-silence wake-up delayed the first decoded token), fixed `item.firstMs - 360` clipped off the word's opening consonant (`34240..34560 ms`) and triggered a false `cons_del` on `ل`.
   - Extend `ctxStartMs` back to `findSpeechRunStartMs(chunkSpeechIntervals, item.firstMs) - 40` (bounded to `item.firstMs - 960` and strictly `>= (prevJudgedWord?.lastMs ?? 0) + 40`) when `!usePrev`.
4. **Verification:** Targeted Vitest unit tests (`tajweedformer-judge.test.ts`, `tajweedformer-aligner.test.ts`, `tajweedformer-adapter.test.ts`), `tsc --noEmit`, scoped ESLint, live replay of `telawat/6` (confirming all 8 dropped Madd 'Iwad words flag with zero false errors on following words) and regression replays of Al-Husary waqf Madd 'Iwad (`2:10:6`, `2:25:27`, `2:26:28`, `2:26:34`) + `telawat/5` + `telawat/3`.

### Approved UX, audio cues, summary & dev-tooling polish (2026-12-19)

**User approval (2026-12-19):** Five UX and developer-ergonomics improvements for the live memorization experience:

1. **Mobile bar layout & button alignment (`MemorizationControlsBar.tsx`, `globals.css`):**
   - Replace the lopsided `<1367px` layout with a flat single flex row (`flex flex-row items-center justify-between gap-1.5 max-w-[400px]` while listening with no blocking error) hiding `.fq-rail-lead` on `<1367px` and flattening `.fq-rail-transport` / `.fq-rail-utils` via `contents` so all 5–6 controls share equal gaps with zero overlap on narrow 360px phones (explicit mobile `order-1`..`order-6`: wave, Hint, Show/Hide, Stop, Error Counter, Strictness; uniform `36px` heights).
   - Harmonize the error counter pill (`h-9 min-w-[36px]`, subtle border/surface) and strictness toggle (`size-9`, calm subtle ring/tint rather than a heavy filled blob competing with the live state indicator).
   - Preserve the `>= 1367px` vertical desktop rail (`.fq-recitation-bar-rail`) unchanged in structure.
2. **Circular reactive emerald audio wave (`MemorizationListeningWave.tsx`, `MemorizationControlsBar.tsx`, `use-recitation-tracker.ts`, `MemorizationContext.tsx`):**
   - Replace the static green dot (mobile/tablet) and pulsing `<Mic>` icon (desktop rail) while `status === "listening"` with a calm circular emerald audio-wave indicator (`MemorizationListeningWave`) featuring concentric breathing wave rings + reactive circular waveform motion driven directly via `requestAnimationFrame` DOM `transform`/`opacity` updates (zero React re-renders) solely from the tracker's `subscribeAudioLevel` stream (never opening a second `getUserMedia` stream; switching to `--destructive` on `blockedError`, skipping hidden breakpoint instances, and collapsing cleanly under `prefers-reduced-motion: reduce` including live preference changes).
3. **Self-corrected mistakes preserved in Session Summary (`types.ts`, `use-recitation-tracker.ts`, `MemorizationSessionSummarySheet.tsx`, `messages/{ar,en}.json`):**
   - Add optional `resolved?: boolean` and `resolvedReason?: GateResolveReason` on `ActiveMistake`.
   - Maintain a `resolvedMistakeLedgerRef` in `useRecitationTracker`: when a mistake resolves via genuine self-correction (`reason === "self-corrected" || reason === "retry"`), clear it from the mushaf underline and active `mistakeCounts` as before, while archiving it with `resolved: true` so `buildSessionSummary` includes it in its original category alongside an emerald `تم التصحيح` / `Corrected` badge (`memorization.summary.corrected`). Re-triggering the same mistake clears the archived copy so duplicates never appear.
4. **Calm, subtle Web Audio interactive cues (`sound-cues.ts`, `MemorizationContext.tsx`):**
   - Refine `start` and `stop` chimes to a softer, warmer envelope, and add ultra-gentle, low-gain synthesized cues for `"mistake"`, `"corrected"`, and `"hint"`, with per-cue cooldown debouncing (`>= 900 ms` on mistake/corrected, `250 ms` on hint) so rapid events never stack or distract during recitation.
5. **Comment out dev console logs & hide dev diagnostics chip when idle (`tajweedformer-adapter.ts`, `DevRecitationDiagnosticsChip.tsx`):**
   - Comment out `console.info` calls in `initDevLog` / `pushDevLog` so they stay easy to re-enable while keeping `window.__FQ_TF_LOG__` and trace bundle export intact.
   - Gate `DevRecitationDiagnosticsChip` strictly on `status !== "idle"` so the dev recording pill is completely hidden whenever no recitation session is active (while keeping the `Alt+S` hotkey active to export the latest trace if needed).
6. **Verification:** Targeted Vitest tests (`sound-cues.test.ts`, `MemorizationControlsBar.test.tsx`, `MemorizationSessionSummarySheet.test.tsx`, `use-recitation-tracker.test.ts`, `DevRecitationDiagnosticsChip.test.tsx`), `tsc --noEmit`, scoped ESLint, `graphify update .`, and Playwright mobile-viewport visual inspection on `http://localhost:3002`.

### Deferred items & code-review bug fixes (2026-12-20)

- **Deferred:** `attr_tafkheem` feedback remains disabled until acoustically calibrated to avoid false positives; one-time full-Quran trigram index construction runs on first free-mode acquisition and persists asynchronously to IndexedDB (Web Worker offload deferred unless real mobile stalls are observed). `DevRecitationDiagnosticsChip` remains dev-only and hidden while idle until final ship cleanup.
- **Bug fixes from dual `/review-fq-work` pass:**
  1. Remove duplicate `getUserMedia` / `AudioContext` from `MemorizationListeningWave.tsx`; drive purely from `subscribeLevel`, pause hidden breakpoint instances via `ResizeObserver`/`resize`, and react to live `prefers-reduced-motion` changes.
  2. Cache `https://web.quranlab.ai/4/loader.js` (and pinned `/4/loader@*.js`) via `StaleWhileRevalidate` (`QURANLAB_LOADER_CACHE_NAME`) in `app/sw.ts` ahead of the `NetworkOnly` rule for all other Quran Lab SDK hosts.
  3. Hydrate SDK sharing state on Settings mount (`refreshSharing`), disable the toggle while `sharingAvailability === "unknown"`, and disable/deselect Live Tajweed when `NEXT_PUBLIC_QURANLAB_KEY` is unset.
  4. Drain final chunk emitted during `session.finish()` before cancelling in `tajweedformer-adapter.ts`, notify hook on unexpected SDK take termination, and keep multi-surah `scope === "page"` constrained to all surahs in `pageBounds` (including intervening surahs such as Al-Falaq on page 604).
  5. Clear TajweedFormer models even after reload (lazily instantiating engine when needed), stop Tilawa cache-clear from deleting TajweedFormer's cache marker, match offline fallback start tier to the actually cached Tilawa tier, and live-refresh an open summary sheet.
  6. Guard `dom-controller.ts` fallback underline clearing by severity/active ID so resolving a superseded major finding never clears a newer major or active Tajweed underline.
  7. Extract shared `useWordAudioPlayer` hook (guarding superseded clips against clearing active playing state), fix `Escape` dismissal stopping audio in `MemorizationWordFeedbackPopover.tsx`, replace Tailwind v4-only `shadow-2xs` / `/12` classes and O(n²) `indexOf` in `MemorizationSessionSummarySheet.tsx`, jump to `mistake.pageNumber` (with `data-fq-word-page`) for split verses and open post-session feedback popover via `detail.mistake`, and clear failed fetch promises in `uthmani-word-lookup.ts` so retries recover after reconnecting.





