import { test, expect } from "@playwright/test";
import {
  getActivePanel,
  longPressWord,
  revealNavOverlay,
  skipNonDesktop,
  waitForActivePanelContent,
  waitForReaderContent,
} from "../helpers/reader";

test.describe("Memorization Reader Integration (#649)", () => {
  test("shows compact idle bar separating Listen and Memorize, opens first-use consent with CC BY 4.0, and protects masked words from MarkModal", async ({
    page,
  }) => {
    await page.goto("/ar/pages/2");
    await waitForReaderContent(page);
    await waitForActivePanelContent(page);

    // On mobile/tablet overlay mode, tap the reader to reveal nav & bottom bar.
    await revealNavOverlay(page);

    const bar = page.locator(".fq-recitation-bar");
    await expect(bar).toBeVisible();

    const listenBtn = bar.getByRole("button", { name: "استمع" });
    const memorizeBtn = bar.getByTestId("memorization-start-button");
    await expect(listenBtn).toBeVisible();
    await expect(memorizeBtn).toBeVisible();

    // Compact height check on mobile (<768px) — single-row idle bar
    const viewport = page.viewportSize();
    if (viewport && viewport.width < 768) {
      const box = await bar.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeLessThanOrEqual(64);
    }

    // First click while model is uncached opens consent dialog with CC BY 4.0 attribution
    await memorizeBtn.click();
    const consentDialog = page.getByRole("dialog");
    await expect(consentDialog).toBeVisible();
    await expect(consentDialog.getByText(/CC BY 4\.0/)).toBeVisible();
    await expect(
      consentDialog.locator('a[href="https://tilawa.dev"]'),
    ).toBeVisible();

    await consentDialog.getByRole("button", { name: "إلغاء" }).click();
    await expect(consentDialog).toBeHidden();

    // Hidden-word MarkModal click/long-press guard when memorization masking is active
    const panel = getActivePanel(page);
    const wordLocations = await panel
      .locator(".fq-qword[data-fq-word]:visible")
      .evaluateAll((els) =>
        els.slice(0, 2).map((el) => el.getAttribute("data-fq-word") ?? ""),
      );
    expect(wordLocations).toHaveLength(2);
    const [maskedWordLoc, revealedWordLoc] = wordLocations;

    await page.evaluate((revealedLoc) => {
      document.documentElement.setAttribute("data-fq-memorization", "active");
      document.documentElement.setAttribute(
        "data-fq-memorization-hide",
        "true",
      );
      document
        .querySelectorAll(`[data-fq-word="${revealedLoc}"]`)
        .forEach((el) => el.classList.add("fq-word-revealed"));
    }, revealedWordLoc);

    const maskedWord = panel
      .locator(`.fq-qword[data-fq-word="${maskedWordLoc}"]:visible`)
      .first();
    const revealedWord = panel
      .locator(`.fq-qword[data-fq-word="${revealedWordLoc}"]:visible`)
      .first();

    if (viewport && viewport.width >= 1024) {
      // Desktop: clicking an unrevealed masked word must NOT open MarkModal
      await maskedWord.click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Clicking a revealed word opens MarkModal normally
      await revealedWord.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Show mode: removing data-fq-memorization-hide allows clicking unrevealed word
      await page.evaluate(() => {
        document.documentElement.removeAttribute("data-fq-memorization-hide");
      });
      await maskedWord.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } else {
      // Mobile: long-pressing an unrevealed masked word must NOT open MarkModal
      await longPressWord(page, maskedWord);
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Long-pressing a revealed word opens MarkModal normally
      await longPressWord(page, revealedWord);
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Show mode: removing data-fq-memorization-hide allows long-pressing unrevealed word
      await page.evaluate(() => {
        document.documentElement.removeAttribute("data-fq-memorization-hide");
      });
      await longPressWord(page, maskedWord);
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }

    await page.evaluate(() => {
      document.documentElement.removeAttribute("data-fq-memorization");
      document.documentElement.removeAttribute("data-fq-memorization-hide");
      document
        .querySelectorAll(".fq-word-revealed")
        .forEach((el) => el.classList.remove("fq-word-revealed"));
    });
  });

  test("renders voice memorization model settings row with CC BY 4.0 attribution and disabled clear button when uncached", async ({
    page,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Direct Nav gear access in Settings sidebar check");

    await page.goto("/ar/pages/2");
    await waitForReaderContent(page);

    await page.getByRole("button", { name: "الإعدادات" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();

    await expect(sheet.getByText("نموذج التسميع الصوتي")).toBeVisible();
    await expect(
      sheet.locator('a[href="https://tilawa.dev"]'),
    ).toBeVisible();
    await expect(
      sheet.getByTestId("clear-memorization-model-button"),
    ).toBeDisabled();
  });
});
