import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CANONICAL_PAGE_MUSHAF_ID,
  DEFAULT_MUSHAF_ID,
  QCF_V1_MUSHAF_ID,
} from "@/app/utils/mushaf-editions";
import { PRECACHE_MUSHAF_ID } from "@/app/constants/offline";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function walkFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "generated") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

describe("Next 16 App Router & proxy.ts contract (#761)", () => {
  it("migrates middleware.ts to root proxy.ts with default pipeMiddlewares export", () => {
    expect(fs.existsSync(path.join(ROOT, "proxy.ts"))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, "middleware.ts"))).toBe(false);

    const proxy = read("proxy.ts");
    expect(proxy).toContain("export default pipeMiddlewares([");
    expect(proxy).toContain("export const config = {");
  });

  it("keeps revalidate = 300 on all static document routes (ADR 0035, ADR 0084)", () => {
    const routes = [
      "app/[locale]/page.tsx",
      "app/[locale]/pages/[id]/page.tsx",
      "app/[locale]/pages/vertical/page.tsx",
      "app/[locale]/share/verse/[surah]/[ayah]/page.tsx",
    ];
    for (const rel of routes) {
      expect(read(rel), `${rel} missing revalidate = 300`).toMatch(
        /export const revalidate\s*=\s*300;/,
      );
    }

    const readerPage = read("app/[locale]/pages/[id]/page.tsx");
    expect(readerPage).toMatch(/export const dynamicParams\s*=\s*true;/);
    expect(readerPage).toContain("getReaderStaticParams(params.locale)");
  });

  it("awaits params, searchParams, and headers() across App Router pages, layouts, and routes", () => {
    const routeFiles = [
      ...walkFiles(path.join(ROOT, "app/[locale]")).filter((f) =>
        /\/(page|layout)\.tsx$/.test(f),
      ),
      ...walkFiles(path.join(ROOT, "app/api")).filter((f) =>
        f.endsWith("/route.ts"),
      ),
    ];

    const syncParamHits: string[] = [];
    for (const file of routeFiles) {
      const text = fs.readFileSync(file, "utf8");
      // Exclude generateStaticParams which intentionally takes sync parent params.
      const stripped = text.replace(
        /export async function generateStaticParams\s*\([\s\S]*?\)\s*\{[\s\S]*?\n\}/g,
        "",
      );
      if (/\b(params|searchParams)\s*:\s*\{/.test(stripped)) {
        syncParamHits.push(path.relative(ROOT, file));
      }
    }
    expect(syncParamHits).toEqual([]);

    const codeFiles = [
      ...walkFiles(path.join(ROOT, "app")),
      ...walkFiles(path.join(ROOT, "lib")),
    ].filter((f) => !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"));

    const unawaitedHeaders: string[] = [];
    for (const file of codeFiles) {
      const text = fs
        .readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      if (!/from\s+["']next\/headers["']/.test(text)) continue;
      if (/(?<!await\s+)(?<!\.)\b(headers|cookies)\s*\(\)/.test(text)) {
        unawaitedHeaders.push(path.relative(ROOT, file));
      }
    }
    expect(unawaitedHeaders).toEqual([]);
  });

  it("keeps not-found boundaries free of headers() poisoning and uses plain <a> links + theme sync", () => {
    const rootNotFound = read("app/not-found.tsx")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(rootNotFound).not.toContain("next-intl");
    expect(rootNotFound).toContain("<DocumentShell");
    expect(rootNotFound).toContain("<NotFoundView");

    const notFoundView = read("app/components/NotFoundView.tsx")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(notFoundView).toContain("<ThemeClassSync");
    expect(notFoundView).not.toContain("next/link");
    expect(notFoundView).toContain("<a");
  });

  it("wires next/font local + google in DocumentShell and keeps mushaf ID constants separate (ADR 0066)", () => {
    const shell = read("app/components/DocumentShell.tsx");
    expect(shell).toContain('import localFont from "next/font/local"');
    expect(shell).toContain("next/font/google");
    expect(shell).toContain("--uthmanic");
    expect(shell).toContain("--surah-names");
    expect(shell).toContain("--tajawal");

    const editions = read("app/utils/mushaf-editions.ts");
    expect(editions).toMatch(
      /export const CANONICAL_PAGE_MUSHAF_ID\s*=\s*QCF_V1_MUSHAF_ID/,
    );
    expect(editions).not.toMatch(
      /export const CANONICAL_PAGE_MUSHAF_ID\s*=\s*DEFAULT_MUSHAF_ID/,
    );
    expect(DEFAULT_MUSHAF_ID).toBe(QCF_V1_MUSHAF_ID);
    expect(CANONICAL_PAGE_MUSHAF_ID).toBe(QCF_V1_MUSHAF_ID);
    expect(PRECACHE_MUSHAF_ID).toBe(QCF_V1_MUSHAF_ID);

    const generator = read("scripts/quran-static/generate.js");
    expect(generator).toMatch(/SEEDED_WORDS_MUSHAF_ID\s*=\s*2\b/);
    expect(generator).not.toMatch(/SEEDED_WORDS_MUSHAF_ID\s*=\s*DEFAULT_MUSHAF_ID/);
  });
});
