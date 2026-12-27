import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import arMessages from "@/messages/ar.json";
import enMessages from "@/messages/en.json";

const ROOT = process.cwd();

function walkFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "generated") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function flattenEntries(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [subKey, subVal] of flattenEntries(
        value as Record<string, unknown>,
        full,
      )) {
        out.set(subKey, subVal);
      }
    } else {
      out.set(full, value);
    }
  }
  return out;
}

const ARABIC_ONLY_PLURAL_SUFFIXES = new Set([".zero", ".two", ".few", ".many"]);

function isAllowedArabicPluralSubkey(key: string, enMap: Map<string, unknown>) {
  const dot = key.lastIndexOf(".");
  if (dot === -1) return false;
  const suffix = key.slice(dot);
  if (!ARABIC_ONLY_PLURAL_SUFFIXES.has(suffix)) return false;
  const parent = key.slice(0, dot);
  return enMap.has(`${parent}.one`) && enMap.has(`${parent}.other`);
}

describe("i18n catalog parity & next-intl v4 contract (#757)", () => {
  const arMap = flattenEntries(arMessages as Record<string, unknown>);
  const enMap = flattenEntries(enMessages as Record<string, unknown>);

  it("keeps ar.json and en.json keys in parity (allowing Arabic-only ICU plural categories)", () => {
    const onlyInAr = [...arMap.keys()].filter(
      (k) => !enMap.has(k) && !isAllowedArabicPluralSubkey(k, enMap),
    );
    const onlyInEn = [...enMap.keys()].filter((k) => !arMap.has(k));

    expect(onlyInAr).toEqual([]);
    expect(onlyInEn).toEqual([]);
  });

  it("contains no empty-string translation values in ar.json or en.json", () => {
    const emptyAr = [...arMap.entries()]
      .filter(([, v]) => typeof v === "string" && v.trim() === "")
      .map(([k]) => k);
    const emptyEn = [...enMap.entries()]
      .filter(([, v]) => typeof v === "string" && v.trim() === "")
      .map(([k]) => k);

    expect(emptyAr).toEqual([]);
    expect(emptyEn).toEqual([]);
  });

  it("uses next-intl v4 APIs with zero deprecated v3 imports", () => {
    const routing = fs.readFileSync(path.join(ROOT, "i18n/routing.ts"), "utf8");
    expect(routing).toContain("defineRouting");
    expect(routing).toContain("createNavigation");
    expect(routing).toContain("./locales.mjs");

    const request = fs.readFileSync(path.join(ROOT, "i18n/request.ts"), "utf8");
    expect(request).toContain("requestLocale");

    const banned = [
      "unstable_setRequestLocale",
      "createSharedPathnamesNavigation",
      "createLocalizedPathnamesNavigation",
    ];
    const files = [
      ...walkFiles(path.join(ROOT, "app")),
      ...walkFiles(path.join(ROOT, "components")),
      ...walkFiles(path.join(ROOT, "i18n")),
      path.join(ROOT, "middleware.ts"),
    ].filter((f) => !f.endsWith("i18n-catalog-parity.test.ts"));

    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const token of banned) {
        if (text.includes(token)) {
          hits.push(`${path.relative(ROOT, file)}: ${token}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("calls setRequestLocale in every app/[locale] server page/layout importing next-intl/server", () => {
    const localeFiles = walkFiles(path.join(ROOT, "app/[locale]")).filter((f) =>
      /\/(page|layout)\.tsx$/.test(f),
    );
    const missing: string[] = [];
    for (const file of localeFiles) {
      const text = fs.readFileSync(file, "utf8");
      if (text.includes("next-intl/server") && !text.includes("setRequestLocale(")) {
        missing.push(path.relative(ROOT, file));
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps domain-agnostic components/ui/ free of translation hook calls", () => {
    const uiFiles = walkFiles(path.join(ROOT, "components/ui"));
    const hits: string[] = [];
    for (const file of uiFiles) {
      const text = fs.readFileSync(file, "utf8");
      if (/\b(useTranslations|getTranslations)\b/.test(text)) {
        hits.push(path.relative(ROOT, file));
      }
    }
    expect(hits).toEqual([]);
  });
});
