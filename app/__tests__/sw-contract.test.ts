import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MUSHAF_ID,
  QCF_V1_MUSHAF_ID,
} from "@/app/utils/mushaf-editions";
import { PRECACHE_MUSHAF_ID } from "@/app/constants/offline";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("Service worker & Serwist contract (#760)", () => {
  const sw = read("app/sw.ts");
  const nextConfig = read("next.config.mjs");
  const proxy = read("proxy.ts");

  it("references self.__SW_MANIFEST exactly once in code for InjectManifest", () => {
    const codeOnly = sw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const matches = codeOnly.match(/self\.__SW_MANIFEST/g) ?? [];
    expect(matches).toHaveLength(1);
  });

  it("registers navigation-guarded reader/app-shell rules and all NetworkOnly rules ahead of ...defaultCache", () => {
    const runtimeStart = sw.indexOf("runtimeCaching: [");
    const runtimeEnd = sw.indexOf("serwist.addEventListeners()");
    expect(runtimeStart).toBeGreaterThan(-1);
    expect(runtimeEnd).toBeGreaterThan(runtimeStart);

    const swCode = sw
      .slice(runtimeStart, runtimeEnd)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const defaultCacheIdx = swCode.indexOf("...defaultCache");
    expect(defaultCacheIdx).toBeGreaterThan(-1);

    const navigateAndSessionMarkers = [
      'isSelfReaderPage(url) && request.mode === "navigate"',
      'isAppShellPage(url) && request.mode === "navigate"',
      'url.pathname === "/api/auth/session"',
    ];
    for (const marker of navigateAndSessionMarkers) {
      const idx = swCode.indexOf(marker);
      expect(idx, `missing rule marker: ${marker}`).toBeGreaterThan(-1);
      expect(idx, `rule must precede ...defaultCache: ${marker}`).toBeLessThan(
        defaultCacheIdx,
      );
    }

    const networkOnlyMarkers = [
      'url.pathname.startsWith("/api/qdc/tafsirs/")',
      "sameOrigin && isMarksApi(url)",
      "sameOrigin && isMemorizationApi(url)",
      "sameOrigin && (isGrantWorkspaceApi(url) || isGrantWorkspacePage(url))",
      "isTilawaModelOrReferenceUrl(url)",
      "isQuranLabSdkUrl(url)",
    ];

    for (const marker of networkOnlyMarkers) {
      const idx = swCode.indexOf(marker);
      expect(idx, `missing NetworkOnly rule marker: ${marker}`).toBeGreaterThan(-1);
      expect(idx, `rule must precede ...defaultCache: ${marker}`).toBeLessThan(
        defaultCacheIdx,
      );
      const ruleTail = swCode.slice(idx, idx + 200);
      expect(
        ruleTail,
        `rule must use new NetworkOnly(): ${marker}`,
      ).toContain("new NetworkOnly()");
    }

    // Launch session fetch must abort via AbortController at 3000ms (not networkTimeoutSeconds).
    expect(sw).toMatch(/AUTH_SESSION_NETWORK_TIMEOUT_MS\s*=\s*3000/);
    expect(swCode).toContain("new AbortController()");
    expect(swCode).toContain("AUTH_SESSION_NETWORK_TIMEOUT_MS");
    expect(sw).toContain("skipWaiting: true");
    expect(sw).toContain("clientsClaim: true");
    expect(sw).toContain("navigationPreload: true");
  });

  it("keeps activate stale-cache cleanup and route-aware offline catch handler", () => {
    expect(sw).toContain("READER_HTML_CACHE_PREFIX");
    expect(sw).toContain("TAFSIR_DOWNLOAD_CACHE_PREFIX");
    expect(sw).toContain("TILAWA_ORT_CACHE_PREFIX");
    expect(sw).toContain("serwist.setCatchHandler");
    expect(sw).toContain("serveReaderFallbackShell(url)");
    expect(sw).toContain("offlineFallbackUrl(fallbackLocale(url))");
    expect(sw).toContain("scheduleDeferredVerification");
  });

  it("pins globPublicPatterns to the app shell and injects shells via manifestTransforms", () => {
    const globMatch = nextConfig.match(/globPublicPatterns:\s*\[([\s\S]*?)\]/);
    expect(globMatch).not.toBeNull();
    const globBlock = globMatch![1];

    expect(globBlock).not.toMatch(/['"]\*\*\/\*['"]/);
    expect(globBlock).not.toContain("fonts/");
    expect(globBlock).not.toContain("quran/pages");

    for (const entry of [
      "'icons/**/*'",
      "'quran/chapters.json'",
      "'quran/search-index.json'",
      "'quran/verse-pages/*.json'",
      "'launch.html'",
      "quran/reciters-${locale}.json",
      "offline-${locale}.html",
    ]) {
      expect(globBlock).toContain(entry);
    }

    expect(nextConfig).toContain("manifestTransforms: [appendReaderFallbackShells]");
    expect(nextConfig).toMatch(/disable:\s*process\.env\.NODE_ENV\s*===\s*'development'/);

    // Strip comments before checking for banned option name.
    const configCode = nextConfig
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(configCode).not.toContain("additionalPrecacheEntries");
    expect(configCode).toContain('key: "_rsc"');
    expect(configCode).toContain('value: "no-store"');
  });

  it("preserves proxy pipe order and static-asset matcher exclusions", () => {
    const order = [
      "withInit",
      "withRequestId",
      "withReaderPageGate",
      "withIntl",
      "withAuth",
    ];
    const pipeBlock = proxy.slice(
      proxy.indexOf("pipeMiddlewares(["),
      proxy.indexOf("]);"),
    );
    let prev = -1;
    for (const step of order) {
      const idx = pipeBlock.indexOf(step);
      expect(idx, `missing proxy step: ${step}`).toBeGreaterThan(prev);
      prev = idx;
    }

    for (const exclusion of [
      "launch\\\\.html",
      "offline-[a-z-]+\\\\.html",
      "sw\\\\.js",
      "manifest\\\\.webmanifest",
      "icons/*",
      "fonts/*",
      "quran/*",
      "ort/*",
    ]) {
      expect(proxy).toContain(exclusion);
    }
    expect(proxy).not.toContain("icon\\\\.svg");
  });

  it("keeps PRECACHE_MUSHAF_ID pinned independently of DEFAULT_MUSHAF_ID (ADR 0066)", () => {
    const offlineConstants = read("app/constants/offline.ts");
    expect(offlineConstants).toMatch(
      /export const PRECACHE_MUSHAF_ID\s*=\s*QCF_V1_MUSHAF_ID/,
    );
    expect(offlineConstants).not.toMatch(
      /export const PRECACHE_MUSHAF_ID\s*=\s*DEFAULT_MUSHAF_ID/,
    );
    expect(PRECACHE_MUSHAF_ID).toBe(QCF_V1_MUSHAF_ID);
    expect(typeof DEFAULT_MUSHAF_ID).toBe("number");
  });
});
