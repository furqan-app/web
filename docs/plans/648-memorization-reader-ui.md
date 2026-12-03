---
title: "Reader UI: Memorization Mode Styling & Zero-Reflow Word Masking/Revealing"
type: feature
date: 2026-12-02
status: implemented
area: recitation
issue: 648
adr: [0021, 0023, 0080]
---

# Reader UI: Memorization Mode Styling & Zero-Reflow Word Masking/Revealing

## Summary

Implement client-side Tarteel-parity memorization styling (`data-fq-memorization="active"`, zero-reflow `opacity: 0` on `.fq-qword > span`, `.fq-word-revealed`, `.fq-word-hinted`, `.fq-word-error`) and an imperative multi-panel DOM controller (`app/lib/recitation-tracker/dom-controller.ts`) driven by `#647`'s `GateEvent` stream without React re-renders down `QuranSafha`/`QuranWord` or changes to static page generation.

## Approach

### CSS State & Zero-Reflow Contract (`app/constants/recitation.ts`, `app/globals.css`)
- Export `MEMORIZATION_MODE_ATTR = "data-fq-memorization"`, `MEMORIZATION_MODE_ACTIVE = "active"`, `MEMORIZATION_REVEALED_CLASS = "fq-word-revealed"`, `MEMORIZATION_HINTED_CLASS = "fq-word-hinted"`, and `MEMORIZATION_ERROR_CLASS = "fq-word-error"` in `app/constants/recitation.ts` alongside `RECITATION_HIGHLIGHT_CLASS`.
- Add plain CSS rules in `app/globals.css` inside `@layer base` (matching `.fq-recitation-active-word` and `.fq-dragging .fq-qword:hover`) scoped under `[data-fq-memorization="active"]`:
  - **Hidden upcoming word** (`[data-fq-memorization="active"] .fq-qword:not(.fq-word-revealed):not(.fq-word-hinted):not(.fq-word-error)`): sets `> span { opacity: 0 }` for zero layout reflow across QCF V1, QCF V2, and COLRv1 Tajweed, `background-color: transparent !important` to suppress personal mark and search highlights on unrevealed words, and on `:hover` sets `filter: none !important; transform: none !important` so hover does not reveal a drop-shadow silhouette over hidden glyphs. Ayah-end markers (`.fq-ayah-end`), surah titles (`.fq-inline-surah`), Bismillah (`.fq-bismillah`), and page chrome are not `.fq-qword` and stay visible as landmarks.
  - **Revealed word** (`.fq-word-revealed`): sets `> span { opacity: 1; transition: opacity 150ms ease-out; }`; personal mark background highlights reappear naturally once `.fq-word-revealed` is present.
  - **Hinted / peeked word** (`.fq-word-hinted`): sets `> span { opacity: 1; transition: opacity 150ms ease-out; }`, `background-color: hsl(var(--warning) / 0.18) !important`, a zero-reflow dashed bottom underline (`background-image: repeating-linear-gradient(...)` sized `100% 2px` at `bottom`), and `border-radius: 0.2em` (distinguishing hint from error by both shape and color under WCAG 1.4.1, using semantic tokens across `.theme-light`, `.theme-gold`, `.theme-dark`, and COLRv1 Tajweed).
  - **Confirmed mistake word — Tarteel "Correct Me"** (`.fq-word-error`): ordered after revealed and hinted rules so active errors take visual precedence; sets `> span { opacity: 1; transition: opacity 150ms ease-out; }`, `background-color: hsl(var(--destructive) / 0.18) !important`, `background-image: none`, `box-shadow: inset 0 -2px 0 hsl(var(--destructive) / 0.8)`, and `border-radius: 0.2em`.
  - **Reduced motion**: under `@media (prefers-reduced-motion: reduce)`, sets `transition: none` on memorization reveal, hint, and error span transitions.

### Imperative Multi-Panel DOM Controller (`app/lib/recitation-tracker/dom-controller.ts`, re-exported from `app/lib/recitation-tracker/index.ts`)
- `createMemorizationDomController(options?: CreateMemorizationDomControllerOptions)` accepts structural DOM interfaces (`root?: MemorizationDomRoot`, `observeTarget?: unknown`, `MutationObserverImpl?: MemorizationMutationObserverCtor`) for dependency-free Node testing and holds purely in-memory state (`active`, `revealedRanges: WordRange[]`, `hintedLocations: Set<string>`, `activeErrorLocation: string | null`) with zero React state down `QuranSafha`/`QuranWord` (ADR 0021).
- `activate()` / `deactivate()`: toggles `data-fq-memorization="active"` on `root` (defaults to `document.documentElement`), attaches `MutationObserver` on `observeTarget` (defaults to `document.body`, fallback `root`) watching `{ childList: true, subtree: true, attributes: true, attributeFilter: ["class"] }` so newly mounted/recycled `ReaderPager` panels and React `className` rewrites (e.g. adding/removing a mark) resync automatically, and removes the attribute plus all three memorization classes across all mounted `[data-fq-word]` nodes on `deactivate()`.
- `applyEvent(event: GateEvent)`: handles `reveal` (validates `event.spanStart` at runtime before parsing with fallback to `event.ref`, merges contiguous `[spanStart .. ref]` ranges via `parseWordLocation` and `compareWordRef` so rapid multi-word jumps leave no unrevealed gaps while non-contiguous free-recitation jumps never reveal skipped verses in between; adds `location` to `hintedLocations` when `event.hinted === true`; clears `activeErrorLocation` if it matches `location`), `suspected` (intentional visual no-op — no red flash on hesitation), `error` (replaces any prior `activeErrorLocation` via targeted `syncLocation`), `resolve` (clears `.fq-word-error` on `event.location` via targeted `syncLocation`), and `reset` (clears all ranges, hints, and errors and strips all three classes while leaving activation state unchanged).
- `syncDom(scope?: MemorizationDomScope)`: idempotently applies current state (with `WeakMap`-cached parsed `WordRef`s) onto every `.fq-qword[data-fq-word]` element in `scope` (defaulting to `root`).
- `getState()` / `dispose()`: returns a read-only snapshot for tests/diagnostics and performs full cleanup (disconnects observer, deactivates, clears state).

### UI/UX Checks (`docs/design/design-principles.md` & `docs/standards/styling.md`)
- Zero hardcoded hex colors — relies strictly on `--warning` and `--destructive` semantic tokens already declared in `.theme-light`, `.theme-gold`, and `.theme-dark`.
- Zero layout shift — no `border`, `padding`, `margin`, or `font-size` changes; underlines are drawn via `box-shadow: inset`.
- RTL/LTR parity — symmetric `border-radius` and bottom inset shadow; justified mushaf line geometry stays untouched.
- Touch targets & mobile overlay tap — `pointer-events` remains intact so short-tap nav toggles on mobile and tablet keep working.
- Reduced motion — `prefers-reduced-motion: reduce` disables opacity transitions.

### Verification
- Unit tests in `app/lib/recitation-tracker/dom-controller.test.ts` (Node Vitest with lightweight DOM stub, zero new dependencies) covering activation/deactivation, multi-panel `querySelectorAll` sync, contiguous range expansion vs non-contiguous free-recitation jumps, `suspected` no-op, `error` -> `resolve` transitions, `hinted` styling, `reset`, and `MutationObserver` panel-mount sync.
- Playwright E2E spec in `e2e/tests/memorization-mode-ui.spec.ts` verifying zero bounding-box reflow on a real static mushaf page across activation/reveal/hint/error, `opacity: 0` on hidden `.fq-qword > span` vs `opacity: 1` on `.fq-ayah-end`, personal mark & hover-filter suppression when hidden, Light/Gold/Dark theme token resolution, and `prefers-reduced-motion: reduce`.

## Decision Tree / Algorithm

### Word Visual State Matrix (under `[data-fq-memorization="active"]`)

| DOM Match | Glyph Opacity | Background | Underline / Shadow | Hover Filter & Scale | Precedence |
| --- | --- | --- | --- | --- | --- |
| `.fq-ayah-end`, `.fq-inline-surah`, `.fq-bismillah`, chrome | `1` (unchanged) | Unchanged | Unchanged | Unchanged | 1 (always visible landmarks) |
| `.fq-qword.fq-word-error` | `1` (`150ms ease-out`, `none` if reduced motion) | `hsl(var(--destructive) / 0.18) !important` | `inset 0 -2px 0 hsl(var(--destructive) / 0.8)` (solid, `background-image: none`) + `border-radius: 0.2em` | Default `.fq-qword:hover` | 2 (overrides revealed & hinted) |
| `.fq-qword.fq-word-hinted` | `1` (`150ms ease-out`, `none` if reduced motion) | `hsl(var(--warning) / 0.18) !important` | Dashed `repeating-linear-gradient` `100% 2px` bottom + `border-radius: 0.2em` | Default `.fq-qword:hover` | 3 (overrides revealed when no active error) |
| `.fq-qword.fq-word-revealed` | `1` (`150ms ease-out`, `none` if reduced motion) | Restored naturally (e.g. personal marks / search) | None added | Default `.fq-qword:hover` | 4 |
| `.fq-qword` (none of the 3 classes) | `0` (`> span`) | `transparent !important` | None | `filter: none !important; transform: none !important` | 5 (default masked state) |

### `GateEvent` -> DOM Controller State Transition Table

| Input / Event | Controller State Update | DOM Mutation (across all matching `[data-fq-word]`) |
| --- | --- | --- |
| `reveal` (`hinted !== true`) | Merge `[min(spanStart, ref) .. max(spanStart, ref)]` into `revealedRanges`; clear `activeErrorLocation` if it equals `event.location` | Expand reveal to every `.fq-qword` inside merged ranges (`.fq-word-revealed`); remove `.fq-word-error` on `event.location` if cleared |
| `reveal` (`hinted === true`) | Merge `[spanStart .. ref]` into `revealedRanges`; add `event.location` to `hintedLocations`; clear `activeErrorLocation` if matching | Add `.fq-word-revealed` across merged range; add `.fq-word-hinted` on `event.location`; clear `.fq-word-error` if matched |
| `suspected` | No state change | None (prevents red flicker on momentary hesitation) |
| `error` | Set `activeErrorLocation = event.mistake.location` (replacing any prior active error location) | Remove `.fq-word-error` from previous error location if any; add `.fq-word-error` on all matches of `event.mistake.location` |
| `resolve` | Clear `activeErrorLocation` if `activeErrorLocation === event.location` | Remove `.fq-word-error` on all matches of `event.location` |
| `reset` | Clear `revealedRanges`, `hintedLocations`, and `activeErrorLocation` (keep `active` unchanged) | Remove `.fq-word-revealed`, `.fq-word-hinted`, and `.fq-word-error` from all `.fq-qword` nodes |
| `deactivate()` | Set `active = false`; clear `revealedRanges`, `hintedLocations`, `activeErrorLocation`; disconnect observer | Remove `data-fq-memorization` from `root` and strip all three memorization classes from all `.fq-qword` nodes |

### Range-Expansion Rule
- Store `revealedRanges` sorted by `WordRef` order (`compareWordRef`) and merged whenever two `[start .. end]` intervals overlap or are consecutive words within the same ayah (cross-ayah spans emitted via a continuous `spanStart` stay merged as a single interval). On each `reveal` event, parse `spanStart` (guarded for non-string input, falling back to `ref`) and `ref` with `parseWordLocation`, normalize `[min(spanStart, ref) .. max(spanStart, ref)]`, merge into `revealedRanges`, and add `.fq-word-revealed` to every `.fq-qword[data-fq-word]` whose parsed `WordRef` lies within any stored range. This heals rapid multi-word skips within a passage without revealing unrecited verses between non-contiguous jumps.

## Verified Test Cases

1. **Zero-reflow masking, landmark visibility, mark/hover suppression, and multi-word reveal jump:** Activate memorization mode on a mushaf page containing personal marks -> every `.fq-qword > span` has computed `opacity: 0` with identical `getBoundingClientRect()` (`0px` shift), `.fq-ayah-end` + `.fq-bismillah` stay `opacity: 1` (non-vacuous presence check), personal mark background computes to `transparent`, and hovering a hidden `.fq-qword` keeps `filter: none` / `transform: none`. Revealing `w0..w3` restores `opacity: 1` and personal marks cleanly; cross-ayah range expansion (`2:1:1` -> `2:2:3`) is verified in `dom-controller.test.ts`.
2. **Tarteel "Correct Me" error reveal without red hesitation flash:** Emitting `suspected` produces zero DOM/visual changes. Emitting `error` reveals the expected word with `.fq-word-error` (`--destructive` tint + solid inset underline, visually distinct from hinted dashed underline and overriding hint when both apply) while subsequent words remain hidden (`opacity: 0`). Emitting a new `error` replaces the previous error location, non-matching `resolve` is ignored, and matching `resolve` clears `.fq-word-error`.
3. **Multi-panel `ReaderPager` mount sync, React class rewrite recovery, themes, and reduced motion:** Unit tests (`dom-controller.test.ts`) verify `MutationObserver` subtree mounts, standalone word elements, and `attributes: ["class"]` recovery after React `className` overwrites across live word copies. Playwright E2E (`memorization-mode-ui.spec.ts`) confirms zero reflow, hidden/revealed opacity, dashed hint vs solid error styles, distinct resolved semantic tokens across `.theme-light`, `.theme-gold`, and `.theme-dark`, and `0s` transitions under `prefers-reduced-motion: reduce` on both desktop and mobile viewports.

## Files to Change

- `app/constants/recitation.ts` — add `MEMORIZATION_MODE_ATTR`, `MEMORIZATION_MODE_ACTIVE`, `MEMORIZATION_REVEALED_CLASS`, `MEMORIZATION_HINTED_CLASS`, and `MEMORIZATION_ERROR_CLASS`.
- `app/globals.css` — add `@layer base` memorization masking, reveal, hint, error, hover-suppression, mark-suppression, and `prefers-reduced-motion` rules.
- `app/lib/recitation-tracker/dom-controller.ts` — imperative multi-panel DOM controller consuming `GateEvent`s and syncing newly mounted panels via `MutationObserver`.
- `app/lib/recitation-tracker/index.ts` — re-export `createMemorizationDomController` and its types.
- `app/lib/recitation-tracker/dom-controller.test.ts` — Vitest unit tests covering state transitions, multi-panel DOM toggling, range merging, and `MutationObserver` sync.
- `e2e/tests/memorization-mode-ui.spec.ts` — Playwright E2E spec verifying zero reflow, visibility, mark/hover suppression, Light/Gold/Dark themes, and reduced motion.
- `docs/architecture/decisions/recitation.md` — append one concise constraint bullet in the On-Device Recitation Tracker section documenting the zero-reflow `opacity: 0` masking and multi-panel DOM controller contract during implementation.

## Constraints

- **ADR 0021 / `decisions/recitation.md`**: zero React state down `QuranSafha`/`QuranWord`; always toggle every matching `[data-fq-word]` node via `querySelectorAll`.
- **ADR 0018 / `decisions/rendering.md`**: static generation of all 604 pages remains untouched; memorization activation is strictly client-side.
- **ADR 0023 / `decisions/rendering.md`**: never use `filter: blur(...)` or `color: transparent` (COLRv1 Tajweed ignores CSS `color` and blurs cost ~44x on mobile); hide strictly via `opacity: 0` on `.fq-qword > span`.
- **ADR 0032 / `decisions/theming.md`**: no hardcoded hex colors and no per-theme forked rules; rely strictly on `--warning` and `--destructive` semantic tokens.
- **ADR 0028**: `ReaderPager` mounts overlapping pages in multiple panels and recycles panels dynamically; `MutationObserver` + `syncDom` keeps every live copy synchronized.

## What NOT to Do

- Do NOT use `filter: blur(...)`, `color: transparent`, `visibility: hidden` on the outer word `<div>` (breaks hint/error background and inset underline), or `display: none` (causes mushaf line reflow).
- Do NOT pass memorization props or subscribe to tracker state inside `QuranSafha`, `QuranLine`, or `QuranWord`.
- Do NOT render red flashes or error styling on `suspected` events.
- Do NOT add toolbar triggers, mic buttons, Hint buttons, `createMemorizationDomController` reader wiring to `useRecitationTracker`, hidden-word click/long-press MarkModal gating, ar/en i18n keys, `CC BY 4.0` model attribution, or `commitTo` auto-advance here — all belong to `#649`.
- Do NOT install new npm packages (no `jsdom` or `happy-dom` needed for `dom-controller.test.ts`).

## Decisions Made

- Confirmed full Tarteel parity with the user: upcoming words hidden completely (`opacity: 0` on inner `<span>`), ayah-end markers/surah headers/Bismillah visible, personal marks hidden until revealed, and confirmed errors reveal the expected word in red while subsequent words remain hidden.
- Live session wiring (`createMemorizationDomController` subscribed to `useRecitationTracker` and toggling `data-fq-memorization`) and gating word click/long-press (`MarkModal`) on masked unrevealed words are explicitly deferred to `#649` alongside the memorization toolbar trigger and Hint UI.
- Used dashed amber bottom underline vs solid red inset underline for WCAG 1.4.1 non-color differentiation, plus `attributes: ["class"]` observation in `MutationObserver` so React `className` rewrites never strip revealed/hinted/error classes mid-session.
- Stored revealed spans as merged `WordRef` intervals (`revealedRanges`) rather than a single global `<= revealedUpTo` cutoff so continuous recitation heals rapid multi-word jumps while free-recitation jumps across non-contiguous passages do not prematurely reveal unrecited verses in between.
- Step 3b sweep findings: checked `e2e/tests/word-marking.spec.ts` (relies on `.fq-ayah-end` and default unmasked reader, completely unaffected when `data-fq-memorization` is absent), verified zero Service Worker or offline-signal involvement, and inspected `QuranWord.tsx`, `app/globals.css`, `app/constants/recitation.ts`, `app/utils/highlight.ts`, and `app/lib/recitation-tracker/word-map.ts` directly.
- Step 4 ADR check: no new ADR needed — extends ADR 0021, ADR 0023, and ADR 0080 (one constraint bullet will be appended to `docs/architecture/decisions/recitation.md` during `/start-fq-task`).
