---
title: Fix Word-Level Timings for Sheikh Ahmad Al-Nufais (1008)
type: bug
date: 2026-12-16
status: implemented
area: recitation
---

# Plan: Fix Word-Level Timings for Sheikh Ahmad Al-Nufais (1008)

- **Area:** recitation
- **Type:** bug
- **Status:** implemented

## Problem

Sheikh Ahmad Al-Nufais (`id: 1008`) previously used word timings imported from `muslimappuz/quran-word-timings` (`data/Ahmad_Al_Nufais_mq259.json.gz`), which exhibited severe audio–highlight desynchronization across 111 of 114 surahs:
- **895 verses** had segment word counts that did not match `public/quran/words.json`.
- **1,076 verses** had `> 1s` dead gaps between `timestampFrom` and the first word segment (up to `18.2s`).
- **99%** of inter-word gaps were hardcoded `50ms` synthetic intervals, and inconsistent Isti'adhah/Basmalah intros caused playback/highlight drift.

## Solution

1. Generate fresh word-level forced-alignment timings across all 114 surahs using Meta's `MMS_FA` (`torchaudio.pipelines.MMS_FA`, via the standalone `quran-word-aligner` project) aligned directly against `public/quran/words.json` and `https://cdn.mp3quran.net/audio/ahmad-nufais/r1/{SSS}.mp3`, with leading/trailing `*` wildcards absorbing variable Isti'adhah/Basmalah intros automatically.
2. Commit the deterministic (`mtime=0`, level-9) compressed timing file at `data/recitation-timings/1008.json.gz` (all 114 chapters, 6,236 verses, 77,430 words, 0 word-count mismatches, 0 overlaps, average confidence `0.808`).
3. Mark `1008` in `data/reciters-manifest.json` with `"source": "mms-fa"` and guard `scripts/quran-reciters/build-timings.js` so re-running it never overwrites `mms-fa` files from `muslimappuz`.
4. Add a full-Quran integrity regression test in `app/lib/recitation/static-timings-provider.test.ts` and update `scripts/quran-reciters/README.md`.

## Files Changed

- `data/recitation-timings/1008.json.gz`
- `data/reciters-manifest.json`
- `scripts/quran-reciters/build-timings.js`
- `scripts/quran-reciters/README.md`
- `app/lib/recitation/static-timings-provider.test.ts`
- `docs/plans/fix-ahmad-nufais-timings.md`
