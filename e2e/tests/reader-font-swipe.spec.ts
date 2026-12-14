import { test, expect } from "@playwright/test";
import {
  waitForReaderContent,
  waitForActivePanelContent,
  swipeReader,
  skipNonMobile,
} from "../helpers/reader";

// #833: after swiping forward far enough for warm-ahead faces to push the
// registry past its cap, back-swipes revealed pages whose face had been evicted
// and painted them in the fallback font. A visible safha must never paint with
// a face that is missing or not yet loaded — it shows the skeleton instead.
test.describe("Mobile: page fonts across long swipe runs", () => {
  test.beforeEach(async ({}, testInfo) => {
    skipNonMobile(testInfo, "Swipe-driven font eviction is a mobile gesture flow");
  });

  test("never paints a visible page with an unloaded face after 30 swipes forward and 30 back", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/ar/pages/300");
    await waitForReaderContent(page);

    await page.evaluate(() => {
      const w = window as unknown as { __fontIncidents: string[] };
      w.__fontIncidents = [];
      const faceStatus = (family: string) => {
        const statuses: string[] = [];
        document.fonts.forEach((f) => {
          if (f.family.replace(/"/g, "") === family) statuses.push(f.status);
        });
        return statuses.length ? statuses.join("|") : "none";
      };
      const tick = () => {
        document.querySelectorAll<HTMLElement>(".fq-quran-safha").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.right <= 0 || r.left >= innerWidth || r.width === 0) return;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || cs.display === "none") return;
          if (!el.querySelector(".fq-safha-row")) return;
          const family = cs.fontFamily.split(",")[0].replace(/"/g, "").trim();
          const status = faceStatus(family);
          if (status !== "loaded") w.__fontIncidents.push(`${family}:${status}`);
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    // Quran RTL: drag right is forward, drag left is backward.
    for (let i = 1; i <= 30; i++) {
      await swipeReader(page, 120);
      await expect(page).toHaveURL(`/ar/pages/${300 + i}`);
      // Rows must become visible, i.e. the page leaves the skeleton.
      await waitForActivePanelContent(page);
    }
    for (let i = 29; i >= 0; i--) {
      await swipeReader(page, -120);
      await expect(page).toHaveURL(`/ar/pages/${300 + i}`);
      await waitForActivePanelContent(page);
    }

    const incidents = await page.evaluate(
      () => (window as unknown as { __fontIncidents: string[] }).__fontIncidents,
    );
    expect(Array.from(new Set(incidents))).toEqual([]);
  });
});
