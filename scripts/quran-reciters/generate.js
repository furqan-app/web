/**
 * Generates two immutable static JSON files, `public/quran/reciters-{ar,en}.json`
 * from the curated manifest `data/reciters-manifest.json` (ADR 0049, ADR 0082).
 *
 * Precached as part of the app shell (see globPublicPatterns in next.config.mjs),
 * so the client never hits any upstream reciters endpoint at launch.
 * Run manually whenever `data/reciters-manifest.json` changes:
 *   npm run generate:quran-reciters
 */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const ROOT_DIR = path.join(__dirname, "../..");
const MANIFEST_PATH = path.join(ROOT_DIR, "data/reciters-manifest.json");
const TIMINGS_DIR = path.join(ROOT_DIR, "data/recitation-timings");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const LOCALES_MODULE_URL = pathToFileURL(path.join(ROOT_DIR, "i18n/locales.mjs")).href;

function resolveAvatar(avatarPath) {
  if (!avatarPath) return null;
  const diskPath = path.join(PUBLIC_DIR, avatarPath.replace(/^\//, ""));
  return fs.existsSync(diskPath) ? avatarPath : null;
}

function assertEntriesReady(manifest) {
  const missing = [];
  for (const entry of manifest) {
    if (entry.provider !== "static-timings") continue;
    const timingPath = path.join(TIMINGS_DIR, `${entry.id}.json.gz`);
    if (!fs.existsSync(timingPath)) {
      missing.push(`[${entry.id}] ${entry.name} (data/recitation-timings/${entry.id}.json.gz)`);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Missing static timing file(s) for manifest entries:\n  - ${missing.join("\n  - ")}`,
    );
  }
}

const STYLE_AR = {
  Murattal: "مرتل",
  Mujawwad: "مجود",
  Muallim: "المعلم",
  "Kids repeat": "ترديد الأطفال",
};

function localizeStyle(style, locale) {
  if (!style) return null;
  if (locale === "ar") return STYLE_AR[style] ?? style;
  return style;
}

const STYLE_ORDER = {
  Murattal: 0,
  Mujawwad: 1,
  Muallim: 2,
  "Kids repeat": 3,
};

function generateForLocale(readyEntries, locale) {
  const sorted = [...readyEntries].sort((a, b) => {
    const nameA = locale === "ar" ? a.nameAr : a.nameEn;
    const nameB = locale === "ar" ? b.nameAr : b.nameEn;
    const cmp = nameA.localeCompare(nameB, locale);
    if (cmp !== 0) return cmp;
    return (STYLE_ORDER[a.style] ?? 99) - (STYLE_ORDER[b.style] ?? 99);
  });

  const mapped = sorted.map((entry) => ({
    id: entry.id,
    name: entry.name,
    translatedName: locale === "ar" ? entry.nameAr : entry.nameEn,
    style: localizeStyle(entry.style, locale),
    munfasilRule: entry.munfasilRule,
    avatar: resolveAvatar(entry.avatar),
  }));

  const outFile = path.join(PUBLIC_DIR, `quran/reciters-${locale}.json`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(mapped));
  console.log(`Done — wrote ${mapped.length} reciters → public/quran/reciters-${locale}.json`);
}

async function main() {
  const { LOCALES } = await import(LOCALES_MODULE_URL);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assertEntriesReady(manifest);
  for (const locale of LOCALES) {
    generateForLocale(manifest, locale);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
