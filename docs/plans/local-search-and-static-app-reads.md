---
title: Local-only search, static plans/share/marks reads
type: feature
date: 2026-11-26
status: implemented
area: search
issue: 750
adr: [0062, 0078]
---

# Local-only search, static plans/share/marks reads

## Summary

Cut over the remaining runtime `quranPrisma` consumers in `app/` — client search (`use-search.ts`, `use-search-infinite.ts`, removing the DB routes `app/api/search/{verses,chapters}/route.ts`), plan unit resolution (`app/lib/plans/resolve-units.ts`), the `/share/verse` Open Graph data loader (`app/[locale]/share/verse/[surah]/[ayah]/verse-data.ts`), and `/api/marks` enrichment (`app/api/marks/route.ts`) — to the committed static JSON indexes under `public/quran/`, leaving zero `quranPrisma` callers in application runtime or test suites ahead of final database retirement (`#751`).

## Approach

Make the already-precached local search engine the single search execution path, add a cached `words.json` reader to `app/lib/quran/static-data.ts`, and replace all remaining `quranPrisma` queries across plans, share metadata, and marks enrichment with pure in-memory lookups over static JSON:

1. **Local-only search (`use-search.ts`, `use-search-infinite.ts`):** Route all online and offline verse/chapter searches directly through `searchVersesOffline` and `searchChaptersOffline` (reads SW-precached `/quran/search-index.json`, `/quran/chapters.json`, and `/quran/verse-pages/{mushafId}.json`). Include `mushafId` in `useSearch`'s `verses` queryKey so edition switches immediately refresh result links, keep `networkMode: "always"` and existing `useVersePages()` + `!!versePages.data` gating in `useSearchInfiniteVerses`, evict/propagate errors cleanly in `loadChaptersJson` and module-cached `loadVersePages` (so Retry in `SearchResultsPage` recovers without sticky error/fallback caches), remove `searchVersesOnline`/`searchChaptersOnline`/`isSearchOffline`, and delete the unused `app/api/search/verses/route.ts` and `app/api/search/chapters/route.ts` endpoints.
2. **Shared static words loader (`app/lib/quran/static-data.ts`):** Add `getStaticWords()` loading `public/quran/words.json` via `createSingletonLoader` (`"1:1:1"` `{ u, h }` check and `> 77000` entry count check, promise evicted on failure).
3. **Plan unit resolution (`app/lib/plans/resolve-units.ts`):** Resolve all five unit helpers from canonical edition (`mushafId = 2`) static files (`getStaticPageBounds(2)`, `getStaticVerses()`, `getStaticRubs()`, `getSurahs()`), caching derived juz/hizb lookup tables at module scope (`0` mismatches verified against all 604 pages of `PageMetadata.juz_number` and all 114 surahs of `chapters.json`).
4. **Share verse metadata (`app/[locale]/share/verse/[surah]/[ayah]/verse-data.ts`):** Read verse `text_uthmani` and canonical `page_number` from `getStaticVerses()` inside the existing React `cache()` wrapper instead of `quranPrisma.verse.findFirst`.
5. **Marks enrichment (`app/api/marks/route.ts`):** Keep `appPrisma` untouched for user marks; replace `quranPrisma.word.findMany` and `quranPrisma.verse.findMany` in `enrichMarks` with `getStaticWords()`, `getStaticVerses()`, and `getSurahs()`. Construct verse snippets by reading contiguous word positions `1..VERSE_SNIPPET_WORD_LIMIT+1` from `words.json` (`0` position gaps verified across all 6,236 verses), preserving exact `Word.qpc_uthmani_hafs` token counting on the 212 rub-starting words containing internal spaces (e.g. `۞ إِنَّ`).

## Decision Tree / Algorithm

| Consumer | Input / Branch | Static source | Output / Error contract |
|---|---|---|---|
| `useSearch(query, take, skip)` | `isSearchQueryValid(query)` false or empty | — | Query disabled; UI renders idle state |
| `useSearch(query)` / `useSearchInfiniteVerses(query)` | Valid query (`>= 2` trimmed chars), any connectivity | `/quran/search-index.json`, `/quran/chapters.json`, `/quran/verse-pages/{mushafId}.json` | Local substring match via `normalizeArabicQuery` / `normalizeDigits`; paginated `{ results, total }`; rejects only if static index cannot load so error+retry UI surfaces |
| `getJuzPageRange(juzNumber)` | Valid `juzNumber` (`1..30`) | `page-bounds/2.json` (`lastVerseKey`) + `verses.json` (`juz_number`) | `{ startPage, endPage }` matching `PageMetadata.juz_number` across pages `1..604`; unknown → `null` |
| `getPageJuzNumber(page)` | Valid `page` (`1..604`) | `page-bounds/2.json` (`lastVerseKey`) + `verses.json` (`juz_number`) | `verses[bounds[page].lastVerseKey].juz_number`, or `null` if page absent |
| `getHizbPageRange(hizbNumber)` | Valid `hizbNumber` (`1..60`) | `verses.json` (`hizb_number`, `page_number`) | `{ startPage: min, endPage: max }`, or `null` if unknown |
| `getRubPageRange(rubNumber)` | Valid `rubNumber` (`1..240`) | `rubs.json` via `getStaticRubs()` | `{ startPage: rub.startVerse.page_number, endPage: rub.endVerse.page_number }`, or `null` |
| `getSurahPageRange(startSurah, endSurah)` | Integer `1 <= startSurah <= endSurah <= 114` | `chapters.json` (`pages: "start-end"`) via `getSurahs()` | `{ startPage: firstStart, endPage: lastEnd }`, or `null` if invalid bounds |
| `getShareVerseData(surah, ayah)` | Normalized `verseKey` + `getSurahMeta(surah)` | `verses.json` via `getStaticVerses()` | Missing/invalid → `null`; hit → `{ verseKey, surahNum, ayahNum, pageNumber, surahNameArabic, surahNameSimple, plainText: toVersePlainText(text_uthmani) }` |
| `enrichMarks(marks)` (`word`) | `mark.marked_type === "word"` | `words.json`, `verses.json`, `chapters.json` | Missing word/verse/chapter → `[]`; hit → `snippet: word.h`, `verse_number`, `chapter_name_*` |
| `enrichMarks(marks)` (`verse`) | `mark.marked_type === "verse"` | `words.json` (`${key}:1..21`), `verses.json`, `chapters.json` | Missing verse/chapter/words → `[]`; up to `VERSE_SNIPPET_WORD_LIMIT` (`20`) words joined by `" "` (+ `" ..."` when pos `21` exists) |

## Verified Test Cases

| Case | Expected output |
|---|---|
| `useSearch` / `useSearchInfiniteVerses` (`إياك` vs `اياك`, `18` / `١٨` / `114`, `الرحمن`) | Zero `/api/search/*` network requests online or offline; `إياك` and `اياك` both match `1:5`; `الرحمن` returns 48 verses paginated in `take=20` chunks; edition switch updates `page_number` via `verse-pages/{mushafId}.json` |
| `getJuzPageRange` & `getPageJuzNumber` across all 604 pages | 0/604 mismatches against `public/quran/pages/2/*.json.pageMetadata.juz_number`; `getPageJuzNumber(121) === 7`; invalid inputs → `null` |
| `getSurahPageRange` across all 114 surahs | `getSurahPageRange(18)` → `{ startPage: 293, endPage: 304 }`; `getSurahPageRange(112, 114)` → `{ startPage: 604, endPage: 604 }`; invalid ranges (`0`, `115`, `10..5`, `1.5`) → `null` |
| `getRubPageRange` & `getHizbPageRange` | `getRubPageRange(1)` → `{ startPage: 1, endPage: 5 }`; `getHizbPageRange(1)` matches min/max `page_number` for `hizb_number === 1`; out-of-range → `null` |
| `getShareVerseData(1, 1)` & `(2, 142)` | Returns canonical `pageNumber`, surah names, and `plainText` with `۞` stripped; `(0, 1)` or `(1, 99)` → `null` |
| `enrichMarks` (`2:255:1` word, `2:26` rub-starting `۞ إِنَّ`, >20-word verse, unknown id) | Word mark `snippet === words["2:255:1"].h`; `2:26` word position `1` (`۞ إِنَّ`) counts as 1 token instead of 2; >20 words truncates at 20 words + `" ..."`; unknown id skipped cleanly |

## Files to Change

- `app/lib/quran/static-data.ts` — add `StaticWord`, `getStaticWords()` (`public/quran/words.json`, singleton cached with eviction)
- `app/hooks/use-search.ts` — remove `searchVersesOnline`, `searchChaptersOnline`, `isSearchOffline`; route all searches through local index loaders; add `mushafId` to `useSearch` `verses` queryKey
- `app/hooks/use-search-infinite.ts` — call local `searchVersesOffline` directly while keeping `useVersePages()` + `!!versePages.data` gating so edition page maps stay shared with `SearchResultsPage` and recoverable on retry
- `app/api/search/verses/route.ts` — delete unused online DB search route
- `app/api/search/chapters/route.ts` — delete unused online DB chapter search route
- `app/lib/plans/resolve-units.ts` — rewrite all 5 helpers using `static-data.ts` and `getSurahs()` with zero `quranPrisma`
- `app/[locale]/share/verse/[surah]/[ayah]/verse-data.ts` — read from `getStaticVerses()` with zero `quranPrisma`
- `app/api/marks/route.ts` — update `enrichMarks` to read `getStaticWords()`, `getStaticVerses()`, and `getSurahs()`; drop `quranPrisma` import (keep `appPrisma`)
- `app/lib/plans/resolve-units.test.ts` — remove `quranPrisma` mock and test all 5 helpers + invalid inputs against real static JSON
- `app/lib/plans/validate-custom-definition.test.ts` — remove `quranPrisma` mock so custom plan validation exercises real static JSON ranges
- `app/hooks/use-search.test.ts`, `app/api/marks/route.test.ts`, `app/[locale]/share/verse/[surah]/[ayah]/verse-data.test.ts` (or colocated static-data/unit tests) — cover local-only search, `enrichMarks` snippet parity, and `getShareVerseData`
- `docs/architecture/decisions/search.md` — mark `/api/search/{verses,chapters}` DB route decision superseded by local-only search (`#750`, ADR 0062/0078)

## Constraints

- **Arabic search parity (`docs/architecture/decisions/search.md`):** Preserve `normalizeArabicQuery` (hamza-alif fold on `text_imlaei_simple`), `normalizeDigits` + strict Arabic/case-folded Latin chapter match, `take: 10` in the overlay, and `take: 20` (`SEARCH_RESULTS_PAGE_TAKE`) in the full-results infinite scroll.
- **Edition awareness (ADR 0033):** Resolve search verse links through `verse-pages/{mushafId}.json`; keep `resolve-units.ts` pinned to canonical mushaf `2` per ADR 0038/0066.
- **Zero mobile precache growth (ADR 0078):** Never add `public/quran/words.json`, `verses.json`, `rubs.json`, or `page-bounds/*.json` to `next.config.mjs` (`globPublicPatterns`) or `app/sw.ts`.
- **`appPrisma` stays untouched:** Keep user marks CRUD, `appPrisma`, `auth-middleware`, and `jsonResponse()` envelopes unchanged in `app/api/marks/route.ts`.

## What NOT to Do

- Do not delete `quranPrisma` from `app/utils/db.ts`, `prisma/quran/`, `compose.yml` `quran-db`, or `scripts/quran-seed/` — final DB retirement belongs to `#751`.
- Do not change `e2e/tests/search.spec.ts` or `e2e/tests/search-results-page.spec.ts` assertions unless an online-DB-only assumption conflicts (none found in sweep: `**/api/search/**` routes are only blocked in offline specs to verify 0 hits).
- Do not add a new search index load banner or eager layout fetch — `search-index.json` and `chapters.json` already precache on SW install and fetch lazily on first search intent (ADR 0049).

## Decisions Made

- **Snippet construction from `words.json` positions vs splitting `words_uthmani_hafs`:** 212 rub-starting verses begin with `۞ ` inside word position `1` (e.g. `2:26:1` = `۞ إِنَّ`). Splitting `words_uthmani_hafs` on whitespace would count `۞` as an extra word and truncate one word early vs `Word.findMany(..., orderBy: { position: "asc" })`. Verified `0` position gaps across all 6,236 verses in `public/quran/words.json`, so reading contiguous positions `1..VERSE_SNIPPET_WORD_LIMIT+1` preserves exact token-count parity.
- **Sweep check (step 3b):**
  - E2E specs (`e2e/tests/search.spec.ts`, `search-results-page.spec.ts`): `search-results-page.spec.ts` only intercepts `**/api/search/**` in offline tests to assert `searchApiCalls === 0`; deleting those endpoints aligns cleanly.
  - Unit tests: `app/lib/plans/resolve-units.test.ts` and `app/lib/plans/validate-custom-definition.test.ts` currently mock `quranPrisma` — both must be updated to drop the stale mock and run against static JSON directly.
  - Server-side marks cache: `app/lib/quran/static-data.ts` caches `words.json` and `verses.json` once per process with promise eviction on failure (`app/hooks/get-surahs.ts` already caches `chapters.json`).
