import { expect, test } from "@playwright/test";
import mysql from "mysql2/promise";
import { authenticateAsUser } from "../helpers/auth";

test("guest visits sync across devices, including an offline day", async ({ page, context, browser, baseURL }) => {
  const url = new URL(process.env.APP_DATABASE_URL!);
  const db = await mysql.createConnection({
    host: url.hostname, port: Number(url.port), user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password), database: url.pathname.slice(1),
  });
  const email = `visits-${Date.now()}-${Math.random().toString(36).slice(2)}@test.local`;
  const [result] = await db.execute<mysql.ResultSetHeader>(
    "INSERT INTO users (name, email, created_at, updated_at) VALUES (?, ?, NOW(), NOW())",
    ["Visit Test", email],
  );
  const user = { id: result.insertId, name: "Visit Test", email };
  const second = await browser.newContext({ baseURL });
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 28, 12));
    await page.goto("/ar");
    await expect(page.getByText("١ يوم متتالي")).toBeVisible();
    await authenticateAsUser(context, user);
    await page.reload();

    await expect.poll(async () => {
      const response = await page.request.get("/api/visit-days", { headers: { "content-type": "application/json" } });
      return (await response.json()).data?.dates;
    }).toEqual(["2026-12-28"]);

    await authenticateAsUser(second, user);
    const otherPage = await second.newPage();
    await otherPage.clock.setFixedTime(new Date(2026, 11, 29, 12));
    await otherPage.goto("/en");
    await expect(otherPage.getByText("2-day streak")).toBeVisible();

    await context.setOffline(true);
    await page.clock.setFixedTime(new Date(2026, 11, 30, 12));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`fq-visit-day:${id}:2026-12-30`), user.id)).toBe("pending");

    const beforeReconnect = await otherPage.request.get("/api/visit-days", { headers: { "content-type": "application/json" } });
    expect((await beforeReconnect.json()).data.dates).toEqual(["2026-12-28", "2026-12-29"]);

    await context.setOffline(false);
    await expect.poll(async () => {
      try {
        return await page.evaluate((id) => localStorage.getItem(`fq-visit-day:${id}:2026-12-30`), user.id);
      } catch {
        // The service worker may reload the page as connectivity returns.
        return null;
      }
    }, { timeout: 15_000 }).toBe("synced");
    const response = await page.request.get("/api/visit-days", { headers: { "content-type": "application/json" } });
    expect((await response.json()).data.dates).toEqual(["2026-12-28", "2026-12-29", "2026-12-30"]);
  } finally {
    await context.setOffline(false);
    await second.close();
    await db.execute("DELETE FROM users WHERE id = ?", [user.id]);
    await db.end();
  }
});
