import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const stripJsonImportAttrs = require("./strip-json-import-attrs.cjs");
const acorn = require("next/dist/compiled/acorn");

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

  it("allows Next.js 14 acorn to parse all affected @tilawa/core dist files", () => {
    const files = [
      "node_modules/@tilawa/core/dist/registry.js",
      "node_modules/@tilawa/core/dist/runtime/registry.js",
      "node_modules/@tilawa/core/dist/tilawa.js",
    ];

    for (const rel of files) {
      const fullPath = path.resolve(process.cwd(), rel);
      const raw = fs.readFileSync(fullPath, "utf8");
      expect(() =>
        acorn.parse(raw, { ecmaVersion: "latest", sourceType: "module" }),
      ).toThrow();
      const transformed = stripJsonImportAttrs(raw);
      expect(() =>
        acorn.parse(transformed, { ecmaVersion: "latest", sourceType: "module" }),
      ).not.toThrow();
    }
  });
});
