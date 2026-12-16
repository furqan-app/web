import { test, expect, type Page } from "@playwright/test";
import {
  waitForReaderContent,
  getActivePanel,
  skipNonDesktop,
} from "../helpers/reader";

const RAIL_WIDTH = 56;

async function expectNavAndRailAligned(page: Page, expectedBottom: number) {
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const navRect = document.querySelector("nav")?.getBoundingClientRect();
        const barRect = document.querySelector(".fq-recitation-bar")?.getBoundingClientRect();
        return {
          navBottom: navRect ? Math.round(navRect.bottom) : null,
          barTop: barRect ? Math.round(barRect.y) : null,
        };
      });
    })
    .toEqual({ navBottom: expectedBottom, barTop: expectedBottom });
}

async function readChromeZAndScroll(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector("nav");
    const bar = document.querySelector(".fq-recitation-bar");
    return {
      barZ: bar ? Number(getComputedStyle(bar).zIndex) : null,
      navZ: nav ? Number(getComputedStyle(nav).zIndex) : null,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    };
  });
}

// Regression coverage for #807 (ADR 0079): desktop (>=1367px) always renders the
// 56px right-edge vertical recitation rail regardless of viewport height, adapts
// vertical padding and font size down to a 20px readability floor for zero scroll,
// and never overlaps the spread, arrows, or internal rail zones.
test.describe("Desktop recitation rail at all viewport heights", () => {
  test.beforeEach(async ({}, testInfo) => {
    skipNonDesktop(testInfo, "Desktop rail layout assertions require the desktop project");
  });

  for (const vp of [
    { width: 1536, height: 700, path: "/ar/pages/50" },
    { width: 1536, height: 700, path: "/ar/pages/1" },
    { width: 1536, height: 700, path: "/en/pages/50" },
    { width: 1440, height: 760, path: "/ar/pages/50" },
    { width: 1367, height: 620, path: "/ar/pages/50" },
    { width: 1440, height: 900, path: "/ar/pages/50" },
  ]) {
    test(`keeps 56px right-edge rail with zero overlap and zero scroll at ${vp.width}x${vp.height} (${vp.path})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(vp.path);
      await waitForReaderContent(page);

      const panel = getActivePanel(page);
      const metrics = await page.evaluate((expectedWidth) => {
        const rect = (el: Element | null) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return {
            x: Math.round(b.x),
            y: Math.round(b.y),
            w: Math.round(b.width),
            h: Math.round(b.height),
            right: Math.round(b.right),
            bottom: Math.round(b.bottom),
          };
        };
        const nav = rect(document.querySelector("nav"));
        const bar = rect(document.querySelector(".fq-recitation-bar"));
        const lead = rect(document.querySelector(".fq-rail-lead"));
        const transport = rect(document.querySelector(".fq-rail-transport"));
        const utils = rect(document.querySelector(".fq-rail-utils"));
        const visibleSpread = Array.from(document.querySelectorAll(".fq-spread"))
          .map((el) => rect(el))
          .find((b) => b && b.x < expectedWidth && b.right > 0) ?? null;
        const visibleArrows = Array.from(document.querySelectorAll(".fq-nav-arrow"))
          .filter((el) => getComputedStyle(el).display !== "none")
          .map((el) => rect(el))
          .filter((b): b is NonNullable<typeof b> => Boolean(b && b.x < expectedWidth && b.right > 0));

        return {
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight,
          nav,
          bar,
          lead,
          transport,
          utils,
          visibleSpread,
          visibleArrows,
        };
      }, vp.width);

      expect(metrics.bar).not.toBeNull();
      expect(metrics.nav).not.toBeNull();
      expect(metrics.visibleSpread).not.toBeNull();

      // Right-edge 56px rail, never a bottom bar.
      expect(metrics.bar!.w).toBe(RAIL_WIDTH);
      expect(metrics.bar!.right).toBe(vp.width);
      expect(metrics.bar!.y).toBe(metrics.nav!.bottom);
      expect(metrics.bar!.bottom).toBe(vp.height);

      // Spread and visible nav arrows stay clear of the rail.
      expect(metrics.visibleSpread!.right).toBeLessThanOrEqual(metrics.bar!.x);
      for (const arrow of metrics.visibleArrows) {
        expect(arrow.right).toBeLessThanOrEqual(metrics.bar!.x);
      }
      await expect(panel.locator(".fq-safha-card").first()).toBeVisible();

      // Internal rail zones (lead / transport / utils) never collide and are horizontally centered.
      expect(metrics.lead!.bottom).toBeLessThanOrEqual(metrics.transport!.y);
      expect(metrics.transport!.bottom).toBeLessThanOrEqual(metrics.utils!.y);
      const barCenterX = metrics.bar!.x + metrics.bar!.w / 2;
      for (const zone of [metrics.lead!, metrics.transport!, metrics.utils!]) {
        const zoneCenterX = zone.x + zone.w / 2;
        expect(Math.abs(zoneCenterX - barCenterX)).toBeLessThanOrEqual(1);
      }

      // Zero vertical scrolling across the desktop fit band.
      expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
    });
  }

  test("enforces 20px readability floor on extreme short windows (1367x500)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1367, height: 500 });
    await page.goto("/ar/pages/50");
    await waitForReaderContent(page);

    const result = await page.evaluate(() => {
      const bar = document.querySelector(".fq-recitation-bar")?.getBoundingClientRect();
      const safha = Array.from(document.querySelectorAll(".fq-spread .fq-quran-safha")).find(
        (el) => {
          const b = el.getBoundingClientRect();
          return getComputedStyle(el).display !== "none" && b.x < window.innerWidth && b.right > 0;
        },
      );
      return {
        barWidth: bar ? Math.round(bar.width) : null,
        barRight: bar ? Math.round(bar.right) : null,
        fontSize: safha ? parseFloat(getComputedStyle(safha).fontSize) : null,
      };
    });

    expect(result.barWidth).toBe(RAIL_WIDTH);
    expect(result.barRight).toBe(1367);
    expect(result.fontSize).not.toBeNull();
    expect(result.fontSize!).toBeGreaterThanOrEqual(19.99);
  });

  test("leaves tablet band (1280x700) on compact single-row bottom bar without rail", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto("/ar/pages/50");
    await waitForReaderContent(page);

    const metrics = await page.evaluate(() => {
      const rect = (el: Element | null) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return {
          x: Math.round(b.x),
          y: Math.round(b.y),
          w: Math.round(b.width),
          h: Math.round(b.height),
          right: Math.round(b.right),
          bottom: Math.round(b.bottom),
          cy: b.y + b.height / 2,
        };
      };
      const barEl = document.querySelector(".fq-recitation-bar");
      return {
        bar: rect(barEl),
        barTopRadius: barEl ? getComputedStyle(barEl).borderTopLeftRadius : null,
        memLabelCount: document.querySelectorAll(".fq-recitation-mem-label").length,
        info: rect(document.querySelector(".fq-recitation-info")),
        transport: rect(document.querySelector(".fq-rail-transport")),
        utils: rect(document.querySelector(".fq-rail-utils")),
      };
    });

    expect(metrics.bar).not.toBeNull();
    expect(metrics.bar!.w).toBe(1280);
    expect(metrics.bar!.bottom).toBe(700);
    expect(metrics.bar!.x).toBe(0);
    expect(metrics.bar!.h).toBeLessThanOrEqual(60);
    expect(metrics.barTopRadius).toBe("24px");
    expect(metrics.memLabelCount).toBe(0);

    // Info, transport, and utilities sit on the same horizontal row without overlapping.
    expect(Math.abs(metrics.info!.cy - metrics.transport!.cy)).toBeLessThanOrEqual(4);
    expect(Math.abs(metrics.utils!.cy - metrics.transport!.cy)).toBeLessThanOrEqual(4);
    // In RTL, info is on the right and utils is on the left; transport sits strictly between.
    expect(metrics.utils!.right).toBeLessThanOrEqual(metrics.transport!.x);
    expect(metrics.transport!.right).toBeLessThanOrEqual(metrics.info!.x);
  });

  test("renders compact mobile bottom bar (390x844) without idle separator dot", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/ar/pages/50");
    await waitForReaderContent(page);

    const metrics = await page.evaluate(() => {
      const b = document.querySelector(".fq-recitation-bar")?.getBoundingClientRect();
      return {
        bar: b
          ? {
              w: Math.round(b.width),
              h: Math.round(b.height),
              bottom: Math.round(b.bottom),
            }
          : null,
        verseKeyCount: document.querySelectorAll(".fq-recitation-verse-key").length,
      };
    });

    expect(metrics.bar).not.toBeNull();
    expect(metrics.bar!.w).toBe(390);
    expect(metrics.bar!.bottom).toBe(844);
    expect(metrics.bar!.h).toBeLessThanOrEqual(84);
    expect(metrics.verseKeyCount).toBe(0);
  });

  test("aligns rail below taller nav under larger browser root font size (20px) with zero scroll", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1536, height: 700 });
    await page.goto("/ar/pages/50");
    await waitForReaderContent(page);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "20px";
    });

    await expectNavAndRailAligned(page, 70);

    const metrics = await readChromeZAndScroll(page);
    expect(metrics.barZ).toBeLessThan(metrics.navZ!);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
  });

  test("tracks dynamic banner mount and dismissal above nav without overlapping nav or scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1536, height: 700 });
    await page.goto("/ar/pages/50");
    await waitForReaderContent(page);

    await page.evaluate(() => {
      const nav = document.querySelector("nav");
      const banner = document.createElement("div");
      banner.id = "test-sw-banner";
      banner.style.height = "48px";
      nav?.parentElement?.insertBefore(banner, nav);
    });

    await expectNavAndRailAligned(page, 104);

    const withBanner = await readChromeZAndScroll(page);
    expect(withBanner.barZ).toBeLessThan(withBanner.navZ!);
    expect(withBanner.scrollHeight).toBeLessThanOrEqual(withBanner.innerHeight);

    await page.evaluate(() => {
      document.getElementById("test-sw-banner")?.remove();
    });

    await expectNavAndRailAligned(page, 56);
  });

  for (const tc of [
    { width: 768, height: 1024, path: "/ar/pages/49" },
    { width: 768, height: 1024, path: "/ar/pages/50" },
    { width: 768, height: 1024, path: "/en/pages/50" },
    { width: 820, height: 1180, path: "/ar/pages/49" },
  ]) {
    test(`fills portrait tablet width without stack-layer bleed at ${tc.width}x${tc.height} (${tc.path})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: tc.width, height: tc.height });
      await page.goto(tc.path);
      await waitForReaderContent(page);

      const metrics = await page.evaluate((vw) => {
        const panel = document.querySelectorAll(".fq-reader-panel")[1];
        const safha = Array.from(panel?.querySelectorAll(".fq-quran-safha") ?? []).find(
          (el) => !el.closest(".fq-safha-partner"),
        );
        const card = safha?.closest(".fq-safha-card") ?? null;
        const cardRect = card?.getBoundingClientRect() ?? null;
        const afterStyle = card ? getComputedStyle(card, "::after") : null;
        const rows = Array.from(safha?.querySelectorAll(".fq-safha-row") ?? []);
        const maxRowW = rows.reduce((m, r) => Math.max(m, r.getBoundingClientRect().width), 0);
        const minRowLeft = rows.reduce((m, r) => Math.min(m, r.getBoundingClientRect().left), 9999);
        const maxRowRight = rows.reduce((m, r) => Math.max(m, r.getBoundingClientRect().right), 0);
        const visibleStackLayers = Array.from(document.querySelectorAll(".fq-stack-layer")).filter(
          (el) => {
            const b = el.getBoundingClientRect();
            return getComputedStyle(el).display !== "none" && b.width > 0 && b.x < vw && b.right > 0;
          },
        ).length;

        return {
          visibleStackLayers,
          cardX: cardRect ? Math.round(cardRect.x) : null,
          cardRight: cardRect ? Math.round(cardRect.right) : null,
          afterWidth: afterStyle?.width ?? null,
          afterEdge:
            afterStyle && (afterStyle.right === "0px" || afterStyle.left === "0px")
              ? afterStyle.right === "0px"
                ? "right"
                : "left"
              : null,
          fontSize: safha ? parseFloat(getComputedStyle(safha).fontSize) : 0,
          maxRowW,
          minRowLeft,
          maxRowRight,
          safhaClippedY: safha ? safha.scrollHeight > safha.clientHeight + 1 : true,
          docOverflowY: document.documentElement.scrollHeight > window.innerHeight,
        };
      }, tc.width);

      expect(metrics.visibleStackLayers).toBe(0);
      expect(metrics.cardX).toBe(0);
      expect(metrics.cardRight).toBe(tc.width);
      expect(metrics.afterWidth).toBe("12px");
      expect(metrics.afterEdge).toBe(tc.path.endsWith("/49") ? "right" : "left");
      expect(metrics.fontSize).toBeGreaterThan(40);
      expect(metrics.maxRowW).toBeGreaterThanOrEqual(tc.width * 0.8);
      expect(metrics.minRowLeft).toBeGreaterThanOrEqual(12);
      expect(metrics.maxRowRight).toBeLessThanOrEqual(tc.width - 12);
      expect(metrics.safhaClippedY).toBe(false);
      expect(metrics.docOverflowY).toBe(false);
    });
  }
});
