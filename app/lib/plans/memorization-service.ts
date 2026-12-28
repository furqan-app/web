import { appPrisma } from "@/app/utils/db";
import { SURAH_PAGE_BOUNDS } from "@/app/constants/surah-page-bounds";

export type MemorizationRecordItem = {
  chapter_id: number;
  page_number: number;
  status: "mastered" | "needs_review";
};

export type MemorizationApiResponse = {
  records: MemorizationRecordItem[];
};

export type BatchMemorizationUpdatePayload = {
  chapter_id: number;
  updates: Array<{
    page_number: number;
    status: "mastered" | "needs_review" | "unmemorized";
  }>;
};

export type ApplyBatchMemorizationResult =
  | { ok: true; updatedCount: number }
  | { ok: false; code: number; message: string };

/**
 * Returns all surah-page memorization records for the given user.
 */
export async function getMemorizationRecords(
  userId: number
): Promise<MemorizationRecordItem[]> {
  const records = await appPrisma.userSurahPageMemorization.findMany({
    where: { user_id: userId },
    select: {
      chapter_id: true,
      page_number: true,
      status: true,
    },
    orderBy: [{ chapter_id: "asc" }, { page_number: "asc" }],
  });

  return records as MemorizationRecordItem[];
}

/**
 * Validates and atomically applies a batch of surah-page memorization updates
 * (upsert mastered / needs_review, delete unmemorized) for the given user.
 */
export async function applyBatchMemorization(
  userId: number,
  payload: unknown
): Promise<ApplyBatchMemorizationResult> {
  if (!payload || typeof payload !== "object") {
    return {
      ok: false,
      code: 422,
      message: "Missing or invalid chapter_id or updates",
    };
  }

  const { chapter_id, updates } = payload as Partial<BatchMemorizationUpdatePayload>;
  if (!Number.isInteger(chapter_id) || !Array.isArray(updates)) {
    return {
      ok: false,
      code: 422,
      message: "Missing or invalid chapter_id or updates",
    };
  }

  const chapterId = chapter_id as number;
  const bounds = SURAH_PAGE_BOUNDS[chapterId];
  if (!bounds) {
    return { ok: false, code: 422, message: "Invalid chapter_id" };
  }

  if (updates.length > bounds.totalPages) {
    return {
      ok: false,
      code: 422,
      message: `Too many updates: ${updates.length} exceeds chapter total pages (${bounds.totalPages})`,
    };
  }

  // Validate all updates
  const seenPages = new Set<number>();
  for (const item of updates) {
    if (!item || typeof item !== "object") {
      return {
        ok: false,
        code: 422,
        message: "Missing or invalid update entry",
      };
    }

    if (
      !Number.isInteger(item.page_number) ||
      item.page_number < bounds.startPage ||
      item.page_number > bounds.endPage
    ) {
      return {
        ok: false,
        code: 422,
        message: `Page ${item.page_number} is out of bounds for chapter ${chapterId} (${bounds.startPage}–${bounds.endPage})`,
      };
    }

    if (seenPages.has(item.page_number)) {
      return {
        ok: false,
        code: 422,
        message: `Duplicate update for page ${item.page_number}`,
      };
    }
    seenPages.add(item.page_number);

    if (
      item.status !== "mastered" &&
      item.status !== "needs_review" &&
      item.status !== "unmemorized"
    ) {
      return {
        ok: false,
        code: 422,
        message: `Invalid status: ${item.status}`,
      };
    }
  }

  const toUpsert = updates.filter(
    (u) => u.status === "mastered" || u.status === "needs_review"
  );
  const toDelete = updates.filter((u) => u.status === "unmemorized");

  await appPrisma.$transaction(async (tx) => {
    // 1. Delete unmemorized pages
    if (toDelete.length > 0) {
      await tx.userSurahPageMemorization.deleteMany({
        where: {
          user_id: userId,
          chapter_id: chapterId,
          page_number: { in: toDelete.map((d) => d.page_number) },
        },
      });
    }

    // 2. Upsert mastered / needs_review pages
    for (const item of toUpsert) {
      await tx.userSurahPageMemorization.upsert({
        where: {
          user_id_chapter_id_page_number: {
            user_id: userId,
            chapter_id: chapterId,
            page_number: item.page_number,
          },
        },
        create: {
          user_id: userId,
          chapter_id: chapterId,
          page_number: item.page_number,
          status: item.status,
        },
        update: {
          status: item.status,
        },
      });
    }
  });

  return { ok: true, updatedCount: updates.length };
}
