import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const stripJsonImportAttrs = require("./strip-json-import-attrs.cjs");
const acorn = require("next/dist/compiled/acorn");

const JSON_IMPORT_ATTR_RE = /\bwith\s*\{\s*type\s*:\s*["']json["']\s*\}/g;

describe("strip-json-import-attrs webpack loader", () => {
  it("strips double-quoted and single-quoted JSON import attributes without altering normal imports", () => {
    const input = [
      'import a from "./a.json" with { type: "json" };',
      "import b from './b.json' with { type: 'json' };",
      'import { c } from "./c.js";',
    ].join("\n");

    const output = stripJsonImportAttrs(input);
    expect(output).toBe(
      [
        'import a from "./a.json";',
        "import b from './b.json';",
        'import { c } from "./c.js";',
      ].join("\n"),
    );
  });

  it("strips all JSON import attributes from affected @tilawa/core dist files and keeps them parseable", () => {
    const files = [
      "node_modules/@tilawa/core/dist/registry.js",
      "node_modules/@tilawa/core/dist/runtime/registry.js",
      "node_modules/@tilawa/core/dist/tilawa.js",
    ];

    for (const rel of files) {
      const fullPath = path.resolve(process.cwd(), rel);
      const raw = fs.readFileSync(fullPath, "utf8");
      const rawMatches = raw.match(JSON_IMPORT_ATTR_RE) ?? [];
      expect(rawMatches.length).toBeGreaterThan(0);

      const transformed = stripJsonImportAttrs(raw);
      expect(transformed.match(JSON_IMPORT_ATTR_RE)).toBeNull();
      expect(() =>
        acorn.parse(transformed, { ecmaVersion: "latest", sourceType: "module" }),
      ).not.toThrow();
    }
  });
});
