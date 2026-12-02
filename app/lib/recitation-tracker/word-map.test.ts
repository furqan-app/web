import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareWordRef,
  formatVerseKey,
  formatWordLocation,
  mapTilawaWordToFurqanLocation,
  mapTilawaWordToFurqanRef,
  parseWordLocation,
} from "./word-map";

describe("word-map", () => {
  it("maps standard verses 1:1 across all positions", () => {
    expect(mapTilawaWordToFurqanLocation({ surah: 1, ayah: 1, word: 1 })).toBe(
      "1:1:1",
    );
    expect(mapTilawaWordToFurqanLocation({ surah: 2, ayah: 2, word: 4 })).toBe(
      "2:2:4",
    );
    expect(
      mapTilawaWordToFurqanLocation({ surah: 114, ayah: 6, word: 3 }),
    ).toBe("114:6:3");
  });

  it("maps Al-Anfal 8:6 merged 'ba'da ma' and shifts subsequent words by -1", () => {
    expect(mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: 3 })).toBe(
      "8:6:3",
    );
    expect(mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: 4 })).toBe(
      "8:6:4",
    );
    expect(mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: 5 })).toBe(
      "8:6:4",
    );
    expect(mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: 6 })).toBe(
      "8:6:5",
    );
    expect(mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: 12 })).toBe(
      "8:6:11",
    );
  });

  it("maps Al-Baqarah 2:181 merged 'ba'da ma' and shifts words 5..14 by -1", () => {
    expect(
      mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 2 }),
    ).toBe("2:181:2");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 3 }),
    ).toBe("2:181:3");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 4 }),
    ).toBe("2:181:3");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 5 }),
    ).toBe("2:181:4");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 14 }),
    ).toBe("2:181:13");
  });

  it("maps Ar-Ra'd 13:37 merged 'ba'da ma' and shifts words 10..20 by -1", () => {
    expect(
      mapTilawaWordToFurqanLocation({ surah: 13, ayah: 37, word: 7 }),
    ).toBe("13:37:7");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 13, ayah: 37, word: 8 }),
    ).toBe("13:37:8");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 13, ayah: 37, word: 9 }),
    ).toBe("13:37:8");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 13, ayah: 37, word: 10 }),
    ).toBe("13:37:9");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 13, ayah: 37, word: 20 }),
    ).toBe("13:37:19");
  });

  it("maps As-Saffat 37:130 merged 'il yasin' to position 3", () => {
    expect(
      mapTilawaWordToFurqanLocation({ surah: 37, ayah: 130, word: 2 }),
    ).toBe("37:130:2");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 37, ayah: 130, word: 3 }),
    ).toBe("37:130:3");
    expect(
      mapTilawaWordToFurqanLocation({ surah: 37, ayah: 130, word: 4 }),
    ).toBe("37:130:3");
  });

  it("verifies every mapped location in the 4 divergent verses matches public/quran/words.json and all 3 mushaf editions", () => {
    const wordsPath = path.resolve(process.cwd(), "public/quran/words.json");
    const words = JSON.parse(fs.readFileSync(wordsPath, "utf8")) as Record<
      string,
      { u: string; h: string }
    >;

    const tilawaVerseLengths: Array<[number, number, number]> = [
      [2, 181, 14],
      [8, 6, 12],
      [13, 37, 20],
      [37, 130, 4],
    ];

    for (const [surah, ayah, count] of tilawaVerseLengths) {
      for (let w = 1; w <= count; w++) {
        const mapped = mapTilawaWordToFurqanLocation({ surah, ayah, word: w });
        expect(words[mapped]).toBeDefined();
      }
    }

    expect(
      words[mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 3 })]?.u,
    ).toBe("بَعْدَ مَا");
    expect(
      words[mapTilawaWordToFurqanLocation({ surah: 2, ayah: 181, word: 14 })]?.u,
    ).toBe("عَلِيمٌۭ");
    expect(
      words[mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: 4 })]?.u,
    ).toBe("بَعْدَ مَا");
    expect(
      words[mapTilawaWordToFurqanLocation({ surah: 13, ayah: 37, word: 8 })]?.u,
    ).toBe("بَعْدَ مَا");
    expect(
      words[mapTilawaWordToFurqanLocation({ surah: 37, ayah: 130, word: 3 })]?.u,
    ).toBe("إِلْ يَاسِينَ");

    // Verify 8:6 mapped word locations exist identically across all 3 mushaf editions (1, 2, 19).
    for (const editionId of [1, 2, 19]) {
      const versePages = JSON.parse(
        fs.readFileSync(
          path.resolve(process.cwd(), `public/quran/verse-pages/${editionId}.json`),
          "utf8",
        ),
      ) as Record<string, number>;
      const pageNum = versePages["8:6"];
      const pageJson = JSON.parse(
        fs.readFileSync(
          path.resolve(
            process.cwd(),
            `public/quran/pages/${editionId}/${pageNum}.json`,
          ),
          "utf8",
        ),
      ) as { lines: Record<string, Array<{ location: string; char_type_name: string }>> };
      const pageWordLocations = new Set(
        Object.values(pageJson.lines)
          .flat()
          .filter((w) => w.char_type_name === "word")
          .map((w) => w.location),
      );
      for (let w = 1; w <= 12; w++) {
        expect(
          pageWordLocations.has(
            mapTilawaWordToFurqanLocation({ surah: 8, ayah: 6, word: w }),
          ),
        ).toBe(true);
      }
    }
  });

  it("formats, parses, and compares WordRefs accurately", () => {
    const ref = mapTilawaWordToFurqanRef({ surah: 2, ayah: 255, word: 1 });
    expect(formatWordLocation(ref)).toBe("2:255:1");
    expect(formatVerseKey(ref)).toBe("2:255");
    expect(parseWordLocation("2:255:1")).toEqual(ref);
    expect(parseWordLocation("bad")).toBeNull();
    expect(parseWordLocation("2:0:1")).toBeNull();

    expect(
      compareWordRef(
        { surah: 1, ayah: 7, word: 9 },
        { surah: 2, ayah: 1, word: 1 },
      ),
    ).toBeLessThan(0);
    expect(
      compareWordRef(
        { surah: 2, ayah: 2, word: 4 },
        { surah: 2, ayah: 2, word: 5 },
      ),
    ).toBeLessThan(0);
    expect(
      compareWordRef(
        { surah: 2, ayah: 2, word: 4 },
        { surah: 2, ayah: 2, word: 4 },
      ),
    ).toBe(0);
  });
});
