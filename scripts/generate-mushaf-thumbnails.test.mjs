import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { readBasmalahGlyphs } = require("./generate-mushaf-thumbnails.js");

const tempDirs = [];

function makeTempPublicDir(mushafId, lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "furqan-thumb-"));
  tempDirs.push(dir);
  const pageDir = path.join(dir, "quran/pages", String(mushafId));
  fs.mkdirSync(pageDir, { recursive: true });
  fs.writeFileSync(path.join(pageDir, "1.json"), JSON.stringify({ lines }));
  return dir;
}

describe("generate-mushaf-thumbnails readBasmalahGlyphs", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
    }
  });

  it("reads verse 1:1 glyphs from real static page 1 JSON for editions 2, 1, and 19", () => {
    for (const mushafId of [2, 1, 19]) {
      const glyphs = readBasmalahGlyphs(mushafId);
      expect(glyphs.length).toBeGreaterThan(0);
      expect(glyphs.split(" ").length).toBeGreaterThanOrEqual(4);
    }
  });

  it("sorts line keys numerically before filtering verse 1:1", () => {
    const publicDir = makeTempPublicDir(2, {
      "10": [{ verse_key: "1:1", glyph: "G2" }, { verse_key: "1:2", glyph: "SKIP" }],
      "9": [{ verse_key: "1:1", glyph: "G1" }],
    });

    expect(readBasmalahGlyphs(2, publicDir)).toBe("G1 G2");
  });

  it("throws a descriptive error when verse 1:1 has no glyphs", () => {
    const publicDir = makeTempPublicDir(2, {
      "1": [{ verse_key: "1:2", glyph: "X" }],
    });

    expect(() => readBasmalahGlyphs(2, publicDir)).toThrow(
      /no verse 1:1 words found.*npm run generate:quran/,
    );
  });
});
