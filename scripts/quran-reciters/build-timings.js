/**
 * Builds normalized server-side word-timing files under `data/recitation-timings/<id>.json.gz`
 * for every `provider === "static-timings"` reciter in `data/reciters-manifest.json` (ADR 0082).
 *
 * Sources supported:
 *   - `muslimappuz`: fetches directly from https://github.com/muslimappuz/quran-word-timings (CC BY 4.0)
 *   - `qul`: reads locally downloaded QUL JSON from `data/qul-raw/<qulSlug>.json`
 *
 * Output schema per reciter (`NormalizedReciterTimings`):
 *   {
 *     "<chapterId>": {
 *       "d": durationMs,
 *       "v": [ [verseKey, timestampFrom, timestampTo, [[wordIndex1Based, startMs, endMs], ...]], ... ]
 *     }
 *   }
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const MANIFEST_PATH = path.join(__dirname, "../../data/reciters-manifest.json");
const OUT_DIR = path.join(__dirname, "../../data/recitation-timings");
const QUL_RAW_DIR = path.join(__dirname, "../../data/qul-raw");
const MUSLIMAPPUZ_RAW_BASE =
  "https://raw.githubusercontent.com/muslimappuz/quran-word-timings/main";

function clampVerseTimings(verses) {
  return verses.map((verse, i, arr) => {
    const [verseKey, timestampFrom, rawTo, segments] = verse;
    const next = arr[i + 1];
    const timestampTo =
      next && next[1] < rawTo ? Math.max(timestampFrom, next[1]) : rawTo;
    return [verseKey, timestampFrom, timestampTo, segments];
  });
}

function normalizeMuslimappuz(raw) {
  const surahBounds = raw["~s"];
  if (!surahBounds || typeof surahBounds !== "object") {
    throw new Error("Expected ~s surah bounds in muslimappuz full-surah JSON");
  }

  const chapters = {};
  for (let ch = 1; ch <= 114; ch++) {
    const boundsList = surahBounds[String(ch)];
    if (!Array.isArray(boundsList) || boundsList.length === 0) {
      throw new Error(`Missing ~s bounds for chapter ${ch}`);
    }

    const verses = [];
    for (let idx = 0; idx < boundsList.length; idx++) {
      const ayahNum = idx + 1;
      const verseKey = `${ch}:${ayahNum}`;
      const [timestampFrom, timestampTo] = boundsList[idx];
      const flat = raw[verseKey] || [];
      const segments = [];

      // muslimappuz flat format: [wordIdx0Based, nextWordIdx, relStartMs, relEndMs, ...]
      for (let i = 0; i + 3 < flat.length; i += 4) {
        const wordIndex = flat[i] + 1;
        const startMs = timestampFrom + flat[i + 2];
        const endMs = timestampFrom + flat[i + 3];
        if (Number.isFinite(wordIndex) && Number.isFinite(startMs) && Number.isFinite(endMs)) {
          segments.push([wordIndex, startMs, endMs]);
        }
      }

      verses.push([verseKey, timestampFrom, timestampTo, segments]);
    }

    const clamped = clampVerseTimings(verses);
    const durationMs = clamped.length > 0 ? clamped[clamped.length - 1][2] : 0;
    chapters[String(ch)] = { d: durationMs, v: clamped };
  }

  return chapters;
}

function parseQulVerseEntry(verseKey, entry) {
  const match = /^(\d+):(\d+)$/.exec(verseKey);
  if (!match || !entry) return null;
  const ch = Number(match[1]);
  const ayah = Number(match[2]);
  const timestampFrom = Number(entry.timestamp_from ?? entry.timestampFrom ?? 0);
  const timestampTo = Number(entry.timestamp_to ?? entry.timestampTo ?? 0);
  const segments = (entry.segments ?? [])
    .filter((s) => Array.isArray(s) && s.length === 3)
    .map((s) => [Number(s[0]), Number(s[1]), Number(s[2])]);

  return { ch, ayah, verse: [verseKey, timestampFrom, timestampTo, segments] };
}

function normalizeQul(raw) {
  let pairs;
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw["1:1"]) {
    pairs = Object.entries(raw);
  } else if (Array.isArray(raw)) {
    pairs = raw.map((entry) => [
      entry.verse_key ?? `${entry.surah_number ?? entry.surah}:${entry.ayah_number ?? entry.ayah}`,
      entry,
    ]);
  } else {
    throw new Error("Unsupported QUL JSON structure");
  }

  const byChapter = new Map();
  for (const [verseKey, entry] of pairs) {
    const parsed = parseQulVerseEntry(verseKey, entry);
    if (!parsed) continue;
    if (!byChapter.has(parsed.ch)) byChapter.set(parsed.ch, []);
    byChapter.get(parsed.ch).push({ ayah: parsed.ayah, verse: parsed.verse });
  }

  const chapters = {};
  for (let ch = 1; ch <= 114; ch++) {
    const items = byChapter.get(ch);
    if (!items || items.length === 0) {
      throw new Error(`Missing QUL verses for chapter ${ch}`);
    }
    items.sort((a, b) => a.ayah - b.ayah);
    const clamped = clampVerseTimings(items.map((x) => x.verse));
    const durationMs = clamped.length > 0 ? clamped[clamped.length - 1][2] : 0;
    chapters[String(ch)] = { d: durationMs, v: clamped };
  }

  return chapters;
}

async function buildEntry(entry) {
  const outPath = path.join(OUT_DIR, `${entry.id}.json.gz`);

  if (entry.source === "muslimappuz") {
    const url = `${MUSLIMAPPUZ_RAW_BASE}/${entry.sourceFile}`;
    console.log(`[${entry.id}] Fetching ${entry.name} from ${url}`);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url}: ${res.status}`);
    }
    const raw = JSON.parse(zlib.gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8"));
    const normalized = normalizeMuslimappuz(raw);
    const gz = zlib.gzipSync(JSON.stringify(normalized), { level: 9 });
    fs.writeFileSync(outPath, gz);
    console.log(`[${entry.id}] Wrote ${(gz.length / 1024).toFixed(1)} KB → ${path.relative(process.cwd(), outPath)}`);
    return true;
  }

  if (entry.source === "qul") {
    const rawPath = path.join(QUL_RAW_DIR, `${entry.qulSlug}.json`);
    if (!fs.existsSync(rawPath)) {
      console.warn(
        `[${entry.id}] SKIPPED ${entry.name} — download QUL JSON from https://qul.tarteel.ai/resources/recitation/${entry.qulSlug} and place at data/qul-raw/${entry.qulSlug}.json`,
      );
      return false;
    }
    const raw = JSON.parse(fs.readFileSync(rawPath, "utf8"));
    const normalized = normalizeQul(raw);
    const gz = zlib.gzipSync(JSON.stringify(normalized), { level: 9 });
    fs.writeFileSync(outPath, gz);
    console.log(`[${entry.id}] Wrote ${(gz.length / 1024).toFixed(1)} KB → ${path.relative(process.cwd(), outPath)}`);
    return true;
  }

  if (entry.source === "mms-fa") {
    console.log(
      `[${entry.id}] SKIPPED ${entry.name} — managed by offline MMS_FA forced aligner (preserving ${path.relative(process.cwd(), outPath)})`,
    );
    return false;
  }

  throw new Error(`Unknown static-timings source "${entry.source}" for reciter ${entry.id}`);
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const staticEntries = manifest.filter((e) => e.provider === "static-timings");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let built = 0;
  let skipped = 0;
  for (const entry of staticEntries) {
    const ok = await buildEntry(entry);
    if (ok) built++;
    else skipped++;
  }
  console.log(`Done — built ${built}, skipped ${skipped} static reciter timing file(s).`);
}

module.exports = {
  clampVerseTimings,
  normalizeMuslimappuz,
  normalizeQul,
};

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
