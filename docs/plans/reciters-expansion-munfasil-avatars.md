---
title: Recitation: Expand Reciter Roster (22 Full-Surah with Word Timings), Madd/Qasr Grouping, and Reciter Portrait Avatars
type: feature
date: 2026-12-13
status: implemented
area: recitation
issue: 831
adr: [0082]
---

# Recitation: Expand Reciter Roster (22 Full-Surah with Word Timings), Madd/Qasr Grouping, and Reciter Portrait Avatars

## Summary

Expand Furqan's reciter roster from 13 unique QDC reciters to 22 full-surah reciters with word-level highlighting by adding a multi-provider recitation registry (`QDC` + server-side compressed static timings for `muslimappuz/quran-word-timings` and `qul.tarteel.ai`), group `ReciterCombobox` alphabetically into two clean sections ("مد المنفصل" / "قصر المنفصل" — Madd al-Munfasil and Qasr al-Munfasil) with localized style badges, and replace the generic `CircleUserRound` icon / bar text trigger with local compressed reciter portrait avatars (with `Speech` icon fallback) across the desktop rail, mobile/tablet player bar, `ReciterCombobox`, and `RecitationSettingsSheet`.

## Root Cause / Approach

1. **Multi-provider backend (`app/lib/recitation/`):** Introduce `registry.ts` driven by `data/reciters-manifest.json`, routing the 13 curated QDC reciters (plus explicit legacy ID `173` fallback) to `qdcRecitationProvider` and 9 static-timings reciters (`1001`–`1009`) to `staticTimingsRecitationProvider` (`static-timings-provider.ts`), behind `/api/quran/recitations/[reciterId]/chapters/[chapterId]`. Unknown IDs return `null` → `404`. See [ADR 0082](../architecture/adr/0082-multi-provider-recitation-and-munfasil-classification.md).
2. **Curated reciter manifest & timing pipeline (`data/reciters-manifest.json`, `scripts/quran-reciters/`):**
   - Maintain a single source of truth `data/reciters-manifest.json` listing all 22 reciters (ID, Arabic/English names, style, `munfasilRule: "madd" | "qasr"`, provider source, audio URL template, and distinct per-recitation avatar path).
   - Update `scripts/quran-reciters/generate.js` to validate that every `static-timings` entry has its timing file present (failing loudly if missing), localize Arabic style labels (`مرتل`, `مجود`, `المعلم`, `ترديد الأطفال`), sort alphabetically per locale (`Murattal` first on tie-break), and emit `public/quran/reciters-{ar,en}.json`.
   - Add `scripts/quran-reciters/build-timings.js` to download and normalize the 7 `muslimappuz/quran-word-timings` full-surah `.json.gz` files (converting 0-based `wordIdx` to 1-based `wordIndex` and shifting verse-relative word offsets by `~s[chapter][ayahIdx][0]`, clamping adjacent verse overlaps just like QDC `#695`) plus the 2 QUL JSON files (`1001` Maher Al-Muaiqly, `1002` Saad Al-Ghamdi) into a single uniform gzipped schema under `data/recitation-timings/<id>.json.gz` (~533–574 KB gzipped / ~1.6 MB decompressed per file).
   - Add `scripts/quran-reciters/README.md` with CC BY 4.0 attribution for `muslimappuz/quran-word-timings`.
3. **Offline audio caching (`app/constants/offline.ts`, `app/sw.ts`):** Replace singular `RECITATION_AUDIO_HOST` with `RECITATION_AUDIO_HOSTS = ["download.quranicaudio.com", "cdn.mp3quran.net"]` + `isRecitationAudioHost` helper so `OfflineRecitationSheet` works identically for all 22 reciters.
4. **Grouped `ReciterCombobox`, `ReciterAvatar`, and balanced player bar (`app/components/`):**
   - Create `ReciterAvatar` rendering `<img src={reciter.avatar} alt="" ... />` inside a circular frame (`object-cover object-top rounded-full`) with stateful fallback to Lucide `Speech` icon (`strokeWidth={1.7}`) if `avatar` is missing or fails to load.
   - Update `ReciterCombobox` to render a single scrollable list (`max-h-[300px]`, `fq-scroll-nice`, no search input, no filter tabs) split into two calm overline sections (**Madd al-Munfasil** and **Qasr al-Munfasil**), with a distinct `ReciterAvatar` (`size-7`) per row and a subtle pill badge for the localized recitation style. Preserve Radix `Popover` `Escape` LIFO dismissal (`e2e/tests/overlay-stacks-history.spec.ts`).
   - Update `RecitationPlayerBar.tsx` to render circular `ReciterAvatar` on both the desktop rail (`fq-recitation-rail-reciter`) and the mobile/tablet horizontal bar (`fq-recitation-reciter-name`) with localized `title`/`aria-label` (`القارئ: {name}`), and balance the mobile idle bar into 3 symmetrical zones (`order-1` avatar, `order-2` Play + Memorize centered, `order-3` Settings at end edge).
   - Update `RecitationSettingsSheet.tsx` `ReciterTrigger` to render `ReciterAvatar` and the localized style pill badge.
   - Store 22 distinct compressed `.webp` portrait thumbnails (`128×128`, ~1.6–5.3 KB each) in `public/images/reciters/`.

## Decision Tree / Algorithm

See [ADR 0082](../architecture/adr/0082-multi-provider-recitation-and-munfasil-classification.md) for the provider routing decision.

### Reciter Roster & Classification (22 Reciters: 19 Madd, 3 Qasr)

| ID | Provider | Reciter (AR) | Reciter (EN) | Style | Munfasil |
|---|---|---|---|---|---|
| 4 | QDC | أبو بكر الشاطري | Abu Bakr al-Shatri | Murattal | `madd` |
| 1008 | Static (`muslimappuz`) | أحمد النفيس | Ahmad Al-Nufais | Murattal | `madd` |
| 1003 | Static (`muslimappuz`) | إدريس أبكر | Idrees Abkr | Murattal | `madd` |
| 1005 | Static (`muslimappuz`) | بندر بليلة | Bandar Balilah | Murattal | `madd` |
| 1009 | Static (`muslimappuz`) | توفيق الصايغ | Tawfeeq As-Sayegh | Murattal | `madd` |
| 161 | QDC | خليفة الطنيجي | Khalifah Al-Tunaiji | Murattal | `madd` |
| 1007 | Static (`muslimappuz`) | رعد محمد الكردي | Raad Al-Kurdi | Murattal | `madd` |
| 1002 | Static (QUL) | سعد الغامدي | Saad Al-Ghamdi | Murattal | `madd` |
| 2 | QDC | عبد الباسط عبد الصمد | AbdulBaset AbdulSamad | Murattal | `madd` |
| 1 | QDC | عبد الباسط عبد الصمد | AbdulBaset AbdulSamad | Mujawwad | `madd` |
| 1001 | Static (QUL) | ماهر المعيقلي | Maher Al-Muaiqly | Murattal | `madd` |
| 9 | QDC | محمد صديق المنشاوي | Mohamed Siddiq al-Minshawi | Murattal | `madd` |
| 168 | QDC | محمد صديق المنشاوي | Mohamed Siddiq al-Minshawi | Kids repeat | `madd` |
| 6 | QDC | محمود خليل الحصري | Mahmoud Khalil Al-Husary | Murattal | `madd` |
| 12 | QDC | محمود خليل الحصري | Mahmoud Khalil Al-Husary | Muallim | `madd` |
| 7 | QDC | مشاري راشد العفاسي | Mishari Rashid al-`Afasy | Murattal | `madd` |
| 5 | QDC | هاني الرفاعي | Hani ar-Rifai | Murattal | `madd` |
| 1006 | Static (`muslimappuz`) | وديع اليمني | Wadeea Al-Yamani | Murattal | `madd` |
| 97 | QDC | ياسر الدوسري | Yasser Ad-Dussary | Murattal | `madd` |
| 1004 | Static (`muslimappuz`) | حاتم فريد الواعر | Hatem Fareed Alwaer | Murattal | `qasr` |
| 10 | QDC | سعود الشريم | Sa`ud ash-Shuraym | Murattal | `qasr` |
| 3 | QDC | عبد الرحمن السديس | Abdur-Rahman as-Sudais | Murattal | `qasr` |

### Runtime Resolution Rules

- **Chapter audio lookup (`getRecitationProvider`):** if `reciterId` is in `STATIC_ENTRIES` → `staticTimingsRecitationProvider`; else if in `QDC_RECITER_IDS` or explicit `LEGACY_QDC_RECITER_IDS` (`173`) → `qdcRecitationProvider`; else → `null` (route responds `404`).
- **Persisted reciter migration (`resolvePersistedReciterId`):** if `storedId === 173` and `7` is in `reciters` → `7`; else if `storedId` is null or absent from `reciters` → `reciters[0].id`; else → `storedId`.
- **Avatar rendering:** if `reciter?.avatar` is present and loads → render `<img>` (`object-cover object-top rounded-full`); if missing or `onError` fires → render `<Speech />` fallback icon.
- **Dropdown grouping:** partition `reciters` into `madd` (19) and `qasr` (3) groups under non-interactive overline headers (`role="group"` + `aria-labelledby`), preserving per-locale alphabetical order.

## Verified Test Cases

1. **QDC reciter (`reciterId = 7`) & unknown ID (`reciterId = 8`, `999`, `99999`):** `getRecitationProvider(7)` routes to `qdcRecitationProvider`, `getRecitationProvider(173)` routes to legacy `qdcRecitationProvider`, unknown IDs return `null`.
2. **Static `muslimappuz` reciter (`1003`, Idrees Abkr, chapter 2, verse `2:2`):** loads `data/recitation-timings/1003.json.gz`, returns `https://cdn.mp3quran.net/audio/idrees-abkar/r1/002.mp3`, 7 word segments indexed `1..7` in absolute ms with contiguous clamped verse boundaries.
3. **Static QUL reciters (`1001` Maher Al-Muaiqly, `1002` Saad Al-Ghamdi):** return `download.quranicaudio.com/quran/maher_almu3aiqly/year1440/{SSS}.mp3` and `download.quranicaudio.com/quran/sa3d_al-ghaamidi/complete/{SSS}.mp3` (verified via `ffprobe` to match timing durations to the second).
4. **Offline audio host matching (`isRecitationAudioHost`):** matches `download.quranicaudio.com` and `cdn.mp3quran.net`, rejects arbitrary external hosts.
5. **Persisted reciter migration (`resolvePersistedReciterId`):** migrates `173` → `7`, falls back unknown/null IDs to `reciters[0].id`, preserves valid IDs.
6. **Build-timings normalization (`clampVerseTimings`, `normalizeMuslimappuz`, `normalizeQul`):** verified by unit tests for 0-based→1-based word indices, verse-offset shifting, overlap clamping, and Shape A/B QUL inputs.
7. **`ReciterCombobox` & E2E selector:** grouped Madd (19) / Qasr (3) sections, distinct avatars with `Speech` fallback, localized style pill badges, and `max-h-[300px]` preserved for `e2e/tests/overlay-stacks-history.spec.ts`.

## Files to Change

- `app/types/recitation.ts` — extend `Reciter` with `munfasilRule: "madd" | "qasr"` and `avatar: string | null`.
- `data/reciters-manifest.json` — single source of truth for all 22 reciters.
- `app/lib/recitation/registry.ts` — manifest-driven provider registry.
- `app/lib/recitation/static-timings-provider.ts` — server-side compressed static-timings `RecitationProvider`.
- `app/lib/recitation/static-timings-provider.test.ts` — unit tests for provider routing, all static timing files, manifest completeness, and `isRecitationAudioHost`.
- `app/api/quran/recitations/[reciterId]/chapters/[chapterId]/route.ts` — delegate to `getChapterAudio` from `registry.ts`.
- `app/constants/offline.ts` & `app/sw.ts` — `RECITATION_AUDIO_HOSTS` + `isRecitationAudioHost`.
- `app/utils/recitation.ts` & `app/utils/recitation.test.ts` — pure `resolvePersistedReciterId` helper + unit tests.
- `app/contexts/RecitationContext.tsx` — call `resolvePersistedReciterId` on reciter load.
- `app/components/recitation/ReciterAvatar.tsx` — reusable circular portrait avatar with `Speech` icon fallback.
- `app/components/recitation/ReciterCombobox.tsx` & `ReciterCombobox.test.tsx` — grouped Madd/Qasr list (`max-h-[300px]`), per-row `ReciterAvatar`, style pill badge, and unit tests.
- `app/components/RecitationPlayerBar.tsx` — circular `ReciterAvatar` on desktop rail and mobile/tablet bar + balanced 3-zone mobile idle layout.
- `app/components/RecitationSettingsSheet.tsx` — `ReciterAvatar` + style pill badge in `ReciterTrigger`.
- `app/globals.css` — `overflow: hidden; padding: 0;` on `.fq-recitation-lead-btn`.
- `messages/ar.json` & `messages/en.json` — `recitation.maddMunfasil`, `recitation.qasrMunfasil`, `recitation.selectReciterWithName`.
- `scripts/quran-reciters/generate.js`, `build-timings.js`, `build-timings.test.ts`, `README.md` — strict manifest generator, deduplicated timing builder + unit tests, and CC BY 4.0 attribution.
- `public/quran/reciters-{ar,en}.json`, `data/recitation-timings/1001..1009.json.gz`, `public/images/reciters/*.webp`.

## Constraints

- **Offline / PWA precache budget (ADR 0014, ADR 0049):** Never place `data/recitation-timings/*.json.gz` under `public/` or `globPublicPatterns`.
- **Zero playback engine drift (ADR 0021, #695, #791):** `staticTimingsRecitationProvider` emits the exact `ChapterAudio` contract with contiguous clamped verse boundaries.
- **Design & UX (`docs/design/design-principles.md`, `docs/standards/styling.md`):** Semantic tokens only, RTL/LTR parity, `fq-scroll-nice`, `Speech` fallback icon (`strokeWidth={1.7}`), never reuse `Mic`.
- **Attribution / Licensing:** `muslimappuz/quran-word-timings` CC BY 4.0 documented in `scripts/quran-reciters/README.md`.
- **Existing E2E tests:** Keep `max-h-[300px]` on `ReciterCombobox`'s scroll container and Radix `Popover` `onEscapeKeyDown` behavior for `e2e/tests/overlay-stacks-history.spec.ts`.

## What NOT to Do

- Do NOT add per-ayah (EveryAyah) playback mode in this task.
- Do NOT add a search input or filter tabs to `ReciterCombobox`.
- Do NOT include QDC ID `8` (Minshawi Mujawwad — broken 404 audio on QDC CDN), Mustafa Al-Lahoni (low audio quality), Khalid Al-Jalil, Hady Toure, or duplicate Al-Afasy Streaming (`173`).
- Do NOT point Saad Al-Ghamdi (`1002`) to `download.quranicaudio.com/quran/sa3d_al-ghaamidi/complete/` — its audio includes an unaligned ~5.5–8.5s opening Basmalah/Isti'adhah that puts words 4–5 words ahead of the audio; QUL's `audio-cdn.tarteel.ai/quran/surah/ghamadi/murattal/mp3/{SSS}.mp3` matches `segments.json` starting at `0ms`.
- Do NOT include Al-Husary Qasr al-Munfasil in this task (no public word-level timing dataset yet).
- Do NOT use external hotlinked URLs for reciter portraits.

## Decisions Made

- **Live testing & `/review-fq-work` refinements:**
  - Removed QDC ID `8` (Minshawi Mujawwad) after live verification showed `download.quranicaudio.com/qdc/siddiq_al-minshawi/mujawwad/001.mp3` returns HTTP 404 (bringing the final roster to 22 verified HTTP 200 reciters).
  - Reclassified `1008` (Ahmad Al-Nufais) from `qasr` to `madd` after live listening confirmed his `mp3quran` recording uses Madd al-Munfasil (final split: 19 Madd, 3 Qasr `{3, 10, 1004}`).
  - Switched `1002` (Saad Al-Ghamdi) audio URL from `audio-cdn.tarteel.ai` (38.37s) back to `download.quranicaudio.com/quran/sa3d_al-ghaamidi/complete/{SSS}.mp3` (46.95s, matching QUL timing duration 46.0s), removing the need for a third SW audio host.
  - Replaced the mobile/tablet bar text reciter trigger with circular `ReciterAvatar` + balanced 3-zone mobile idle layout, localized Arabic style labels into subtle pill badges, sorted reciters alphabetically per locale, and added distinct portraits for multi-style sheikhs (Husary, AbdulBaset, Minshawi).
  - Restored `max-h-[300px]` in `ReciterCombobox.tsx` to preserve `e2e/tests/overlay-stacks-history.spec.ts:185`, narrowed `registry.ts` legacy fallback strictly to ID `173`, and made `generate.js` fail fast if any static timing file is missing.
