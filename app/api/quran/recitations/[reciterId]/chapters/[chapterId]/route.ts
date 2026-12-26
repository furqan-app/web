import { jsonResponse } from "@/app/api/response";
import { getChapterAudio } from "@/app/lib/recitation/registry";

export async function GET(
  _request: Request,
  context: { params: Promise<{ reciterId: string; chapterId: string }> },
) {
  const params = await context.params;
  const reciterId = Number(params.reciterId);
  const chapterId = Number(params.chapterId);

  if (!Number.isInteger(reciterId) || !Number.isInteger(chapterId)) {
    return jsonResponse({ code: 422, message: "Invalid reciter or chapter id" });
  }

  try {
    const data = await getChapterAudio(reciterId, chapterId);
    if (!data) {
      return jsonResponse({ code: 404, message: "No audio found for this reciter/chapter" });
    }
    return jsonResponse({ data });
  } catch {
    return jsonResponse({ code: 502, message: "Failed to fetch chapter audio" });
  }
}
