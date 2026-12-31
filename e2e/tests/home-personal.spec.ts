import { expect, test } from "@playwright/test";

test.describe("personal home", () => {
  test("shows a guest visit and preserves search and reader navigation", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("lastReadPage", "562"));
    await page.goto("/ar");
    await expect(page.getByText("١ يوم متتالي")).toBeVisible();
    const reading = page.getByRole("region", { name: "القراءة", exact: true });
    const resume = reading.getByRole("link", { name: "متابعة القراءة" });
    await expect(resume).toHaveAttribute("href", "/ar/pages/562");
    await expect(resume).toHaveAccessibleDescription(/الملك.*صفحة ٥٦٢/);
    await expect(reading.getByText("ورد اليوم")).toHaveCount(0);
    const search = page.getByRole("textbox", { name: /ابحث عن سورة/ });
    await search.fill("الملك");
    await expect(search).toBeFocused();
    await expect(page.getByRole("main").getByRole("link", { name: "متابعة القراءة" })).toHaveCount(0);
    await expect(page.locator("[data-surah-id]")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "سورة الملك" })).toHaveAttribute("href", "/ar/pages/562");
    await expect(page.getByText("١ يوم متتالي")).toHaveCount(0);
    await page.getByRole("button", { name: "مسح البحث" }).click();
    await expect(page.getByText("١ يوم متتالي")).toBeVisible();
    await expect(page.locator("[data-surah-id]")).toHaveCount(114);
    const box = await resume.boundingBox();
    if (!box) throw new Error("Resume reading link is not visible");
    await resume.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page).toHaveURL(/\/ar\/pages\/562$/);
  });

  for (const locale of ["ar", "en"]) {
    test(`keeps the ${locale} surah index in reading order`, async ({ page }, testInfo) => {
      await page.goto(`/${locale}`);
      const rtl = locale === "ar";
      const reading = page.getByRole("region", { name: rtl ? "القراءة" : "Reading", exact: true });
      const index = page.getByRole("region", { name: rtl ? "البحث والتنقل" : "Navigation search" });
      const rows = page.locator("[data-surah-id]");
      const first = rows.nth(0);
      const second = rows.nth(1);
      const third = rows.nth(2);
      await expect(first).toHaveAttribute("data-surah-id", "1");
      await expect(second).toHaveAttribute("data-surah-id", "2");
      await expect(third).toHaveAttribute("data-surah-id", "3");
      await first.focus();
      await page.keyboard.press("Tab");
      await expect(second).toBeFocused();

      const [a, b, c, readingBox, indexBox] = await Promise.all([
        first.boundingBox(), second.boundingBox(), third.boundingBox(), reading.boundingBox(), index.boundingBox(),
      ]);
      if (!a || !b || !c || !readingBox || !indexBox) throw new Error("Home reading and index sections are not visible");
      expect(a.height).toBeGreaterThanOrEqual(44);
      expect(a.width).toBeGreaterThanOrEqual(44);
      expect(indexBox.y).toBeGreaterThanOrEqual(readingBox.y + readingBox.height);
      if (testInfo.project.name === "mobile") {
        expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
        expect(b.x).toBe(a.x);
      } else {
        const d = await rows.nth(4).boundingBox();
        if (!d) throw new Error("Fifth surah card is not visible");
        expect(b.y).toBe(a.y);
        expect(c.y).toBe(a.y);
        expect(rtl ? a.x - b.x : b.x - a.x).toBeGreaterThan(0);
        expect(rtl ? b.x - c.x : c.x - b.x).toBeGreaterThan(0);
        expect(d.x).toBe(a.x);
        expect(d.y).toBeGreaterThanOrEqual(a.y + a.height);
      }
    });
  }

  test("hover moves interactive surfaces without changing their colors", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Hover requires a fine pointer");
    await page.goto("/ar");
    const card = page.locator(".fq-hover-card");
    const resume = card.getByRole("link", { name: "متابعة القراءة" });
    const colors = async () => resume.evaluate((element) => {
      const css = getComputedStyle(element);
      return [css.backgroundColor, css.borderColor, css.color];
    });
    const before = await colors();
    await resume.hover();
    await expect.poll(() => card.evaluate((element) => getComputedStyle(element).transform)).not.toBe("none");
    expect(await colors()).toEqual(before);

    const surah = page.locator('[data-surah-id="1"]');
    const rowColor = await surah.evaluate((element) => getComputedStyle(element).backgroundColor);
    await surah.hover();
    await expect.poll(() => surah.evaluate((element) => getComputedStyle(element).transform)).not.toBe("none");
    expect(await surah.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(rowColor);

    await resume.hover();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => card.evaluate((element) => getComputedStyle(element).transform)).toBe("none");
    expect(await colors()).toEqual(before);
  });
});
