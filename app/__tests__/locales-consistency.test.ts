import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  LOCALES,
  RTL_LOCALES,
} from "@/i18n/locales.mjs";
import { getLanguageDirection } from "@/app/utils/i18n";
import { isSafeLocalePath } from "@/app/lib/shell/app-links";
import {
  getReaderStaticParams,
  MAX_MUSHAF_PAGES,
  parseCanonicalPageId,
} from "@/app/utils/reader-page-id";

const ROOT = process.cwd();

describe("Single-source-of-truth locales consistency (ADR 0084)", () => {
  it("keeps DEFAULT_LOCALE and LOCALE_METADATA aligned with LOCALES", () => {
    expect(LOCALES).toContain(DEFAULT_LOCALE);
    expect(LOCALE_METADATA.map((entry) => entry.code)).toEqual([...LOCALES]);
  });

  it("has matching message, offline fallback, and reciter assets for every locale", () => {
    for (const locale of LOCALES) {
      expect(
        fs.existsSync(path.join(ROOT, "messages", `${locale}.json`)),
        `missing messages/${locale}.json`,
      ).toBe(true);
      expect(
        fs.existsSync(path.join(ROOT, "public", `offline-${locale}.html`)),
        `missing public/offline-${locale}.html`,
      ).toBe(true);
      expect(
        fs.existsSync(
          path.join(ROOT, "public", "quran", `reciters-${locale}.json`),
        ),
        `missing public/quran/reciters-${locale}.json`,
      ).toBe(true);
    }
  });

  it("keeps public/launch.html lastReadPath locale whitelist in sync with LOCALES", () => {
    const launchHtml = fs.readFileSync(
      path.join(ROOT, "public", "launch.html"),
      "utf8",
    );
    const match = launchHtml.match(/\^\\\/\(\?:([a-z|]+)\)\\\/pages\\\//);
    expect(match).not.toBeNull();
    const launchLocales = match![1].split("|").sort();
    expect(launchLocales).toEqual([...LOCALES].sort());
  });

  it("maps RTL scripts (including future Urdu/Persian) to rtl and Latin scripts to ltr", () => {
    for (const rtl of RTL_LOCALES) {
      expect(getLanguageDirection(rtl)).toBe("rtl");
    }
    expect(getLanguageDirection("en")).toBe("ltr");
    expect(getLanguageDirection("fr")).toBe("ltr");
  });

  it("validates app-link locale paths against LOCALES", () => {
    for (const locale of LOCALES) {
      expect(isSafeLocalePath(`/${locale}`)).toBe(true);
      expect(isSafeLocalePath(`/${locale}/pages/250`)).toBe(true);
    }
    expect(isSafeLocalePath("/xx/pages/1")).toBe(false);
    expect(isSafeLocalePath("/api/auth/callback")).toBe(false);
  });
});

describe("parseCanonicalPageId", () => {
  it("accepts canonical page numbers 1..MAX_MUSHAF_PAGES", () => {
    expect(parseCanonicalPageId("1")).toBe(1);
    expect(parseCanonicalPageId("250")).toBe(250);
    expect(parseCanonicalPageId(String(MAX_MUSHAF_PAGES))).toBe(
      MAX_MUSHAF_PAGES,
    );
  });

  it.each([
    "0",
    "-1",
    String(MAX_MUSHAF_PAGES + 1),
    "999",
    "01",
    "007",
    "1.5",
    "1e2",
    "0x10",
    "%31",
    "abc",
    "vertical",
    "٢٥٠",
    "",
    " 1",
    "1 ",
  ])("rejects non-canonical or out-of-range id %j", (raw) => {
    expect(parseCanonicalPageId(raw)).toBeNull();
  });
});

describe("getReaderStaticParams (ADR 0084 Option B)", () => {
  it("generates all 604 pages for DEFAULT_LOCALE", () => {
    const params = getReaderStaticParams(DEFAULT_LOCALE);
    expect(params).toHaveLength(MAX_MUSHAF_PAGES);
    expect(params[0]).toEqual({ id: "1" });
    expect(params[params.length - 1]).toEqual({
      id: String(MAX_MUSHAF_PAGES),
    });
  });

  it("generates only page 1 for non-default locales", () => {
    expect(getReaderStaticParams("en")).toEqual([{ id: "1" }]);
    expect(getReaderStaticParams("ur")).toEqual([{ id: "1" }]);
  });
});
