import { test, expect } from "@playwright/test";
import {
  getActivePanel,
  skipNonDesktop,
  waitForActivePanelContent,
  waitForReaderContent,
} from "../helpers/reader";

type RectSnapshot = {
  location: string;
  left: number;
  top: number;
  width: number;
  height: number;
};

async function measureWordRects(
  page: import("@playwright/test").Page,
): Promise<RectSnapshot[]> {
  return getActivePanel(page)
    .locator(".fq-qword[data-fq-word], .fq-ayah-end[data-fq-word]")
    .evaluateAll((els) =>
      els
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            location: el.getAttribute("data-fq-word") ?? "",
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          };
        }),
    );
}

function assertZeroReflow(
  baseline: RectSnapshot[],
  current: RectSnapshot[],
): void {
  expect(current.length).toBe(baseline.length);
  for (let i = 0; i < baseline.length; i++) {
    expect(current[i].location).toBe(baseline[i].location);
    expect(Math.abs(current[i].left - baseline[i].left)).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(current[i].top - baseline[i].top)).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(current[i].width - baseline[i].width)).toBeLessThanOrEqual(
      0.5,
    );
    expect(
      Math.abs(current[i].height - baseline[i].height),
    ).toBeLessThanOrEqual(0.5);
  }
}

test.describe("Memorization Mode Reader UI styling (#648)", () => {
  test("zero-reflow masking, landmark visibility, mark & hover suppression, and reveal/hint/error precedence", async ({
    page,
  }, testInfo) => {
    skipNonDesktop(
      testInfo,
      "Hover silhouette suppression requires fine pointer desktop",
    );

    await page.goto("/ar/pages/2");
    await waitForReaderContent(page);
    await waitForActivePanelContent(page);

    const panel = getActivePanel(page);
    const baselineRects = await measureWordRects(page);
    expect(baselineRects.length).toBeGreaterThan(10);

    const wordLocations = await panel
      .locator(".fq-qword[data-fq-word]:visible")
      .evaluateAll((els) =>
        els.slice(0, 7).map((el) => el.getAttribute("data-fq-word") ?? ""),
      );
    expect(wordLocations.length).toBe(7);
    const [w0, w1, w2, w3, w4, w5, w6] = wordLocations;

    // Simulate an existing personal forgetting-mark background on word 0
    await panel
      .locator(`.fq-qword[data-fq-word="${w0}"]:visible`)
      .first()
      .evaluate((el) => el.classList.add("bg-red-400/60"));

    // Activate memorization mode
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-fq-memorization", "active");
      document.documentElement.setAttribute(
        "data-fq-memorization-hide",
        "true",
      );
    });

    // All .fq-qword > span hidden (opacity: 0); .fq-ayah-end and .fq-bismillah stay visible (non-vacuous)
    const hiddenCheck = await panel.evaluate((root) => {
      const qwordSpans = Array.from(
        root.querySelectorAll(".fq-qword[data-fq-word] > span"),
      ).filter((el) => el.getClientRects().length > 0);
      const ayahEndSpans = Array.from(
        root.querySelectorAll(".fq-ayah-end > span"),
      ).filter((el) => el.getClientRects().length > 0);
      const bismillah = root.querySelector(".fq-bismillah");
      return {
        allQwordsHidden:
          qwordSpans.length > 0 &&
          qwordSpans.every((el) => getComputedStyle(el).opacity === "0"),
        allAyahEndsVisible:
          ayahEndSpans.length > 0 &&
          ayahEndSpans.every((el) => getComputedStyle(el).opacity === "1"),
        bismillahFound: Boolean(bismillah),
        bismillahOpacity: bismillah
          ? getComputedStyle(bismillah).opacity
          : null,
      };
    });
    expect(hiddenCheck.allQwordsHidden).toBe(true);
    expect(hiddenCheck.allAyahEndsVisible).toBe(true);
    expect(hiddenCheck.bismillahFound).toBe(true);
    expect(hiddenCheck.bismillahOpacity).toBe("1");

    // Personal mark background suppressed while hidden
    const suppressedBg = await panel
      .locator(`.fq-qword[data-fq-word="${w0}"]:visible`)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(suppressedBg).toBe("rgba(0, 0, 0, 0)");

    // Hovering an unrevealed word must not leak a drop-shadow filter or scale
    const hoverTarget = panel.locator(
      `.fq-qword[data-fq-word="${w2}"]:visible`,
    );
    await hoverTarget.hover();
    const hoverStyles = await hoverTarget.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { filter: cs.filter, transform: cs.transform };
    });
    expect(hoverStyles.filter).toBe("none");
    expect(hoverStyles.transform).toBe("none");
    await page.mouse.move(0, 0);

    assertZeroReflow(baselineRects, await measureWordRects(page));

    // Reveal first 4 words -> glyphs opacity 1 & personal mark background restored
    await page.evaluate(
      (locs) => {
        for (const loc of locs) {
          document
            .querySelectorAll(`[data-fq-word="${loc}"]`)
            .forEach((el) => el.classList.add("fq-word-revealed"));
        }
      },
      [w0, w1, w2, w3],
    );

    await expect
      .poll(() =>
        panel
          .locator(`.fq-qword[data-fq-word="${w0}"]:visible > span`)
          .evaluate((el) => getComputedStyle(el).opacity),
      )
      .toBe("1");

    const w0MarkRestoredBg = await panel
      .locator(`.fq-qword[data-fq-word="${w0}"]:visible`)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(w0MarkRestoredBg).not.toBe("rgba(0, 0, 0, 0)");

    const w4StillHidden = await panel
      .locator(`.fq-qword[data-fq-word="${w4}"]:visible > span`)
      .evaluate((el) => getComputedStyle(el).opacity);
    expect(w4StillHidden).toBe("0");
    assertZeroReflow(baselineRects, await measureWordRects(page));

    // Hint on w4 -> visible with warning background + dashed underline (distinct shape from error)
    await page.evaluate((loc) => {
      document
        .querySelectorAll(`[data-fq-word="${loc}"]`)
        .forEach((el) => el.classList.add("fq-word-hinted"));
    }, w4);

    await expect
      .poll(() =>
        panel
          .locator(`.fq-qword[data-fq-word="${w4}"]:visible > span`)
          .evaluate((el) => getComputedStyle(el).opacity),
      )
      .toBe("1");
    const hintStyles = await panel
      .locator(`.fq-qword[data-fq-word="${w4}"]:visible`)
      .evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          bg: cs.backgroundColor,
          bgImage: cs.backgroundImage,
          boxShadow: cs.boxShadow,
        };
      });
    expect(hintStyles.bg).not.toBe("rgba(0, 0, 0, 0)");
    expect(hintStyles.bgImage).toContain("repeating-linear-gradient");
    expect(hintStyles.boxShadow).toBe("none");
    assertZeroReflow(baselineRects, await measureWordRects(page));

    // Confirmed error on w5 (Tarteel "Correct Me") + precedence over hint on w4
    await page.evaluate(
      ({ errLoc, hintedLoc }) => {
        document
          .querySelectorAll(`[data-fq-word="${errLoc}"]`)
          .forEach((el) => el.classList.add("fq-word-error"));
        document
          .querySelectorAll(`[data-fq-word="${hintedLoc}"]`)
          .forEach((el) => el.classList.add("fq-word-error"));
      },
      { errLoc: w5, hintedLoc: w4 },
    );

    await expect
      .poll(() =>
        panel
          .locator(`.fq-qword[data-fq-word="${w5}"]:visible > span`)
          .evaluate((el) => getComputedStyle(el).opacity),
      )
      .toBe("1");

    const errorVsHint = await panel.evaluate(
      (root, { errLoc, hintOverrideLoc, nextHiddenLoc }) => {
        const findVisible = (loc: string): Element => {
          const found = Array.from(
            root.querySelectorAll(`.fq-qword[data-fq-word="${loc}"]`),
          ).find((el) => el.getClientRects().length > 0);
          if (!found) throw new Error(`Missing ${loc}`);
          return found;
        };
        const errEl = findVisible(errLoc);
        const overrideEl = findVisible(hintOverrideLoc);
        const hiddenSpan = findVisible(nextHiddenLoc).querySelector("span");
        return {
          errBg: getComputedStyle(errEl).backgroundColor,
          errBgImage: getComputedStyle(errEl).backgroundImage,
          errShadow: getComputedStyle(errEl).boxShadow,
          overrideBg: getComputedStyle(overrideEl).backgroundColor,
          overrideBgImage: getComputedStyle(overrideEl).backgroundImage,
          nextOpacity: hiddenSpan ? getComputedStyle(hiddenSpan).opacity : null,
        };
      },
      { errLoc: w5, hintOverrideLoc: w4, nextHiddenLoc: w6 },
    );
    expect(errorVsHint.errBg).not.toBe("rgba(0, 0, 0, 0)");
    expect(errorVsHint.errBg).not.toBe(hintStyles.bg);
    expect(errorVsHint.errBgImage).toBe("none");
    expect(errorVsHint.errShadow).toContain("inset");
    expect(errorVsHint.overrideBg).toBe(errorVsHint.errBg);
    expect(errorVsHint.overrideBgImage).toBe("none");
    expect(errorVsHint.nextOpacity).toBe("0");
    assertZeroReflow(baselineRects, await measureWordRects(page));

    // Deactivate removes masking cleanly
    await page.evaluate(() => {
      document.documentElement.removeAttribute("data-fq-memorization");
      document.documentElement.removeAttribute("data-fq-memorization-hide");
      document
        .querySelectorAll(".fq-word-revealed, .fq-word-hinted, .fq-word-error")
        .forEach((el) =>
          el.classList.remove(
            "fq-word-revealed",
            "fq-word-hinted",
            "fq-word-error",
          ),
        );
    });
    const afterDeactivateOpacity = await panel
      .locator(`.fq-qword[data-fq-word="${w6}"]:visible > span`)
      .evaluate((el) => getComputedStyle(el).opacity);
    expect(afterDeactivateOpacity).toBe("1");
  });

  test("resolves theme tokens across light, gold, and dark on desktop and mobile with prefers-reduced-motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/ar/pages/2");
    await waitForReaderContent(page);
    await waitForActivePanelContent(page);

    const panel = getActivePanel(page);
    const locs = await panel
      .locator(".fq-qword[data-fq-word]:visible")
      .evaluateAll((els) =>
        els.slice(0, 4).map((el) => el.getAttribute("data-fq-word") ?? ""),
      );
    expect(locs.length).toBe(4);
    const [revealedLoc, hintedLoc, errorLoc, maskedLoc] = locs;

    await page.evaluate(
      ({ r, h, e }) => {
        document.documentElement.setAttribute("data-fq-memorization", "active");
        document.documentElement.setAttribute(
          "data-fq-memorization-hide",
          "true",
        );
        document
          .querySelectorAll(`[data-fq-word="${r}"]`)
          .forEach((el) => el.classList.add("fq-word-revealed"));
        document
          .querySelectorAll(`[data-fq-word="${h}"]`)
          .forEach((el) => el.classList.add("fq-word-hinted"));
        document
          .querySelectorAll(`[data-fq-word="${e}"]`)
          .forEach((el) => el.classList.add("fq-word-error"));
      },
      { r: revealedLoc, h: hintedLoc, e: errorLoc },
    );

    const baselineRects = await measureWordRects(page);
    const resolvedByTheme = new Map<string, { hintBg: string; errBg: string }>();

    for (const themeClasses of [
      ["theme-light"],
      ["theme-gold"],
      ["theme-dark", "dark"],
    ]) {
      await page.evaluate((classes) => {
        document.documentElement.classList.remove(
          "theme-light",
          "theme-gold",
          "theme-dark",
          "dark",
        );
        document.documentElement.classList.add(...classes);
      }, themeClasses);

      const themeMetrics = await panel.evaluate(
        (root, { r, h, e, m }) => {
          const findVisible = (loc: string) => {
            const el = Array.from(
              root.querySelectorAll(`.fq-qword[data-fq-word="${loc}"]`),
            ).find((n) => n.getClientRects().length > 0);
            if (!el) throw new Error(`Missing ${loc}`);
            return el;
          };
          const rSpan = findVisible(r).querySelector("span")!;
          const hEl = findVisible(h);
          const hSpan = hEl.querySelector("span")!;
          const eEl = findVisible(e);
          const eSpan = eEl.querySelector("span")!;
          const mSpan = findVisible(m).querySelector("span")!;
          return {
            hintBg: getComputedStyle(hEl).backgroundColor,
            hintBgImage: getComputedStyle(hEl).backgroundImage,
            errBg: getComputedStyle(eEl).backgroundColor,
            errShadow: getComputedStyle(eEl).boxShadow,
            maskedOpacity: getComputedStyle(mSpan).opacity,
            rTransition: getComputedStyle(rSpan).transitionDuration,
            hTransition: getComputedStyle(hSpan).transitionDuration,
            eTransition: getComputedStyle(eSpan).transitionDuration,
          };
        },
        { r: revealedLoc, h: hintedLoc, e: errorLoc, m: maskedLoc },
      );

      expect(themeMetrics.maskedOpacity).toBe("0");
      expect(themeMetrics.hintBg).not.toBe("rgba(0, 0, 0, 0)");
      expect(themeMetrics.errBg).not.toBe("rgba(0, 0, 0, 0)");
      expect(themeMetrics.errBg).not.toBe(themeMetrics.hintBg);
      expect(themeMetrics.hintBgImage).toContain("repeating-linear-gradient");
      expect(themeMetrics.errShadow).toContain("inset");
      expect(themeMetrics.rTransition).toBe("0s");
      expect(themeMetrics.hTransition).toBe("0s");
      expect(themeMetrics.eTransition).toBe("0s");
      assertZeroReflow(baselineRects, await measureWordRects(page));

      resolvedByTheme.set(themeClasses[0], {
        hintBg: themeMetrics.hintBg,
        errBg: themeMetrics.errBg,
      });
    }

    // Light and dark themes must resolve to distinct semantic token colors
    expect(resolvedByTheme.get("theme-light")?.hintBg).not.toBe(
      resolvedByTheme.get("theme-dark")?.hintBg,
    );
    expect(resolvedByTheme.get("theme-light")?.errBg).not.toBe(
      resolvedByTheme.get("theme-dark")?.errBg,
    );
  });
});
