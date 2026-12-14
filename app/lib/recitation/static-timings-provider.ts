import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { ChapterAudio, VerseSegment, VerseTiming } from "@/app/types/recitation";
import { RecitationProvider, RecitationProviderError } from "@/app/lib/recitation/provider";
import recitersManifest from "@/data/reciters-manifest.json";

export type StaticManifestEntry = {
  id: number;
  provider: "static-timings";
  audioUrlTemplate: string;
};

// Compact server-side timing payload produced by scripts/quran-reciters/build-timings.js.
// Keyed by chapter number string ("1".."114").
// Each verse entry is [verseKey, timestampFrom, timestampTo, segments] where
// segments are absolute chapter-timeline [wordIndex (1-based), startMs, endMs] triples.
export type NormalizedChapterTimings = {
  d: number;
  v: [verseKey: string, timestampFrom: number, timestampTo: number, segments: VerseSegment[]][];
};

export type NormalizedReciterTimings = Record<string, NormalizedChapterTimings>;

const STATIC_ENTRIES = new Map<number, StaticManifestEntry>();
for (const entry of recitersManifest) {
  if (entry.provider === "static-timings" && "audioUrlTemplate" in entry && entry.audioUrlTemplate) {
    STATIC_ENTRIES.set(entry.id, {
      id: entry.id,
      provider: "static-timings",
      audioUrlTemplate: entry.audioUrlTemplate,
    });
  }
}

const timingsCache = new Map<number, NormalizedReciterTimings>();

function getTimingsFilePath(reciterId: number): string {
  return path.join(process.cwd(), "data", "recitation-timings", `${reciterId}.json.gz`);
}

async function loadReciterTimings(reciterId: number): Promise<NormalizedReciterTimings | null> {
  const cached = timingsCache.get(reciterId);
  if (cached) return cached;

  const filePath = getTimingsFilePath(reciterId);
  let compressed: Buffer;
  try {
    compressed = await fs.readFile(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw new RecitationProviderError(`Failed to read timings for reciter ${reciterId}`);
  }

  try {
    const parsed = JSON.parse(gunzipSync(compressed).toString("utf8")) as NormalizedReciterTimings;
    timingsCache.set(reciterId, parsed);
    return parsed;
  } catch {
    throw new RecitationProviderError(`Failed to parse timings for reciter ${reciterId}`);
  }
}

export function clearStaticTimingsCache(): void {
  timingsCache.clear();
}

export function isStaticTimingsReciter(reciterId: number): boolean {
  return STATIC_ENTRIES.has(reciterId);
}

async function getChapterAudio(
  reciterId: number,
  chapterId: number,
): Promise<ChapterAudio | null> {
  const entry = STATIC_ENTRIES.get(reciterId);
  if (!entry) return null;

  const timings = await loadReciterTimings(reciterId);
  if (!timings) return null;

  const chapter = timings[String(chapterId)];
  if (!chapter) return null;

  const paddedChapter = String(chapterId).padStart(3, "0");
  const audioUrl = entry.audioUrlTemplate.replace("{SSS}", paddedChapter);

  const verseTimings: VerseTiming[] = chapter.v.map(([verseKey, timestampFrom, timestampTo, segments]) => ({
    verseKey,
    timestampFrom,
    timestampTo,
    segments,
  }));

  return {
    audioUrl,
    durationMs: chapter.d,
    verseTimings,
  };
}

export const staticTimingsRecitationProvider: RecitationProvider = {
  getChapterAudio,
};
