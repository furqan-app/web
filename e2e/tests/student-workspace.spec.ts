import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { waitForReaderContent, getActivePanel } from "../helpers/reader";
import {
  authenticateAsUser,
  clearAuth,
  clearUserPlans,
  createTestPlan,
  DEFAULT_E2E_USER,
} from "../helpers/auth";
import {
  SECONDARY_E2E_USER,
  seedTestUsers,
  clearAllGrantsAndCodes,
  createE2EGrant,
  seedE2EWordMark,
  seedE2EMemorization,
  clearUserMemorizations,
} from "../helpers/mushaf";

const SHOT_DIR = process.env.UX_SHOT_DIR || "";
async function maybeShot(page: import("@playwright/test").Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), fullPage: false });
}

const FULL_PERMS = {
  mushafMarksView: true,
  mushafMarksEdit: true,
  marksListView: true,
  marksListEdit: true,
  plansView: true,
  plansEdit: true,
  progressView: true,
  heartView: true,
  heartEdit: true,
};

const VIEW_ONLY_PERMS = {
  mushafMarksView: true,
  mushafMarksEdit: false,
  marksListView: true,
  marksListEdit: false,
  plansView: true,
  plansEdit: false,
  progressView: true,
  heartView: true,
  heartEdit: false,
};

test.describe.configure({ mode: "serial" });

test.describe("Epic #875 — Granular Permissions & Student Workspace", () => {
  test.beforeAll(async () => {
    await seedTestUsers();
  });

  test.beforeEach(async ({ context }) => {
    await clearAuth(context);
    await clearAllGrantsAndCodes();
    await clearUserPlans(DEFAULT_E2E_USER.id);
    await clearUserMemorizations(DEFAULT_E2E_USER.id);
  });

  test("student hub: custom permissions matrix, dialog editing & English LTR", async ({
    page,
    context,
  }, testInfo) => {
    const isDesktop = testInfo.project.name === "desktop";

    await createE2EGrant("e2e-grant-hub-1", DEFAULT_E2E_USER.id, SECONDARY_E2E_USER.id, VIEW_ONLY_PERMS);

    await authenticateAsUser(context, DEFAULT_E2E_USER);
    await page.goto("/ar/mushaf");
    await expect(page.locator("main")).toBeVisible();

    await page.getByRole("tab", { name: "مخصّص" }).click();
    await expect(page.getByText("خريطة قلب القرآن")).toBeVisible();
    await maybeShot(page, isDesktop ? "01-hub-custom-matrix-ar-desktop" : "01-hub-custom-matrix-ar-mobile");

    await page.getByRole("button", { name: "الصلاحيات" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    if (isDesktop) await maybeShot(page, "02-hub-permissions-dialog-ar-desktop");
    await page.getByRole("button", { name: "إلغاء" }).first().click();

    if (isDesktop) {
      await page.goto("/en/mushaf");
      await page.getByRole("tab", { name: "Custom" }).click();
      await expect(page.getByText("Quran Heart Map")).toBeVisible();
      await maybeShot(page, "03-hub-custom-matrix-en-desktop");
    }
  });

  test("teacher workspace: overview, read-only reader, marks list, plans, progress & heart map", async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000);
    const isDesktop = testInfo.project.name === "desktop";
    const grantId = "e2e-grant-ws-ro";

    await createE2EGrant(grantId, DEFAULT_E2E_USER.id, SECONDARY_E2E_USER.id, VIEW_ONLY_PERMS);
    await seedE2EWordMark(
      DEFAULT_E2E_USER.id,
      DEFAULT_E2E_USER.id,
      1,
      "1:1:1",
      "forgetting",
      "ملاحظة للطالب للاختبار"
    );
    await createTestPlan(DEFAULT_E2E_USER.id, "daily-wird", { quantities: { reading: 5 } });
    await seedE2EMemorization(DEFAULT_E2E_USER.id, 1, 1, "mastered");
    await seedE2EMemorization(DEFAULT_E2E_USER.id, 2, 2, "needs_review");

    await authenticateAsUser(context, SECONDARY_E2E_USER);

    // 1. Overview
    await page.goto(`/ar/mushaf/${grantId}`);
    await expect(page.getByText("E2E Test User").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("مساحة عمل الطالب").first()).toBeVisible();
    await maybeShot(page, isDesktop ? "04-ws-overview-ar-desktop" : "04-ws-overview-ar-mobile");

    // 2. Read-only Reader (no workspace bar inside reader + MarkModal is read-only)
    await page.goto(`/ar/mushaf/${grantId}/pages/1`);
    await waitForReaderContent(page);
    await expect(page.getByText("مساحة عمل الطالب")).toHaveCount(0);
    await maybeShot(page, isDesktop ? "05-ws-reader-ro-ar-desktop" : "05-ws-reader-ro-ar-mobile");

    if (isDesktop) {
      const markedWord = getActivePanel(page).locator('[data-fq-word="1:1:1"]').first();
      await expect(markedWord).toBeVisible({ timeout: 10000 });
      await markedWord.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByText("عرض فقط").first()).toBeVisible();
      await expect(page.getByText("ملاحظة للطالب للاختبار")).toBeVisible();
      await maybeShot(page, "06-ws-markmodal-ro-ar-desktop");
    }

    // 3. Student Marks List (read-only)
    await page.goto(`/ar/mushaf/${grantId}/marks`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("ملاحظة للطالب للاختبار")).toBeVisible({ timeout: 10000 });
    await maybeShot(page, isDesktop ? "07-ws-marks-ro-ar-desktop" : "07-ws-marks-ro-ar-mobile");

    // 4. Student Plans (read-only: no reminders UI)
    await page.goto(`/ar/mushaf/${grantId}/plans`);
    await expect(page.getByText("خطط الطالب").first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("التنبيهات")).toHaveCount(0);
    await maybeShot(page, isDesktop ? "08-ws-plans-ro-ar-desktop" : "08-ws-plans-ro-ar-mobile");

    // 5. Student Progress Dashboard
    await page.goto(`/ar/mushaf/${grantId}/progress`);
    await expect(page.getByText("التلاوة").first()).toBeVisible({ timeout: 15000 });
    await maybeShot(page, isDesktop ? "09-ws-progress-ar-desktop" : "09-ws-progress-ar-mobile");

    // 6. Student Heart Map (read-only: no painting tool radiogroup)
    await page.goto(`/ar/mushaf/${grantId}/heart`);
    await expect(page.getByText("حالة الحفظ").first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[role="radiogroup"]')).toHaveCount(0);
    await maybeShot(page, isDesktop ? "10-ws-heart-ro-ar-desktop" : "10-ws-heart-ro-ar-mobile");

    // 7. Full-access Heart Map & Overview check in English LTR (desktop)
    // Note: mushaf_access_grants has @@unique([owner_user, viewer_user]), so updating
    // permissions keeps the existing grantId.
    if (isDesktop) {
      await createE2EGrant(grantId, DEFAULT_E2E_USER.id, SECONDARY_E2E_USER.id, FULL_PERMS);
      await page.goto(`/en/mushaf/${grantId}`);
      await expect(page.getByText("Student workspace").first()).toBeVisible({ timeout: 10000 });
      await maybeShot(page, "11-ws-overview-en-desktop");

      await page.goto(`/en/mushaf/${grantId}/heart`);
      await expect(page.locator('[role="radiogroup"]')).toBeVisible({ timeout: 10000 });
      await maybeShot(page, "12-ws-heart-edit-en-desktop");
    }
  });
});
