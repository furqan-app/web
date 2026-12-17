import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearStaticTimingsCache,
  isStaticTimingsReciter,
  staticTimingsRecitationProvider,
} from "@/app/lib/recitation/static-timings-provider";
import { getRecitationProvider } from "@/app/lib/recitation/registry";
import { qdcRecitationProvider } from "@/app/lib/recitation/qdc-provider";
import { isRecitationAudioHost } from "@/app/constants/offline";
import { resolvePersistedReciterId } from "@/app/utils/recitation";
import recitersManifest from "@/data/reciters-manifest.json";

describe("staticTimingsRecitationProvider & registry", () => {
  afterEach(() => {
    clearStaticTimingsCache();
  });

  it("routes curated QDC, legacy 173, and static reciters cleanly while returning null for unknown IDs", () => {
    expect(getRecitationProvider(7)).toBe(qdcRecitationProvider);
    expect(getRecitationProvider(9)).toBe(qdcRecitationProvider);
    expect(getRecitationProvider(173)).toBe(qdcRecitationProvider);
    expect(getRecitationProvider(1003)).toBe(staticTimingsRecitationProvider);
    expect(getRecitationProvider(1008)).toBe(staticTimingsRecitationProvider);
    expect(getRecitationProvider(8)).toBeNull();
    expect(getRecitationProvider(999)).toBeNull();
    expect(getRecitationProvider(99999)).toBeNull();
    expect(isStaticTimingsReciter(1003)).toBe(true);
    expect(isStaticTimingsReciter(7)).toBe(false);
  });

  it("loads normalized full-surah chapter audio with 1-based word segments and contiguous boundaries", async () => {
    const result = await staticTimingsRecitationProvider.getChapterAudio(1003, 2);
    expect(result).not.toBeNull();
    expect(result?.audioUrl).toBe(
      "https://cdn.mp3quran.net/audio/idrees-abkar/r1/002.mp3",
    );
    expect(result?.durationMs).toBeGreaterThan(0);

    const verse2 = result?.verseTimings.find((v) => v.verseKey === "2:2");
    expect(verse2).toBeDefined();
    expect(verse2?.segments.length).toBe(7);
    expect(verse2?.segments.map((s) => s[0])).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(verse2!.segments[0][1]).toBeGreaterThanOrEqual(verse2!.timestampFrom);

    for (let i = 0; i < result!.verseTimings.length - 1; i++) {
      expect(result!.verseTimings[i].timestampTo).toBeLessThanOrEqual(
        result!.verseTimings[i + 1].timestampFrom,
      );
    }
  });

  it("loads QUL-sourced reciters (1001 Maher, 1002 Saad) with verified quranicaudio URLs and word segments", async () => {
    const maher = await staticTimingsRecitationProvider.getChapterAudio(1001, 2);
    expect(maher?.audioUrl).toBe(
      "https://download.quranicaudio.com/quran/maher_almu3aiqly/year1440/002.mp3",
    );
    expect(maher?.verseTimings.find((v) => v.verseKey === "2:2")?.segments.length).toBe(7);

    const saad = await staticTimingsRecitationProvider.getChapterAudio(1002, 1);
    expect(saad?.audioUrl).toBe(
      "https://audio-cdn.tarteel.ai/quran/surah/ghamadi/murattal/mp3/001.mp3",
    );
    expect(saad?.verseTimings.length).toBe(7);
  });

  it("verifies every manifest reciter has valid assets, supported audio host, and loadable static timings", async () => {
    expect(recitersManifest.length).toBe(22);
    for (const entry of recitersManifest) {
      if (entry.avatar) {
        const avatarPath = path.join(process.cwd(), "public", entry.avatar.replace(/^\//, ""));
        expect(fs.existsSync(avatarPath), `missing avatar for ${entry.id}`).toBe(true);
      }
      if (entry.provider === "static-timings") {
        const ch1 = await staticTimingsRecitationProvider.getChapterAudio(entry.id, 1);
        const ch114 = await staticTimingsRecitationProvider.getChapterAudio(entry.id, 114);
        expect(ch1, `missing ch1 for ${entry.id}`).not.toBeNull();
        expect(ch114, `missing ch114 for ${entry.id}`).not.toBeNull();
        expect(isRecitationAudioHost(new URL(ch1!.audioUrl).hostname)).toBe(true);
      }
    }
  });

  it("verifies MMS_FA-aligned reciter 1008 has all 114 chapters, exact mushaf word counts, and non-overlapping monotonic bounds", async () => {
    const wordsJson = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "public/quran/words.json"), "utf8"),
    ) as Record<string, unknown>;
    const expectedWordsByVerse = new Map<string, number>();
    for (const loc of Object.keys(wordsJson)) {
      const [s, a, pos] = loc.split(":").map(Number);
      const vk = `${s}:${a}`;
      expectedWordsByVerse.set(vk, Math.max(expectedWordsByVerse.get(vk) ?? 0, pos));
    }

    let totalVerses = 0;
    for (let ch = 1; ch <= 114; ch++) {
      const chapter = await staticTimingsRecitationProvider.getChapterAudio(1008, ch);
      expect(chapter, `missing chapter ${ch}`).not.toBeNull();
      let prevVerseEnd = 0;
      let prevWordEnd = 0;
      for (const vt of chapter!.verseTimings) {
        totalVerses++;
        expect(vt.timestampFrom).toBeGreaterThanOrEqual(prevVerseEnd);
        expect(vt.timestampTo).toBeGreaterThan(vt.timestampFrom);
        expect(vt.segments.length, `word count mismatch on ${vt.verseKey}`).toBe(
          expectedWordsByVerse.get(vt.verseKey),
        );
        for (let i = 0; i < vt.segments.length; i++) {
          const [wordIdx, startMs, endMs] = vt.segments[i];
          expect(wordIdx).toBe(i + 1);
          expect(startMs).toBeGreaterThanOrEqual(prevWordEnd);
          expect(endMs).toBeGreaterThan(startMs);
          prevWordEnd = endMs;
        }
        prevVerseEnd = vt.timestampTo;
      }
      expect(chapter!.durationMs).toBeGreaterThanOrEqual(prevVerseEnd);
    }
    expect(totalVerses).toBe(6236);
  });

  it("returns null for unknown reciter or invalid chapter number", async () => {
    expect(await staticTimingsRecitationProvider.getChapterAudio(99999, 1)).toBeNull();
    expect(await staticTimingsRecitationProvider.getChapterAudio(1003, 115)).toBeNull();
  });

  it("matches offline recitation audio hosts accurately", () => {
    expect(isRecitationAudioHost("download.quranicaudio.com")).toBe(true);
    expect(isRecitationAudioHost("cdn.mp3quran.net")).toBe(true);
    expect(isRecitationAudioHost("audio-cdn.tarteel.ai")).toBe(true);
    expect(isRecitationAudioHost("example.com")).toBe(false);
  });

  it("migrates legacy reciterId 173 to 7 and falls back invalid/null IDs to first reciter", () => {
    const list = [{ id: 4 }, { id: 7 }, { id: 1003 }];
    expect(resolvePersistedReciterId(173, list)).toBe(7);
    expect(resolvePersistedReciterId(999, list)).toBe(4);
    expect(resolvePersistedReciterId(null, list)).toBe(4);
    expect(resolvePersistedReciterId(1003, list)).toBe(1003);
    expect(resolvePersistedReciterId(173, [])).toBe(173);
  });
});
