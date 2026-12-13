import { ChapterAudio } from "@/app/types/recitation";
import { RecitationProvider } from "@/app/lib/recitation/provider";
import { qdcRecitationProvider } from "@/app/lib/recitation/qdc-provider";
import {
  isStaticTimingsReciter,
  staticTimingsRecitationProvider,
} from "@/app/lib/recitation/static-timings-provider";
import recitersManifest from "@/data/reciters-manifest.json";

// Unified provider registry (ADR 0082). Every recitation consumer calls
// `getChapterAudio` without knowing whether timings come from QDC live or
// server-side normalized static files.
const QDC_RECITER_IDS = new Set<number>(
  recitersManifest.filter((entry) => entry.provider === "qdc").map((entry) => entry.id),
);

// Explicit legacy QDC IDs removed from the curated roster (e.g. duplicate
// Al-Afasy Streaming 173) so in-flight clients still resolve before migration.
const LEGACY_QDC_RECITER_IDS = new Set<number>([173]);

export function getRecitationProvider(reciterId: number): RecitationProvider | null {
  if (isStaticTimingsReciter(reciterId)) {
    return staticTimingsRecitationProvider;
  }
  if (QDC_RECITER_IDS.has(reciterId) || LEGACY_QDC_RECITER_IDS.has(reciterId)) {
    return qdcRecitationProvider;
  }
  return null;
}

export async function getChapterAudio(
  reciterId: number,
  chapterId: number,
): Promise<ChapterAudio | null> {
  const provider = getRecitationProvider(reciterId);
  if (!provider) return null;
  return provider.getChapterAudio(reciterId, chapterId);
}
