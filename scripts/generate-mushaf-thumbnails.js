/**
 * One-off script — renders a small "Mushaf Layout" settings thumbnail per
 * edition: the basmalah (verse 1:1) in that edition's own page-1 font,
 * cropped to a fixed size, saved to public/mushaf-previews/{mushafId}.png.
 *
 * Static, pre-rendered, run manually (`node scripts/generate-mushaf-thumbnails.js`)
 * — never at request time. Re-run only if page-1's font or static JSON changes.
 *
 * Reads the pre-resolved edition glyph strings directly from committed static
 * page JSON (`public/quran/pages/{mushafId}/1.json`): QCF fonts remap each word
 * to a page-local PUA codepoint sequence (ADR 0033).
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("@playwright/test");

const PUBLIC_DIR = path.join(__dirname, "..", "public");
const OUT_DIR = path.join(PUBLIC_DIR, "mushaf-previews");

const EDITIONS = [
  {
    mushafId: 2,
    fontFile: path.join(PUBLIC_DIR, "fonts/v1/woff2/p1.woff2"),
    usesColorGlyphs: false,
  },
  {
    mushafId: 1,
    fontFile: path.join(PUBLIC_DIR, "fonts/v2/woff2/p1.woff2"),
    usesColorGlyphs: false,
  },
  {
    mushafId: 19,
    fontFile: path.join(PUBLIC_DIR, "fonts/v4/colrv1/woff2/p1.woff2"),
    usesColorGlyphs: true,
  },
];

const WIDTH = 240;
const HEIGHT = 80;

/** The basmalah's glyph string, in word order, from an edition's static page 1 JSON. */
function readBasmalahGlyphs(mushafId, publicDir = PUBLIC_DIR) {
  const pagePath = path.join(publicDir, "quran/pages", String(mushafId), "1.json");
  const pageData = JSON.parse(fs.readFileSync(pagePath, "utf-8"));
  const basmalahWords = Object.entries(pageData.lines || {})
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([, words]) => words)
    .filter((word) => word.verse_key === "1:1")
    .map((word) => word.glyph);

  if (basmalahWords.length === 0) {
    throw new Error(
      `generate-mushaf-thumbnails: no verse 1:1 words found in ${pagePath} — ` +
        "run `npm run generate:quran` to regenerate static assets.",
    );
  }
  return basmalahWords.join(" ");
}

function htmlFor({ glyphs, fontFile, fontFamily, usesColorGlyphs }) {
  const fontUrl = `file://${fontFile}`;
  // Tajweed's COLRv1 font ignores CSS `color`; it paints its own baked-in
  // palette. base-palette 0 is the font's light palette (ADR 0023) — no
  // override-colors here, this is a small settings icon, not the reader.
  const paletteRule = usesColorGlyphs
    ? `@font-palette-values --Preview { font-family: "${fontFamily}"; base-palette: 0; }`
    : "";
  const paletteProp = usesColorGlyphs ? "font-palette: --Preview;" : "color: #2b2118;";

  return `<!doctype html>
<html>
<head>
<style>
  @font-face {
    font-family: "${fontFamily}";
    src: url("${fontUrl}") format("woff2");
  }
  ${paletteRule}
  html, body {
    margin: 0;
    padding: 0;
    background: transparent;
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
  }
  .snippet {
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: "${fontFamily}";
    font-size: 28px;
    direction: rtl;
    ${paletteProp}
  }
</style>
</head>
<body>
  <div class="snippet">${glyphs}</div>
</body>
</html>`;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });

    for (const edition of EDITIONS) {
      const glyphs = readBasmalahGlyphs(edition.mushafId);
      const fontFamily = `mushaf-preview-${edition.mushafId}`;
      // page.setContent() leaves the page on "about:blank", whose origin can't
      // load file:// font resources. Write to a temp .html and page.goto() it
      // instead, so the page's own origin is file:// and the @font-face load
      // is same-origin.
      const tmpHtmlPath = path.join(OUT_DIR, `_tmp-${edition.mushafId}.html`);
      fs.writeFileSync(
        tmpHtmlPath,
        htmlFor({ glyphs, fontFile: edition.fontFile, fontFamily, usesColorGlyphs: edition.usesColorGlyphs }),
      );
      await page.goto(`file://${tmpHtmlPath}`);
      // Wait for the @font-face to actually load before screenshotting —
      // otherwise the fallback system font gets captured instead.
      await page.evaluate((family) => document.fonts.load(`28px "${family}"`), fontFamily);
      await page.waitForTimeout(100);
      fs.unlinkSync(tmpHtmlPath);

      const outFile = path.join(OUT_DIR, `${edition.mushafId}.png`);
      await page.locator(".snippet").screenshot({ path: outFile, omitBackground: true });
      console.log(`Wrote ${outFile}`);
    }
  } finally {
    await browser.close();
  }
}

module.exports = { readBasmalahGlyphs };

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
