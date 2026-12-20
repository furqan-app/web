// Shared between the service worker (app/sw.ts) and the client hook
// (app/hooks/use-pwa-precache.ts). Both sides key storage off
// PAGES_CACHE_VERSION, so it must never be duplicated as a literal in either
// file — a drift would leave the dismissed flag and the cache pointing at
// different versions. See ADR 0014.
//
// mushaf-editions.ts has no DOM/React dependency (plain data), so importing
// it here — and transitively into the service worker — is safe.
import { QCF_V1_MUSHAF_ID, getMushafEdition } from "@utils/mushaf-editions";
import { LOCALES } from "@/i18n/locales.mjs";

// The edition the consent-gated first-run gate / post-install prompt download,
// and the one the SW's reader-HTML-miss probe falls back to. Independent of
// DEFAULT_MUSHAF_ID (ADR 0066): both are QCF V1 (mushaf 2) following Issue #709,
// but they remain decoupled so a future default change does not blow the iOS
// Cache Storage headroom ADR 0014 is built around (QCF V2's font set is ~2x QCF V1's).
// A user who wants QCF V2 offline downloads it explicitly from the Settings
// "Mushaf Layout" list (ADR 0014 Addendum 5). Do not point any first-run /
// install-prompt surface at DEFAULT_MUSHAF_ID.
export const PRECACHE_MUSHAF_ID = QCF_V1_MUSHAF_ID;

// Bumped manually (never automatically on every deploy) when a change affects
// cached page output (reader markup, font logic).
// v2: per-page content JSON moved under /quran/pages/{mushafId}/ when mushaf
// editions gained their own word placement (ADR 0033), so every v1 JSON entry
// is a stale path and must not be served.
export const PAGES_CACHE_VERSION = 2;
export const PAGES_CACHE_NAME = `pages-v${PAGES_CACHE_VERSION}`;

export const TOTAL_PAGES = 604;

// Bulk precache is edition-parameterized (ADR 0014 Addendum 5) — any
// registered edition can be independently downloaded from the Settings
// "Mushaf Layout" list, with its own sentinel/dismissed-flag/progress state.
// The first-run gate and post-install prompt stay scoped to PRECACHE_MUSHAF_ID
// only (ADR 0014 Addendum 2 / 11 still stand for those two surfaces).
export const pageFontUrl = (mushafId: number, id: number) =>
  getMushafEdition(mushafId).fontUrl(id);
export const pageJsonUrl = (mushafId: number, id: number) =>
  getMushafEdition(mushafId).pageJsonUrl(id);
export const versePagesUrl = (mushafId: number) =>
  `/quran/verse-pages/${mushafId}.json`;

// Derived from zero-dependency i18n/locales.mjs (ADR 0084) so the service
// worker, next.config.mjs, and client code share a single locale list without
// pulling next-intl into the worker bundle.
export const FALLBACK_LOCALES = LOCALES;

// The offline-navigation fallback document (ADR 0014 Addendum 3): page 1's
// real reader-page HTML, for every visitor (both locales) — independent of,
// and much smaller than, the consent-gated bulk 604-page download, so it works
// even on a fresh install before that download has ever run. It is an entry in
// Serwist's build-time precache manifest, appended by next.config.mjs's
// manifestTransforms and resolved with matchPrecache (ADR 0014 Addendum 7); it
// is NOT seeded by a custom install handler, which could complete having
// cached nothing while activate still dropped the previous deploy's cache.
// app/sw.ts serves it both as the setCatchHandler fallback for a failed
// navigation and as rows 2/3 of the reader-page decision tree; ReaderPager
// then self-corrects to whatever page was actually requested (or the last-read
// page) once it mounts.
export const fallbackDocumentUrl = (locale: (typeof FALLBACK_LOCALES)[number]) =>
  `/${locale}/pages/1`;

// Offline fallback for every OTHER failed navigation (ADR 0014 Addendum 4) — a
// failed nav to a non-reader route (e.g. /plans, /settings) used to also get
// fallbackDocumentUrl's Quran page-1 document, which left the user stuck
// looking at the wrong app with no self-correction (unlike the reader route,
// there is no jumpTo-equivalent for these routes). Static file, same
// no-React-runtime shape as launch.html — see public/offline-{ar,en}.html.
export const offlineFallbackUrl = (locale: (typeof FALLBACK_LOCALES)[number]) =>
  `/offline-${locale}.html`;

// Offline app-shell pages (ADR 0014 Addendum 10, #591; home roots added by
// Addendum 11, #720): /{locale}/marks, /{locale}/search, and the bare
// /{locale} home roots are precached shells like fallbackDocumentUrl above —
// the three exceptions to the terminal-doc rule, because all three pages
// resolve their content client-side. Both next.config.mjs and this module
// derive their locale list from i18n/locales.mjs (ADR 0084), and app/sw.ts's
// isAppShellPage rule serves query-bearing navigations from them. A seventh
// shell updates all three sites.

// Synthetic cache entry written only after a fully successful precache run.
// Per-edition (ADR 0014 Addendum 5) — a shared sentinel would report an
// edition "ready" the instant any OTHER edition's run finished. Living inside
// the versioned cache name makes it version-scoped for free, and reduces a
// completion check to one cache.match() instead of enumerating ~1200 entries.
// Never written for a partial run — a 603/604 cache cannot serve offline and
// must not report "ready".
// The sentinel alone is NOT proof of a servable cache — iOS can evict entries out
// from under a completed run (ADR 0014), and the old code only self-healed from
// that because it re-walked every page on every launch. It is therefore always
// validated against a page count derived from cache.keys() (pure string work, no
// per-entry reads) before being trusted. Do not treat its mere presence as
// "ready"; a partially-evicted cache must fall back to a resumable run.
export const precacheSentinelUrl = (mushafId: number) =>
  `/__fq-precache-complete-${mushafId}`;

// localStorage key recording that the user dismissed a download surface for a
// given edition (completed, skipped, or continued past failures). Per-edition
// for the same reason the sentinel is — dismissing the default edition's
// surface must not silently dismiss Tajweed's. Version-scoped so a deliberate
// PAGES_CACHE_VERSION bump re-prompts. Set on dismissal only — never on
// download start, so an interrupted run is re-offered rather than silently
// abandoned.
export const precacheDismissedKey = (mushafId: number) =>
  `fq-offline-prompt-dismissed-v${PAGES_CACHE_VERSION}-${mushafId}`;

// ---------------------------------------------------------------------------
// Active mushaf edition, mirrored client → service worker (ADR 0014 Addendum
// 8). The reader's edition lives in localStorage, which a worker cannot read,
// and the reader URL is edition-agnostic on purpose (ADR 0033 makes an edition
// a client-side choice, not a route) — so the SW has no other way to know which
// edition's page JSON + font the client is about to need. It needs that to
// decide whether skipping the network is safe on a reader-HTML cache miss.
//
// Its own cache, deliberately: pages-v{N} is discarded by a PAGES_CACHE_VERSION
// bump (which asserts the *download* is wrong, not the user's edition choice),
// and reader-html-{hash} is deleted on every deploy by the activate handler.
// Losing the marker is silent — row 2 quietly reverts to default-edition-only —
// so it must outlive both. The prefix also must not collide with
// READER_HTML_CACHE_PREFIX, which that same activate cleanup deletes by prefix.
// ---------------------------------------------------------------------------
export const PREFS_CACHE_VERSION = 1;
export const PREFS_CACHE_NAME = `fq-prefs-v${PREFS_CACHE_VERSION}`;

/** Synthetic cache entry holding the active edition id as text. */
export const ACTIVE_MUSHAF_URL = "/__fq-active-mushaf";

/**
 * Mirror the active edition for the service worker. Fire-and-forget by design:
 * it runs on every provider mount, nothing renders from it, and a failure only
 * costs the reader the instant-shell path on a later cold launch — never
 * correctness. `caches` is absent in insecure contexts, hence the guard.
 */
export function writeActiveMushafId(mushafId: number) {
  if (typeof caches === "undefined") return;
  caches
    .open(PREFS_CACHE_NAME)
    .then((cache) =>
      cache.put(ACTIVE_MUSHAF_URL, new Response(String(mushafId))),
    )
    .catch(() => {});
}

// Approximate wire size of a full precache, per edition, shown to the user
// before anything transfers — see each edition's `downloadSizeMb` in
// mushaf-editions.ts for the measurement note. Re-measure with:
//   du -sb public/fonts/v1/woff2 public/fonts/v4/colrv1/woff2
//   for f in public/quran/pages/{2,19}/*.json; do gzip -6 -c "$f" | wc -c; done
// PRECACHE_MUSHAF_ID, not DEFAULT_MUSHAF_ID — see ADR 0066.
export const OFFLINE_DOWNLOAD_MB =
  getMushafEdition(PRECACHE_MUSHAF_ID).downloadSizeMb;

// Fetch this many pages at once. There is deliberately no inter-page delay: the
// precache is always foreground and user-initiated now, so nothing competes with
// it for bandwidth. The previous 200ms-per-page throttle existed to protect an
// active reader's font fetches from a silent background precache, and imposed a
// hard 604 x 200ms ~= 2 minute floor. See ADR 0014 Addendum 2.
export const PRECACHE_CONCURRENCY = 6;

// ---------------------------------------------------------------------------
// Message contract between the page and the service worker.
//
// Both sides import these types so the payloads cannot drift silently: the SW
// posts `SwToClientMessage` and the hook narrows on the same union. A bare
// `Record<string, unknown>` on the SW side let a renamed field compile fine on
// one side and read as `undefined` on the other.
// ---------------------------------------------------------------------------

/**
 * Sent page → service worker. `mushafId` scopes every message to one edition's
 * run — two editions can download independently, so `runId` alone (unique but
 * edition-blind) is not enough to route a message to the right row. `runId`
 * still scopes a cancel to the specific run within that edition.
 */
export type ClientToSwMessage =
  | { type: "START_PRECACHE"; mushafId: number }
  | { type: "REQUEST_PRECACHE_STATUS"; mushafId: number }
  | { type: "CANCEL_PRECACHE"; mushafId: number; runId: number };

// ---------------------------------------------------------------------------
// Offline Recitation Audio (ADR 0046) — per-surah/juz downloads, reciter-
// scoped. Shared between app/sw.ts (the CacheFirst+RangeRequestsPlugin
// runtime rule) and app/hooks/use-recitation-download.ts (the client-side
// fetch+cache.put download step). Unlike the bulk page/font precache above,
// the download action itself does not go through service-worker
// message-passing — a single chapter's download is short enough to not need
// to survive tab backgrounding — so there is no message contract here, only
// the shared cache name and audio-CDN host.
// ---------------------------------------------------------------------------

// Bumped manually when the cached audio/metadata shape changes.
export const RECITATION_DOWNLOAD_CACHE_VERSION = 1;
export const RECITATION_DOWNLOAD_CACHE_NAME = `recitation-download-v${RECITATION_DOWNLOAD_CACHE_VERSION}`;

// Recitation audio CDNs — confirmed live to send `access-control-allow-origin: *`
// + `accept-ranges: bytes` (ADR 0046, ADR 0082) so RangeRequestsPlugin can serve
// real `<audio>` seeks from a fully-cached cross-origin response.
export const RECITATION_AUDIO_HOSTS = [
  "download.quranicaudio.com",
  "cdn.mp3quran.net",
  "audio-cdn.tarteel.ai",
] as const;

export function isRecitationAudioHost(hostname: string): boolean {
  return (RECITATION_AUDIO_HOSTS as readonly string[]).includes(hostname);
}

// The registry of what's deliberately downloaded lives in localStorage under
// the "recitationDownloads" key via app/utils/storage.ts's typed helper — no
// separate constant needed here, since a service worker has no synchronous
// localStorage access and this key is never read from app/sw.ts.

/** Sent service worker → every window client; each hook instance filters by `mushafId`. */
export type SwToClientMessage =
  | {
      type: "PRECACHE_PROGRESS";
      mushafId: number;
      runId: number;
      cached: number;
      failed: number;
      total: number;
      complete: boolean;
      done: boolean;
    }
  | {
      type: "PRECACHE_STATUS";
      mushafId: number;
      runId: number | null;
      cached: number;
      total: number;
      complete: boolean;
      running: boolean;
    };

// ---------------------------------------------------------------------------
// Offline Tafsir (ADR 0060) — whole-edition downloads. A foreground client
// fetch+cache.put loop (app/hooks/use-tafsir-download.ts) stores each surah's
// `by_chapter?per_page=300` response under a synthetic key in this cache;
// app/lib/tafsir/offline-cache.ts reads it back, and qdcTafsirProvider.getTafsir
// falls back to it. app/sw.ts's only involvement is one NetworkOnly rule for
// QDC_TAFSIR_HOST (keeping these responses out of defaultCache's shared 32-entry
// cross-origin NetworkFirst cache and its 10s timeout) plus a prefix-scoped
// activate cleanup.
//
// Bumped manually when the cached blob shape changes. A bump orphans the old
// cache UNLESS app/sw.ts's activate handler deletes TAFSIR_DOWNLOAD_CACHE_PREFIX
// entries other than the current name — it does; keep it that way.
// ---------------------------------------------------------------------------
export const TAFSIR_DOWNLOAD_CACHE_VERSION = 1;
export const TAFSIR_DOWNLOAD_CACHE_PREFIX = "tafsir-download-v";
export const TAFSIR_DOWNLOAD_CACHE_NAME = `${TAFSIR_DOWNLOAD_CACHE_PREFIX}${TAFSIR_DOWNLOAD_CACHE_VERSION}`;

// QDC's public tafsir API host. Same origin serves both `by_ayah` (live reads)
// and `by_chapter` (downloads); the NetworkOnly rule matches the whole
// `/api/qdc/tafsirs/` path so neither pollutes the cross-origin cache.
export const QDC_TAFSIR_HOST = "api.qurancdn.com";

// Every downloaded surah is stored at `/__fq-tafsir/{editionId}/{chapter}` —
// same-origin synthetic keys, never fetched over the network (the download URL
// is QDC's `by_chapter`, a different URL).
export const tafsirChapterCachePrefix = (editionId: number) =>
  `/__fq-tafsir/${editionId}/`;
export const tafsirChapterCacheUrl = (editionId: number, chapter: number) =>
  `${tafsirChapterCachePrefix(editionId)}${chapter}`;

// A full tafsir edition is every surah.
export { QURAN_LAST_CHAPTER_ID as TAFSIR_TOTAL_CHAPTERS } from "@/app/constants/recitation";

// Same-tab coordination is the download-manager singleton (app/lib/tafsir/
// download-manager.ts) — every component renders from its one snapshot, so no
// custom window event is needed. Cross-tab changes arrive via the native
// `storage` event, which the manager listens for while it has subscribers.

// ---------------------------------------------------------------------------
// On-device Recitation Tracker (ADR 0080) — `@tilawa/core` caches its own
// ONNX model and phoneme reference inside `TILAWA_MODEL_CACHE_NAME` via the
// Cache API, while version-pinned pure-WASM onnxruntime-web files are served
// same-origin from `TILAWA_LOCAL_ORT_BASE_PATH` (or an optional mirror) and
// cached by `app/sw.ts` in `TILAWA_ORT_CACHE_NAME`.
// ---------------------------------------------------------------------------
export const TILAWA_ASSET_HOST = "tilawa.dev";
export const TILAWA_DEFAULT_ASSET_BASE = "https://tilawa.dev/v2/";
export const TILAWA_MODEL_CACHE_NAME = "tilawa-models";
export const TILAWA_ORT_RUNTIME_VERSION = "1.30.0";
export const TILAWA_LOCAL_ORT_PREFIX = "/ort/";
export const TILAWA_LOCAL_ORT_BASE_PATH = `${TILAWA_LOCAL_ORT_PREFIX}${TILAWA_ORT_RUNTIME_VERSION}/`;
export const TILAWA_ORT_CACHE_VERSION = 3;
export const TILAWA_ORT_CACHE_PREFIX = "tilawa-ort-v";
export const TILAWA_ORT_CACHE_NAME = `${TILAWA_ORT_CACHE_PREFIX}${TILAWA_ORT_CACHE_VERSION}`;
export const TAJWEEDFORMER_REF_INDEX_DB = "tajweedformer-ref-index-v1";
export const QURANLAB_LOADER_CACHE_NAME = "quranlab-loader-v1";

/**
 * Matches Quran Lab's top-level TajweedFormer V4 bootstrap loader script
 * (`/4/loader.js` or pinned `/4/loader@<app-id>.js`). Cached with
 * StaleWhileRevalidate in `app/sw.ts` so offline launches can still boot the
 * hosted frame after initial setup (ADR 0085).
 */
export function isQuranLabLoaderUrl(url: URL): boolean {
  return (
    url.hostname.toLowerCase() === "web.quranlab.ai" &&
    /^\/4\/loader(?:@[^/]+)?\.js$/i.test(url.pathname)
  );
}

/**
 * Matches every host the hosted Quran Lab TajweedFormer SDK (API 4) may talk
 * to: loader/engine frame, model/API hosts and the shared-recording storage.
 * Used by app/sw.ts to short-circuit with NetworkOnly ahead of Serwist's
 * cross-origin NetworkFirst rule.
 */
export const QURANLAB_SDK_HOST_SUFFIXES = [
  ".quranlab.ai",
  ".tajweedformer.com",
  ".r2.cloudflarestorage.com",
] as const;

export function isQuranLabSdkUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return QURANLAB_SDK_HOST_SUFFIXES.some(
    (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
  );
}

/**
 * Normalizes an optional Tilawa `assetBase` URL (e.g. a Hugging Face Hub
 * `/resolve/main/v2/` or R2 base) so it ends with a trailing `/` and allows
 * only `https:` origins (or `http://localhost` / `127.0.0.1` for local dev).
 */
export function normalizeTilawaAssetBase(
  raw?: string | null,
): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocalHttp) {
      return undefined;
    }
    if (!parsed.pathname.endsWith("/")) {
      parsed.pathname = `${parsed.pathname}/`;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export const TILAWA_MIRROR_ASSET_BASE = normalizeTilawaAssetBase(
  process.env.NEXT_PUBLIC_TILAWA_ASSET_BASE,
);

function matchesAssetBasePrefix(
  url: URL,
  baseStr: string,
  subpaths: readonly string[],
): boolean {
  try {
    const base = new URL(baseStr);
    if (url.origin !== base.origin) return false;
    return subpaths.some((sub) =>
      url.pathname.startsWith(`${base.pathname}${sub}`),
    );
  } catch {
    return false;
  }
}

/** Matches Tilawa model + phoneme reference URLs (default, configured mirror, and HF CDN redirects). */
export function isTilawaModelOrReferenceUrl(
  url: URL,
  mirrorAssetBase: string | undefined = TILAWA_MIRROR_ASSET_BASE,
): boolean {
  if (
    matchesAssetBasePrefix(url, TILAWA_DEFAULT_ASSET_BASE, [
      "models/",
      "reference/",
    ])
  ) {
    return true;
  }
  if (
    mirrorAssetBase &&
    matchesAssetBasePrefix(url, mirrorAssetBase, ["models/", "reference/"])
  ) {
    return true;
  }
  // Hugging Face model weights redirect through *.hf.co Xet/CAS CDN hosts.
  return url.hostname.endsWith(".hf.co");
}

/** Matches version-pinned ONNX Runtime Web WASM/MJS URLs for CacheFirst SW caching. */
export function isTilawaOrtRuntimeUrl(
  url: URL,
  mirrorAssetBase: string | undefined = TILAWA_MIRROR_ASSET_BASE,
  sameOrigin?: boolean,
): boolean {
  const isSameOrigin =
    sameOrigin ??
    (typeof self !== "undefined" &&
      typeof self.location?.origin === "string" &&
      url.origin === self.location.origin);
  if (isSameOrigin && url.pathname.startsWith(TILAWA_LOCAL_ORT_PREFIX)) {
    return true;
  }
  if (matchesAssetBasePrefix(url, TILAWA_DEFAULT_ASSET_BASE, ["runtime/ort/"])) {
    return true;
  }
  if (
    mirrorAssetBase &&
    matchesAssetBasePrefix(url, mirrorAssetBase, ["runtime/ort/"])
  ) {
    return true;
  }
  return false;
}
