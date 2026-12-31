import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import {
  waitForReaderContent,
  getActivePanel,
  skipNonDesktop,
  skipNonMobile,
  longPressWord,
  clearLocalMarksStore,
  openWordMarkModal,
  withStandaloneDisplayMode,
  waitForServiceWorker,
  getLocalMark,
} from "../helpers/reader";
import {
  authenticateAsUser,
  clearAuth,
  clearUserMarks,
} from "../helpers/auth";

test.describe.configure({ mode: "serial" });

/**
 * Standard setup helper for reader tests: clears marks (DB and local store),
 * sets auth cookies, navigates to page 1, and waits for reader content to mount.
 */
async function setupReaderSession(
  page: Page,
  context: BrowserContext,
  pageNumber = 1,
  locale = "ar"
) {
  await clearUserMarks();
  await authenticateAsUser(context);
  await clearLocalMarksStore(page);
  await page.goto(`/${locale}/pages/${pageNumber}`);
  await waitForReaderContent(page);
}

test.describe("Unauthenticated Gating", () => {
  test.beforeEach(async ({ context }) => {
    await clearAuth(context);
    await clearUserMarks();
  });

  test("signed-out user clicking word sees sign-in prompt in MarkModal without category options", async ({
    page,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Word click is desktop-oriented");

    await page.goto("/ar/pages/1");
    await waitForReaderContent(page);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(firstWord).toBeVisible();
    await firstWord.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Verify word label in Arabic ("تعليم كلمة")
    await expect(dialog.getByText("تعليم كلمة").first()).toBeVisible();

    // Verify unauthenticated prompt and sign-in button
    await expect(
      dialog.getByText("سجّل الدخول لوضع علامات على الكلمات والآيات")
    ).toBeVisible();
    const signInBtn = dialog.getByRole("button", { name: "تسجيل الدخول" });
    await expect(signInBtn).toBeVisible();

    // Category options and comment box must not exist
    await expect(dialog.locator("#mark-color-forgetting")).toBeHidden();
    await expect(dialog.getByPlaceholder(/أضف تعليقًا/)).toBeHidden();
  });

  test("signed-out user visiting /ar/marks sees signed-out prompt", async ({
    page,
  }) => {
    await page.goto("/ar/marks");
    await expect(page.locator("main")).toBeVisible();

    await expect(page.getByText("سجّل الدخول لرؤية علاماتك.")).toBeVisible();
    const signInBtn = page
      .locator("main")
      .getByRole("button", { name: "تسجيل الدخول" });
    await expect(signInBtn).toBeVisible();
  });
});

test.describe("Modal Lifecycle & Audio Actions", () => {
  test("modal dismissal via close button, backdrop overlay, and Escape key", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop dialog lifecycle");
    await setupReaderSession(page, context);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    const dialog = page.getByRole("dialog");

    // 1. Close via X button
    await firstWord.click();
    await expect(dialog).toBeVisible();
    const closeBtn = dialog.getByRole("button", { name: "إغلاق لوحة العلامة" });
    await closeBtn.click();
    await expect(dialog).toBeHidden();

    // 2. Close via Escape key
    await firstWord.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // 3. Close via backdrop click (click outside dialog content)
    await firstWord.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(dialog).toBeHidden();
  });

  test("word audio pronunciation button plays audio and 'Play from here' starts recitation", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop audio interactions");
    await setupReaderSession(page, context);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Word pronunciation button
    const pronunciationBtn = dialog.getByRole("button", {
      name: "استمع إلى النطق",
    });
    await expect(pronunciationBtn).toBeVisible();
    await pronunciationBtn.click();

    // "Play from here" recitation button
    const playFromHereBtn = dialog.getByRole("button", {
      name: "التشغيل من هنا",
    });
    await expect(playFromHereBtn).toBeVisible();
    await playFromHereBtn.click();

    // Modal closes upon starting recitation
    await expect(dialog).toBeHidden();
  });
});

test.describe("Word Mark Creation & Highlighting", () => {
  test("selecting category and optional comment saves mark and updates word class", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop mark flow");
    await setupReaderSession(page, context);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await expect(dialog.getByText("ضع علامة للمراجعة")).toBeVisible();
    const commentInput = dialog.getByPlaceholder(/أضف تعليقًا/);
    await expect(commentInput).toBeEnabled();
    await expect(commentInput).toHaveAttribute("dir", "rtl");

    const saveBtn = dialog.getByRole("button", { name: "حفظ العلامة" });
    await expect(saveBtn).toBeDisabled();

    // Select category "نسيان" (forgetting)
    const forgettingOption = dialog.locator('label[for="mark-color-forgetting"]');
    await forgettingOption.click();
    await expect(forgettingOption).toHaveClass(/border-primary/);

    const selectedSaveBtn = dialog.getByRole("button", { name: "حفظ: نسيان" });
    await expect(selectedSaveBtn).toBeEnabled();

    // The optional comment is always available.
    await commentInput.fill("ملاحظة حفظ الكلمة الأولى");

    // Save mark
    await selectedSaveBtn.click();
    await expect(dialog).toBeHidden();

    // Verify word element receives forgetting highlight styling (bg-red-400)
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });
  });
});

test.describe("Reload Persistence & Modal Edit Mode", () => {
  test("mark highlight persists across page reload and opens in edit mode with remove button", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop mark persistence");
    await setupReaderSession(page, context);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();

    const initialDialog = page.getByRole("dialog");
    await expect(initialDialog).toBeVisible();

    await initialDialog.locator('label[for="mark-color-forgetting"]').click();
    const commentInput = initialDialog.getByPlaceholder(/أضف تعليقًا/);
    await commentInput.fill("ملاحظة اختبار الثبات");
    await initialDialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(initialDialog).toBeHidden();
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Server-persistence gate: the save writes the store synchronously but
    // pushes async — reloading while still pending lets the post-reload pull
    // reconcile the mark away as absent-from-server. Never reload pre-push.
    await expect
      .poll(async () => (await getLocalMark(page, "word:1:1:1"))?.sync, {
        timeout: 30000,
      })
      .toBe("synced");

    // Hard reload
    await page.reload();
    await waitForReaderContent(page);

    // Let the marks store settle: the sync-engine pull (when it runs) must
    // complete before the highlight is asserted. Pure-local hydration fires no
    // request, so never let this gate hang the test.
    await page
      .waitForResponse(/\/api\/marks/, { timeout: 15000 })
      .catch(() => undefined);

    const reloadedWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();

    // Highlight must persist post-reload
    await expect(reloadedWord).toHaveClass(/bg-red-400/, { timeout: 30000 });

    // Click marked word to open in edit mode
    await reloadedWord.click();
    const postReloadDialog = page.getByRole("dialog");
    await expect(postReloadDialog).toBeVisible();

    // Category should be pre-selected
    const radio = postReloadDialog.locator("#mark-color-forgetting");
    await expect(radio).toBeChecked();

    // Comment should be pre-filled
    await expect(postReloadDialog.getByPlaceholder(/أضف تعليقًا/)).toHaveValue(
      "ملاحظة اختبار الثبات"
    );

    // "إزالة العلامة" (Remove mark) button must be present
    const removeBtn = postReloadDialog.getByRole("button", { name: "إزالة العلامة" });
    await expect(removeBtn).toBeVisible();

    await page.keyboard.press("Escape");
  });
});

test.describe("Category Mutation & Deletion", () => {
  test("updating mark category changes highlight class and removing mark deletes it", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop mutation & deletion");
    await setupReaderSession(page, context);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    const dialog = page.getByRole("dialog");

    // 1. Initial mark as forgetting
    await firstWord.click();
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-forgetting"]').click();
    await dialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog).toBeHidden();
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // 2. Change category to similar (متشابه)
    await firstWord.click();
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-similar"]').click();
    await dialog.getByRole("button", { name: "تحديث: متشابه" }).click();
    await expect(dialog).toBeHidden();

    // Verify class switched to similar highlight (bg-orange-300)
    await expect(firstWord).toHaveClass(/bg-orange-300/, { timeout: 10000 });
    await expect(firstWord).not.toHaveClass(/bg-red-400/);

    // 3. Remove mark
    await firstWord.click();
    await expect(dialog).toBeVisible();
    const removeBtn = dialog.getByRole("button", { name: "إزالة العلامة" });
    await removeBtn.click();
    await expect(dialog).toBeHidden();

    // Verify highlight class is removed
    await expect(firstWord).not.toHaveClass(/bg-orange-300/, { timeout: 10000 });
    await expect(firstWord).not.toHaveClass(/bg-red-400/);

    // Reload to verify deletion persistence
    await page.reload();
    await waitForReaderContent(page);
    const reloadedWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(reloadedWord).not.toHaveClass(/bg-orange-300/);
  });
});

test.describe("Concurrent Marks", () => {
  test("marking multiple words on the same page applies independent highlight classes", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Multiple marks flow");
    await setupReaderSession(page, context);

    const word1 = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    const word2 = getActivePanel(page)
      .locator('[data-fq-word="1:1:2"]')
      .first();
    const dialog = page.getByRole("dialog");

    // Mark word 1 as forgetting (red)
    await word1.click();
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-forgetting"]').click();
    await dialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog).toBeHidden();
    await expect(word1).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Mark word 2 as linking (blue)
    await word2.click();
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-linking"]').click();
    await dialog.getByRole("button", { name: "حفظ: الربط" }).click();
    await expect(dialog).toBeHidden();

    // Verify both words render independent classes concurrently
    await expect(word1).toHaveClass(/bg-red-400/, { timeout: 10000 });
    await expect(word2).toHaveClass(/bg-blue-300/, { timeout: 10000 });
  });
});

test.describe("Verse-Level Marking", () => {
  test("clicking ayah end marker opens verse-level mark modal, saves verse mark, and persists across reload", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Verse mark flow");
    await setupReaderSession(page, context);

    // Click ayah end symbol for 1:1
    const ayahEnd = getActivePanel(page).locator(".fq-ayah-end").first();
    await expect(ayahEnd).toBeVisible();
    await ayahEnd.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Header must indicate verse marking in Arabic ("تعليم آية")
    await expect(dialog.getByText("تعليم آية").first()).toBeVisible();

    // Select tajweed-error and save
    await dialog.locator('label[for="mark-color-tajweed-error"]').click();
    await dialog.getByRole("button", { name: "حفظ: خطأ تجويدي" }).click();
    await expect(dialog).toBeHidden();

    // Verify persistence across reload
    await page.reload();
    await waitForReaderContent(page);

    const reloadedAyahEnd = getActivePanel(page).locator(".fq-ayah-end").first();
    await reloadedAyahEnd.click();

    const reloadedDialog = page.getByRole("dialog");
    await expect(reloadedDialog).toBeVisible();
    const radio = reloadedDialog.locator("#mark-color-tajweed-error");
    await expect(radio).toBeChecked();
    await page.keyboard.press("Escape");
  });
});

test.describe("My Marks Management", () => {
  test("renders saved marks grouped by surah with category filters and allows in-place deletion", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop My Marks management suite");
    await setupReaderSession(page, context);

    // 1. Create a mark on page 1
    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-forgetting"]').click();
    const commentInput = dialog.getByPlaceholder(/أضف تعليقًا/);
    await commentInput.fill("ملاحظة سورة الفاتحة");
    await dialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog).toBeHidden();

    // 2. Navigate to /ar/marks
    await page.goto("/ar/marks");
    await expect(page.locator("main")).toBeVisible();

    // Verify Surah group heading
    await expect(page.getByText("الفاتحة").first()).toBeVisible({
      timeout: 10000,
    });

    // Verify mark item content
    await expect(page.getByText("آية ١، صفحة ١").first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText("ملاحظة سورة الفاتحة")).toBeVisible();

    // 3. Test category filtering (desktop horizontal pills)
    const similarFilter = page.locator("button").filter({ hasText: "متشابه" });
    await similarFilter.click();
    await expect(
      page.getByText("لا توجد علامات في هذا التصنيف بعد.")
    ).toBeVisible({ timeout: 10000 });

    // Filter back to all -> shows item again
    const allFilter = page.locator("button").filter({ hasText: "الكل" });
    await allFilter.click();
    await expect(page.getByText("آية ١، صفحة ١").first()).toBeVisible({
      timeout: 10000,
    });

    // 4. Test row navigation to reader
    const markLink = page.locator('a[href*="/pages/1"]').first();
    await markLink.click();
    await expect(page).toHaveURL(/\/ar\/pages\/1/);
    await waitForReaderContent(page);

    // 5. Navigate back to /ar/marks and delete mark in-place
    await page.goto("/ar/marks");
    await expect(page.getByText("آية ١، صفحة ١").first()).toBeVisible({
      timeout: 10000,
    });

    const deleteBtn = page
      .getByRole("button", { name: "إزالة العلامة" })
      .first();
    await deleteBtn.click();

    // Global empty state should display once all marks are deleted
    await expect(page.getByText("لا توجد علامات بعد.")).toBeVisible({
      timeout: 10000,
    });
    await expect(
      page.getByText("علّم كلمة أو آية أثناء القراءة وستظهر هنا.")
    ).toBeVisible();
  });
});

test.describe("Mobile Long-Press Interaction", () => {
  test("long-press on mobile opens mark modal without triggering overlay navigation toggle", async ({
    page,
    context,
  }, testInfo) => {
    skipNonMobile(testInfo, "Mobile long-press touch interactions");
    await setupReaderSession(page, context);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(firstWord).toBeVisible();

    // Execute touch long-press (600ms)
    await longPressWord(page, firstWord, 600);

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("تعليم كلمة").first()).toBeVisible();
    await expect(dialog).toHaveCSS("overflow-y", "visible");
    await expect(dialog.getByRole("button", { name: "حفظ العلامة" })).toBeVisible();
  });
});

test.describe("English Locale & Tajweed Edition Continuity", () => {
  test("English locale renders LTR layout and English labels in modal and My Marks", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Desktop English flow");
    await setupReaderSession(page, context, 1, "en");

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // English labels
    await expect(dialog.getByText("Mark word").first()).toBeVisible();
    await expect(dialog.getByText("Add a review mark")).toBeVisible();

    // Select Forgetting and save
    await dialog.locator('label[for="mark-color-forgetting"]').click();
    await dialog.getByRole("button", { name: "Save: Forgetting" }).click();
    await expect(dialog).toBeHidden();

    // Visit /en/marks
    await page.goto("/en/marks");
    await expect(page.getByText("My Marks")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Al-Fatihah").first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText("Verse 1, Page 1").first()).toBeVisible({
      timeout: 10000,
    });
  });

  test("marks remain visible when switching to Tajweed edition (ADR 0033)", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Tajweed edition continuity");
    await setupReaderSession(page, context);

    // Mark word 1:1:1 on default edition
    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-forgetting"]').click();
    await dialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog).toBeHidden();
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Both evaluate and addInitScript are needed: evaluate immediately updates current
    // window's storage, while addInitScript guarantees the key exists before Next.js
    // hydration runs on the subsequent hard page reload.
    await page.evaluate(() => {
      window.localStorage.setItem("quranMushafId", "19");
    });
    await page.addInitScript(() => {
      window.localStorage.setItem("quranMushafId", "19");
    });

    await page.reload();
    await waitForReaderContent(page);

    // Word should still display mark highlight in Tajweed edition
    const wordInTajweed = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(wordInTajweed).toHaveClass(/bg-red-400/, { timeout: 10000 });
  });
});

test.describe("Auth Gate Redirect Restoration", () => {
  test("restores word mark modal after OAuth redirect via markWord search param", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Auth redirect modal restore");
    await clearAuth(context);
    await clearUserMarks();

    // 1. Visit signed out and click word
    await page.goto("/ar/pages/1");
    await waitForReaderContent(page);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await firstWord.click();

    const signedOutDialog = page.getByRole("dialog");
    await expect(signedOutDialog).toBeVisible();
    await expect(signedOutDialog.getByRole("button", { name: "تسجيل الدخول" })).toBeVisible();

    // 2. Simulate post-OAuth return: authenticate session and navigate with ?markWord=1:1:1
    await authenticateAsUser(context);
    await page.goto("/ar/pages/1?markWord=1:1:1");
    await waitForReaderContent(page);

    // 3. Verify modal automatically opens in authenticated state
    const restoredDialog = page.getByRole("dialog");
    await expect(restoredDialog).toBeVisible({ timeout: 10000 });
    await expect(restoredDialog.getByText("تعليم كلمة").first()).toBeVisible();
    await expect(restoredDialog.getByText(/الفاتحة/)).toBeVisible();
    await expect(restoredDialog.getByRole("button", { name: "حفظ العلامة" })).toBeVisible();
    await expect(restoredDialog.locator('label[for="mark-color-forgetting"]')).toBeVisible();

    // 4. Verify markWord param was cleaned from URL
    await expect(page).not.toHaveURL(/markWord=/);

    await page.keyboard.press("Escape");
    await expect(restoredDialog).toBeHidden();
  });

  test("restores verse mark modal after OAuth redirect via markWord search param", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Verse auth redirect modal restore");
    await clearAuth(context);
    await clearUserMarks();

    await authenticateAsUser(context);
    await page.goto("/ar/pages/1?markWord=1:1");
    await waitForReaderContent(page);

    const restoredDialog = page.getByRole("dialog");
    await expect(restoredDialog).toBeVisible({ timeout: 10000 });
    await expect(restoredDialog.getByText("تعليم آية").first()).toBeVisible();
    await expect(restoredDialog.locator('label[for="mark-color-tajweed-error"]')).toBeVisible();
    await expect(page).not.toHaveURL(/markWord=/);

    await page.keyboard.press("Escape");
    await expect(restoredDialog).toBeHidden();
  });
});

test.describe("Reader to My Marks Round-Trip", () => {
  test("navigating across pages, viewing in My Marks, and jumping back shows mark highlights intact", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Reader to My Marks round trip");
    await setupReaderSession(page, context, 1);

    // 1. Mark word 1:1:1 on page 1 as forgetting (red)
    const wordP1 = getActivePanel(page).locator('[data-fq-word="1:1:1"]').first();
    await wordP1.click();
    const dialog1 = page.getByRole("dialog");
    await expect(dialog1).toBeVisible();
    await dialog1.locator('label[for="mark-color-forgetting"]').click();
    await dialog1.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog1).toBeHidden();
    await expect(wordP1).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // 2. Navigate to page 2 and mark word 2:1:1 as linking (blue)
    await page.goto("/ar/pages/2");
    await waitForReaderContent(page);
    const wordP2 = getActivePanel(page).locator('[data-fq-word="2:1:1"]').first();
    await wordP2.click();
    const dialog2 = page.getByRole("dialog");
    await expect(dialog2).toBeVisible();
    await dialog2.locator('label[for="mark-color-linking"]').click();
    await dialog2.getByRole("button", { name: "حفظ: الربط" }).click();
    await expect(dialog2).toBeHidden();
    await expect(wordP2).toHaveClass(/bg-blue-300/, { timeout: 10000 });

    // 3. Navigate to /ar/marks and jump back to page 2
    await page.goto("/ar/marks");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByText("البقرة").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("آية ١، صفحة ٢").first()).toBeVisible({ timeout: 10000 });

    const page2Link = page.locator('a[href*="/pages/2"]').first();
    await page2Link.click();
    await expect(page).toHaveURL(/\/ar\/pages\/2/);
    await waitForReaderContent(page);

    const reloadedWordP2 = getActivePanel(page).locator('[data-fq-word="2:1:1"]').first();
    await expect(reloadedWordP2).toHaveClass(/bg-blue-300/, { timeout: 10000 });

    // 4. Navigate to /ar/marks and jump back to page 1
    await page.goto("/ar/marks");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByText("آية ١، صفحة ١").first()).toBeVisible({ timeout: 10000 });

    const page1Link = page.locator('a[href*="/pages/1"]').first();
    await page1Link.click();
    await expect(page).toHaveURL(/\/ar\/pages\/1/);
    await waitForReaderContent(page);

    const reloadedWordP1 = getActivePanel(page).locator('[data-fq-word="1:1:1"]').first();
    await expect(reloadedWordP1).toHaveClass(/bg-red-400/, { timeout: 10000 });
  });
});

test.describe("My Marks Deletion Cache Freshness", () => {
  test("deleting a mark from My Marks immediately removes highlight from reader on return", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "Deletion cache freshness");
    await setupReaderSession(page, context, 1);

    // 1. Mark word 1:1:1 as forgetting
    const firstWord = getActivePanel(page).locator('[data-fq-word="1:1:1"]').first();
    await firstWord.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-forgetting"]').click();
    await dialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog).toBeHidden();
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // 2. Go to /ar/marks and delete the mark
    await page.goto("/ar/marks");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByText("آية ١، صفحة ١").first()).toBeVisible({ timeout: 10000 });

    const deleteBtn = page.getByRole("button", { name: "إزالة العلامة" }).first();
    await deleteBtn.click();
    await expect(page.getByText("لا توجد علامات بعد.")).toBeVisible({ timeout: 10000 });

    // 3. Return to reader without hard reload — verify highlight is gone
    await page.goto("/ar/pages/1");
    await waitForReaderContent(page);

    const returnedWord = getActivePanel(page).locator('[data-fq-word="1:1:1"]').first();
    await expect(returnedWord).not.toHaveClass(/bg-red-400/, { timeout: 10000 });
  });
});

test.describe("Offline & Guest Marking (ADR 0061)", () => {
  test("guest marking in installed PWA persists across reload and appears in My Marks", async ({
    page,
    context,
  }, testInfo) => {
    const isMobile = testInfo.project.name === "mobile";
    await clearAuth(context);
    await clearUserMarks();
    await withStandaloneDisplayMode(page);
    await clearLocalMarksStore(page);

    await page.goto("/ar/pages/1");
    await waitForReaderContent(page);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(firstWord).toBeVisible();

    await openWordMarkModal(page, firstWord, isMobile);

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Guest in installed PWA sees category options (not the sign-in wall)
    const forgettingOption = dialog.locator('label[for="mark-color-forgetting"]');
    await expect(forgettingOption).toBeVisible();

    // Select forgetting and save
    await forgettingOption.click();
    const saveBtn = dialog.getByRole("button", { name: "حفظ: نسيان" });
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();
    await expect(dialog).toBeHidden();

    // Highlight is applied immediately
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Hard reload — highlight persists post-reload
    await page.reload();
    await waitForReaderContent(page);

    const reloadedWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(reloadedWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Navigate to /ar/marks — mark appears in My Marks without sign-in prompt
    await page.goto("/ar/marks");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByText("الفاتحة").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("آية ١، صفحة ١").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("سجّل الدخول لرؤية علاماتك.")).toBeHidden();
  });

  test("offline marking for signed-in user shows saved-locally status and syncs on reconnect", async ({
    page,
    context,
  }, testInfo) => {
    const isMobile = testInfo.project.name === "mobile";
    await setupReaderSession(page, context, 1);

    const word2 = getActivePanel(page)
      .locator('[data-fq-word="1:1:2"]')
      .first();
    await expect(word2).toBeVisible();

    // Go offline
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));

    // Open modal offline
    await openWordMarkModal(page, word2, isMobile);

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Select linking and save
    await dialog.locator('label[for="mark-color-linking"]').click();
    const saveBtn = dialog.getByRole("button", { name: "حفظ: الربط" });
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();
    await expect(dialog).toBeHidden();

    // Highlight is visible offline
    await expect(word2).toHaveClass(/bg-blue-300/, { timeout: 10000 });

    // Reopen modal: verify savedLocally pending indicator is shown
    await openWordMarkModal(page, word2, isMobile);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("محفوظ على هذا الجهاز")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Reconnect to network
    await context.setOffline(false);
    await page.evaluate(() => {
      if (navigator.onLine) {
        window.dispatchEvent(new Event("online"));
      }
    }).catch(() => {});

    // Poll until record is synced
    await expect
      .poll(async () => (await getLocalMark(page, "word:1:1:2"))?.sync, {
        timeout: 15000,
      })
      .toBe("synced");

    // Reopen modal: savedLocally pending indicator should now be gone
    await openWordMarkModal(page, word2, isMobile);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("محفوظ على هذا الجهاز")).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("mark made offline survives page reload while still offline", async ({
    page,
    context,
  }, testInfo) => {
    const isMobile = testInfo.project.name === "mobile";
    await setupReaderSession(page, context, 1);
    await waitForServiceWorker(page);
    await page.reload();
    await waitForReaderContent(page);

    const word3 = getActivePanel(page)
      .locator('[data-fq-word="1:1:3"]')
      .first();
    await expect(word3).toBeVisible();

    // Go offline
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));

    // Mark as tashkeel-error
    await openWordMarkModal(page, word3, isMobile);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await dialog.locator('label[for="mark-color-tashkeel-error"]').click();
    await dialog.getByRole("button", { name: /حفظ: خطأ.*تشكيل/ }).click();
    await expect(dialog).toBeHidden();

    await expect(word3).toHaveClass(/bg-yellow-200/, { timeout: 10000 });

    // Reload while remaining offline
    await page.reload();
    await waitForReaderContent(page);

    const reloadedWord3 = getActivePanel(page)
      .locator('[data-fq-word="1:1:3"]')
      .first();
    await expect(reloadedWord3).toHaveClass(/bg-yellow-200/, { timeout: 10000 });

    // Reopen modal: radio checked and savedLocally indicator still present
    await openWordMarkModal(page, reloadedWord3, isMobile);
    const postReloadDialog = page.getByRole("dialog");
    await expect(postReloadDialog).toBeVisible();

    const radio = postReloadDialog.locator("#mark-color-tashkeel-error");
    await expect(radio).toBeChecked();
    await expect(postReloadDialog.getByText("محفوظ على هذا الجهاز")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(postReloadDialog).toBeHidden();

    // Restore online state
    await context.setOffline(false);
  });

  test("offline delete tombstones mark locally, survives reload, and deletes on server after reconnect", async ({
    page,
    context,
  }, testInfo) => {
    const isMobile = testInfo.project.name === "mobile";
    await setupReaderSession(page, context, 1);
    await waitForServiceWorker(page);
    await page.reload();
    await waitForReaderContent(page);

    const firstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(firstWord).toBeVisible();

    // 1. Create a mark and wait for it to sync
    await openWordMarkModal(page, firstWord, isMobile);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await dialog.locator('label[for="mark-color-forgetting"]').click();
    await dialog.getByRole("button", { name: "حفظ: نسيان" }).click();
    await expect(dialog).toBeHidden();
    await expect(firstWord).toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Ensure synced
    await expect
      .poll(async () => (await getLocalMark(page, "word:1:1:1"))?.sync, {
        timeout: 15000,
      })
      .toBe("synced");

    // 2. Go offline
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));

    // 3. Remove mark while offline
    await openWordMarkModal(page, firstWord, isMobile);
    await expect(dialog).toBeVisible();
    const removeBtn = dialog.getByRole("button", { name: "إزالة العلامة" });
    await expect(removeBtn).toBeVisible();
    await removeBtn.click();
    await expect(dialog).toBeHidden();

    // Highlight is immediately gone from the reader
    await expect(firstWord).not.toHaveClass(/bg-red-400/, { timeout: 10000 });

    // Local store holds pending tombstone
    const tombstone = await getLocalMark(page, "word:1:1:1");
    expect(tombstone?.deleted).toBe(true);
    expect(tombstone?.sync).toBe("pending");

    // 4. Reload while offline — highlight remains gone
    await page.reload();
    await waitForReaderContent(page);

    const reloadedFirstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(reloadedFirstWord).not.toHaveClass(/bg-red-400/, { timeout: 10000 });

    // 5. Reconnect to network
    await context.setOffline(false);
    await page.evaluate(() => {
      if (navigator.onLine) {
        window.dispatchEvent(new Event("online"));
      }
    }).catch(() => {});

    // 6. After sync completes, tombstone is dropped from local store
    await expect
      .poll(async () => await getLocalMark(page, "word:1:1:1"), {
        timeout: 15000,
      })
      .toBeNull();

    // 7. Verify deletion persisted on server: reload page and ensure highlight does not resurrect
    await page.reload();
    await waitForReaderContent(page);
    const postSyncFirstWord = getActivePanel(page)
      .locator('[data-fq-word="1:1:1"]')
      .first();
    await expect(postSyncFirstWord).not.toHaveClass(/bg-red-400/, { timeout: 10000 });
  });

  test("sign-out with unsynced marks flushes, then confirms and preserves them when the flush fails (#561)", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "UserMenu dropdown is the desktop sign-out path");
    await setupReaderSession(page, context, 1);

    // Every marks write/pull fails from here on, so a created mark can never leave `pending`.
    await page.route("**/api/quran/pages/*/marks", (route) => route.abort());
    await page.route("**/api/marks*", (route) => route.abort());

    const word = getActivePanel(page).locator('[data-fq-word="1:1:2"]').first();
    await expect(word).toBeVisible();

    await openWordMarkModal(page, word, false);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-linking"]').click();
    await dialog.getByRole("button", { name: "حفظ: الربط" }).click();
    await expect(dialog).toBeHidden();

    await expect
      .poll(async () => (await getLocalMark(page, "word:1:1:2"))?.sync, { timeout: 10000 })
      .toBe("pending");

    // Sign out — the flush runs, cannot clear the record, so the inline confirm appears
    // instead of an immediate sign-out.
    await page.getByRole("button", { name: "حسابي" }).first().click();
    await page.getByRole("menuitem", { name: "تسجيل الخروج" }).click();

    const stayBtn = page.getByRole("button", { name: "البقاء وإعادة المحاولة" });
    await expect(stayBtn).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("button", { name: "تسجيل الخروج على أي حال" })).toBeVisible();

    // "Stay and retry" keeps the session; the pending record and the owner stamp are untouched.
    await stayBtn.click();
    await expect(page.getByRole("menuitem", { name: "تسجيل الخروج" })).toBeVisible();
    expect((await getLocalMark(page, "word:1:1:2"))?.sync).toBe("pending");
    expect(
      await page.evaluate(() => window.localStorage.getItem("localMarksOwner")),
    ).toBe('"1"');
  });

  test("'Sign out anyway' drops the session but preserves the local store and owner stamp (#561)", async ({
    page,
    context,
  }, testInfo) => {
    skipNonDesktop(testInfo, "UserMenu dropdown is the desktop sign-out path");
    await setupReaderSession(page, context, 1);

    await page.route("**/api/quran/pages/*/marks", (route) => route.abort());
    await page.route("**/api/marks*", (route) => route.abort());

    const word = getActivePanel(page).locator('[data-fq-word="1:1:2"]').first();
    await expect(word).toBeVisible();
    await openWordMarkModal(page, word, false);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator('label[for="mark-color-linking"]').click();
    await dialog.getByRole("button", { name: "حفظ: الربط" }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await getLocalMark(page, "word:1:1:2"))?.sync, { timeout: 10000 })
      .toBe("pending");

    await page.getByRole("button", { name: "حسابي" }).first().click();
    await page.getByRole("menuitem", { name: "تسجيل الخروج" }).click();
    // signOut() hard-navigates; reloading mid-navigation detaches the frame
    // (net::ERR_ABORTED). Arm the navigation wait before clicking, so the
    // reload below only fires once the sign-out navigation has settled.
    // Tolerant: if this path ever stops navigating, the cookie poll + reload
    // below still rule.
    const signOutNav = page
      .waitForNavigation({ timeout: 30000 })
      .catch(() => undefined);
    await page.getByRole("button", { name: "تسجيل الخروج على أي حال" }).click();
    await signOutNav;

    // Session is gone — the NextAuth session cookie is cleared from the context.
    await expect
      .poll(
        async () =>
          (await context.cookies()).some(
            (c) => c.name.endsWith("next-auth.session-token") && c.value,
          ),
        { timeout: 15000 },
      )
      .toBe(false);

    // …but the local store and the owner stamp are intact, so a re-sign-in as the
    // same account recovers the pending marks via the ordinary push loop.
    await page.reload();
    await waitForReaderContent(page);
    expect((await getLocalMark(page, "word:1:1:2"))?.sync).toBe("pending");
    expect(
      await page.evaluate(() => window.localStorage.getItem("localMarksOwner")),
    ).toBe('"1"');
    // The account menu now offers Sign in, not Sign out.
    await page.getByRole("button", { name: "حسابي" }).first().click();
    await expect(page.getByRole("menuitem", { name: "تسجيل الدخول" })).toBeVisible();
  });
});

