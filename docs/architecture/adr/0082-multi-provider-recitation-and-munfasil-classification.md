# ADR 0082: Multi-Provider Recitation Registry, Munfasil Classification, and Reciter Avatars

**Date:** 2026-12-13
**Status:** Accepted

## Context

Furqan's recitation playback previously relied exclusively on QDC's `/audio/reciters` endpoint, which exposes only 13 unique Hafs reciters with word-level segments (14 entries including a duplicate Al-Afasy streaming entry). Users requested expanding the reciter roster while preserving word-level ("karaoke") highlighting and continuous full-surah playback, grouping reciters by Madd al-Munfasil vs Qasr al-Munfasil, and replacing the generic `CircleUserRound` icon on the recitation player bar (which resembled a user account avatar) with recognizable reciter portrait avatars.

## Options Considered

**Option A — Add per-ayah (EveryAyah) playback alongside full-surah playback**
Unlocks 48 additional per-ayah reciters from `muslimappuz/quran-word-timings`, but requires rewriting `RecitationContext`'s single-`<audio>` chapter timeline, repeat cutoff math, and offline download cache model.

**Option B — Multi-provider full-surah registry (`QDC` + server-side compressed static timings)**
Keep the existing single-`<audio>`-per-chapter contract (`ChapterAudio`) untouched. Maintain a single curated manifest (`data/reciters-manifest.json`, 22 reciters) routing 13 curated QDC reciters (plus explicit legacy ID `173` fallback for in-flight clients) to `qdcRecitationProvider` and 9 static-timings reciters (`1001`–`1009`) to `staticTimingsRecitationProvider`, which reads server-side gzipped word-timing JSON (`data/recitation-timings/<id>.json.gz`, ~533–574 KB gzipped / ~1.6 MB decompressed per reciter) normalized from `muslimappuz/quran-word-timings` (CC BY 4.0) and QUL (`qul.tarteel.ai`) and pairs it with full-surah MP3 CDN URLs (`download.quranicaudio.com` / `cdn.mp3quran.net`).

**Option C — Client-side timing JSON downloads**
Serve full-Quran timing JSON directly to the browser from `public/`, avoiding server parsing but forcing mobile clients to download ~560 KB per reciter even when playing a single short surah.

## Decision

Adopt **Option B (Multi-provider full-surah registry)** behind `app/lib/recitation/registry.ts`, extending `Reciter` with `munfasilRule: "madd" | "qasr"` and `avatar: string | null` (local compressed `.webp` portraits under `public/images/reciters/` with `Speech` icon fallback), and expanding offline audio caching in `app/constants/offline.ts` + `app/sw.ts` (`RECITATION_AUDIO_HOSTS`) to allow `cdn.mp3quran.net` alongside `download.quranicaudio.com`.

## Consequences

- **+** Zero changes to `RecitationContext`'s audio engine, word-highlight DOM controller, repeat/cutoff logic, or `/api/quran/recitations/[reciterId]/chapters/[chapterId]` response contract.
- **+** Offline recitation downloads (`OfflineRecitationSheet`) work identically for all 22 reciters via `RECITATION_AUDIO_HOSTS` (`download.quranicaudio.com` + `cdn.mp3quran.net`, both verified `access-control-allow-origin: *` and `accept-ranges: bytes`).
- **+** Clients fetch only one chapter's timings (~3–10 KB) per request, keeping `globPublicPatterns` precache size untouched.
- **-** QUL reciters (`1001` Maher Al-Muaiqly, `1002` Saad Al-Ghamdi) require a one-time manual download from a free `qul.tarteel.ai` account before running `scripts/quran-reciters/build-timings.js`.
- **-** `munfasilRule` (`"madd"` vs `"qasr"`) is human-verified and maintained in `data/reciters-manifest.json` rather than fetched from upstream APIs.
- **-** Server memory caches parsed timing objects on demand (~533–574 KB gzipped / ~1.6 MB JSON text per reciter, ~14 MB total JSON text across all 9 static reciters before JS object overhead if all are hit).
