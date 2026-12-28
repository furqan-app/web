import { NextRequest } from "next/server";
import { jsonResponse } from "@/app/api/response";
import { appPrisma } from "@/app/utils/db";
import { extractUser } from "@/app/api/request";
import { withAuthorNames } from "@/app/api/mushaf/access";
import { getSortKey } from "@/app/constants/marks";
import {
  VALID_CATEGORIES,
  enrichMarks,
  type MarkListItem,
} from "@/app/lib/marks/enrich";

export type { MarkListItem };

export type MarksPage = {
  data: Array<MarkListItem>;
};

/**
 * This request is protected by the global middleware in middleware.ts
 *
 * Full-sync contract (ADR 0061 / #545): this returns EVERY mark for the caller in
 * one response — no cursor, no limit. The marks sync engine's pull phase
 * (`fetchAllMarks` -> `applyServerPull`) relies on that: a spot held `synced`
 * locally but absent from the response is treated as deleted remotely and dropped.
 * If this endpoint ever paginates again, `applyServerPull` must gain a completeness
 * signal first, or a partial page will silently wipe the caller's other marks.
 * The `category` filter is safe only because the sync engine never sends it (it is
 * for the My Marks category tabs, which read the local store, not this route).
 */
export async function GET(request: NextRequest) {
  const user = extractUser(request);

  if (!user) {
    return jsonResponse({ code: 401, message: "Unauthorized" });
  }

  const category = request.nextUrl.searchParams.get("category");

  if (category && category !== "all" && !VALID_CATEGORIES.has(category)) {
    return jsonResponse({ code: 422, message: "Invalid category" });
  }

  const marks = await appPrisma.mark.findMany({
    where: {
      to_user: user.id,
      ...(category && category !== "all" ? { category } : {}),
    },
  });

  marks.sort((a, b) => {
    const [aSurah, aVerse, aWord] = getSortKey(a);
    const [bSurah, bVerse, bWord] = getSortKey(b);
    // aWord/bWord are both Infinity when comparing two verse marks in the
    // same verse — Infinity - Infinity is NaN, which Array.sort treats as 0
    // (stable, no crash), but `|| 0` makes that explicit rather than relying
    // on sort's NaN handling.
    return aSurah - bSurah || aVerse - bVerse || (aWord - bWord || 0);
  });

  const page: MarksPage = {
    data: await enrichMarks(await withAuthorNames(marks, user.id)),
  };

  return jsonResponse({ data: page });
}
