import mysql from "mysql2/promise";
import { E2EUser, DEFAULT_E2E_USER } from "./auth";

export const SECONDARY_E2E_USER: E2EUser = {
  id: 2,
  name: "Viewer Student",
  email: "viewer@test.local",
};

export const ANONYMOUS_E2E_USER: E2EUser = {
  id: 3,
  name: "",
  email: "anonymous@test.local",
};

let appDbPool: mysql.Pool | null = null;

export function getAppDbPool(): mysql.Pool {
  if (!appDbPool) {
    const appDbUrl =
      process.env.APP_DATABASE_URL ||
      "mysql://app_user:app_password@localhost:3310/furqan_app_e2e";
    const u = new URL(appDbUrl);
    appDbPool = mysql.createPool({
      host: u.hostname,
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.replace(/^\//, ""),
      waitForConnections: true,
      connectionLimit: 5,
    });
  }
  return appDbPool;
}

/**
 * Seeds test users into the e2e app database: default/secondary/anonymous
 * plus any `extra` users (e.g. per-project isolation users). Idempotent
 * (`ON DUPLICATE KEY UPDATE`), so concurrent workers can all call it safely.
 */
export async function seedTestUsers(extra: E2EUser[] = []): Promise<void> {
  const pool = getAppDbPool();
  const users = [DEFAULT_E2E_USER, SECONDARY_E2E_USER, ANONYMOUS_E2E_USER, ...extra];
  const placeholders = users.map(() => "(?, ?, ?, NOW(), NOW())").join(",\n       ");
  await pool.query(
    `INSERT INTO users (id, name, email, created_at, updated_at)
     VALUES ${placeholders}
     ON DUPLICATE KEY UPDATE name=VALUES(name), email=VALUES(email)`,
    users.flatMap((u) => [u.id, u.name, u.email])
  );
}

/**
 * Clears all grants, share codes, and marks from the e2e app database.
 */
export async function clearAllGrantsAndCodes(): Promise<void> {
  const pool = getAppDbPool();
  await pool.query("DELETE FROM mushaf_access_grants");
  await pool.query("DELETE FROM mushaf_share_codes");
  await pool.query("DELETE FROM marks");
}

/**
 * Directly creates a MushafAccessGrant in the e2e database for testing.
 * When `permissions` is omitted/null, represents a legacy grant (mushaf marks view+edit only).
 */
export async function createE2EGrant(
  grantId: string,
  ownerUser = DEFAULT_E2E_USER.id,
  viewerUser = SECONDARY_E2E_USER.id,
  permissions: Record<string, boolean> | null = null
): Promise<void> {
  const pool = getAppDbPool();
  const permsJson = permissions === null ? null : JSON.stringify(permissions);
  await pool.query(
    `INSERT INTO mushaf_access_grants (id, owner_user, viewer_user, permissions, created_at)
     VALUES (?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE permissions=VALUES(permissions)`,
    [grantId, ownerUser, viewerUser, permsJson]
  );
}

/**
 * Seeds a memorization record on a specific user's Quran Heart Map.
 */
export async function seedE2EMemorization(
  userId = DEFAULT_E2E_USER.id,
  chapterId = 1,
  pageNumber = 1,
  status: "mastered" | "needs_review" = "mastered"
): Promise<void> {
  const pool = getAppDbPool();
  await pool.query(
    `INSERT INTO user_surah_page_memorizations (user_id, chapter_id, page_number, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE status=VALUES(status)`,
    [userId, chapterId, pageNumber, status]
  );
}

export async function clearUserMemorizations(userId = DEFAULT_E2E_USER.id): Promise<void> {
  const pool = getAppDbPool();
  await pool.query("DELETE FROM user_surah_page_memorizations WHERE user_id = ?", [userId]);
}

/**
 * Deletes a MushafAccessGrant to simulate mid-session revocation.
 */
export async function deleteE2EGrant(grantId: string): Promise<void> {
  const pool = getAppDbPool();
  await pool.query("DELETE FROM mushaf_access_grants WHERE id = ?", [grantId]);
}

/**
 * Creates a mark in the e2e database on a specific mushaf.
 */
export async function seedE2EWordMark(
  ownerUser = DEFAULT_E2E_USER.id,
  fromUser = DEFAULT_E2E_USER.id,
  pageNumber = 1,
  location = "1:1:1",
  category = "forgetting",
  comment: string | null = "Owner test mark"
): Promise<void> {
  const pool = getAppDbPool();
  await pool.query(
    `INSERT INTO marks (page_number, from_user, to_user, marked_type, marked_id, category, comment, created_at, updated_at)
     VALUES (?, ?, ?, 'word', ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE category=VALUES(category), comment=VALUES(comment), from_user=VALUES(from_user)`,
    [pageNumber, fromUser, ownerUser, location, category, comment]
  );
}
