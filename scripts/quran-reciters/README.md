# Quran Reciters Data Pipeline

Generates Furqan's static reciter rosters (`public/quran/reciters-{ar,en}.json`) and normalized server-side word-timing files (`data/recitation-timings/<id>.json.gz`) from the curated manifest `data/reciters-manifest.json` (see [ADR 0082](../../docs/architecture/adr/0082-multi-provider-recitation-and-munfasil-classification.md)).

## Scripts

- `npm run generate:quran-reciters` (`scripts/quran-reciters/generate.js`): validates that every `static-timings` entry in `data/reciters-manifest.json` has a matching `data/recitation-timings/<id>.json.gz` file, localizes styles (`ar`/`en`), sorts alphabetically per locale, and writes `public/quran/reciters-{ar,en}.json`.
- `node scripts/quran-reciters/build-timings.js`: downloads and normalizes word-level timing files into `data/recitation-timings/<id>.json.gz`.

## Data Sources & Attribution

- **Quran.com / QDC (`api.qurancdn.com`, `download.quranicaudio.com`):** live chapter audio & word-level segments for the 13 curated QDC reciters, plus full-surah MP3 audio for Maher Al-Muaiqly (`1001`) and Saad Al-Ghamdi (`1002`).
- **Tarteel QUL (`qul.tarteel.ai`):** word-level gapless segment datasets for Maher Al-Muaiqly (`1001`) and Saad Al-Ghamdi (`1002`).
- **`muslimappuz/quran-word-timings`** (https://github.com/muslimappuz/quran-word-timings): word-level timestamps for reciters `1003`–`1007` and `1009`, used under **Creative Commons Attribution 4.0 International (CC BY 4.0)**. Audio streams from `cdn.mp3quran.net`.
- **Offline Meta `MMS_FA` forced alignment (`source: "mms-fa"`):** word-level timestamps for Ahmad Al-Nufais (`1008`) aligned directly against `public/quran/words.json` and `cdn.mp3quran.net` full-surah MP3s using `torchaudio.pipelines.MMS_FA` (`quran-word-aligner`). `build-timings.js` preserves `mms-fa` files and never overwrites them from `muslimappuz`.
