// Explicit TypeScript shapes for static Quran JSON files under `public/quran/`
// (ADR 0078). Kept decoupled from Prisma so the retired `furqan_quran` schema
// is not needed at compile or runtime. Keep in sync with
// `scripts/quran-static/generate.js`.

export type VerseForMark = {
  verse_key: string;
  page_number: number;
  chapter: {
    verses_count: number;
  };
};

// Each page word carries only the slim fields the reader + MarkModal actually
// render: `qpc_uthmani_hafs` (mark snippet), `char_type_name`, `location` (React
// key + hit-testing), `audio_url` (word audio), `page_number`, and the slim nested
// verse (verse-level mark target + end-of-surah banner detection via
// `chapter.verses_count`).
//
// `page_number` here is the canonical edition's page — a stable key for mark
// storage that must not shift when the reader switches edition. It is NOT the
// page this word is rendered on; that comes from the active edition's layout
// (ADR 0033). Never use it to drive rendering.
//
// `glyph` is that edition's pre-resolved glyph string and `line_number` is its
// line in that edition. Resolving the glyph field at static generation time
// removes glyph-column selection from the render path entirely.
export type WordWithVerse = {
  audio_url: string | null;
  verse_key: string;
  location: string;
  qpc_uthmani_hafs: string;
  char_type_name: string;
  page_number: number;
  verse: VerseForMark;
  glyph: string;
  line_number: number;
};

export type ChapterData = {
  id: number;
  chapter_number: number;
  bismillah_pre: boolean;
  revelation_order: number;
  revelation_place: string;
  name_complex: string;
  name_arabic: string;
  name_simple: string;
  verses_count: number;
  pages: string;
  translated_name: string;
};

export type PageMetadataWithChapter = {
  id: number;
  mushaf_id: number;
  page_number: number;
  surah_id: number;
  page_surahs: string;
  juz_number: number;
  hizb_number: number;
  hizb_position: string | null;
  chapter: ChapterData;
};

export type RubVerseMapping = {
  id: number;
  rub_number: number;
  chapter_number: number;
  start_verse: number;
  end_verse: number;
};

export type RubWithVerses = {
  id: number;
  rub_number: number;
  verse_mapping_start: number;
  verse_mapping_end: number;
  verses_count: number;
  rubVerseMappings: RubVerseMapping[];
  startVerse: {
    verse_key: string;
    page_number: number;
    Word: Array<{
      qpc_uthmani_hafs: string;
      char_type_name: string;
    }>;
  };
  endVerse: {
    page_number: number;
  };
};
