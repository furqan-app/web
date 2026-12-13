#!/usr/bin/env node

import { createHash } from "node:crypto";
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");

const args = process.argv.slice(2);
let outDir = path.join(REPO_ROOT, ".tilawa-mirror");
let liteOnly = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out" && args[i + 1]) {
    outDir = path.resolve(process.cwd(), args[++i]);
  } else if (args[i] === "--lite-only") {
    liteOnly = true;
  }
}

const tilawaRoot = path.join(REPO_ROOT, "node_modules/@tilawa/core");
const ortDist = path.join(REPO_ROOT, "node_modules/onnxruntime-web/dist");
const ortPkg = JSON.parse(
  readFileSync(
    path.join(REPO_ROOT, "node_modules/onnxruntime-web/package.json"),
    "utf8",
  ),
);
const ortVersion = ortPkg.version;

const modelsV2 = JSON.parse(
  readFileSync(path.join(tilawaRoot, "dist/models-v2.json"), "utf8"),
);
const { REFERENCES, DEFAULTS } = await import(
  path.join(tilawaRoot, "dist/defaults.js")
);
const refSpec = REFERENCES["tilawa-atomic-v3"];

function sha256File(filePath) {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex");
}

function ensureVerifiedCopy(src, dest, expectedBytes, expectedSha256) {
  mkdirSync(path.dirname(dest), { recursive: true });
  if (
    existsSync(dest) &&
    statSync(dest).size === expectedBytes &&
    sha256File(dest) === expectedSha256
  ) {
    console.log(`✓ Cached ${path.relative(outDir, dest)}`);
    return;
  }
  copyFileSync(src, dest);
  const actualBytes = statSync(dest).size;
  const actualSha = sha256File(dest);
  if (actualBytes !== expectedBytes || actualSha !== expectedSha256) {
    throw new Error(
      `Verification failed for ${dest}: bytes=${actualBytes}/${expectedBytes}, sha=${actualSha}/${expectedSha256}`,
    );
  }
  console.log(`✓ Copied ${path.relative(outDir, dest)}`);
}

async function downloadVerified(url, dest, expectedBytes, expectedSha256) {
  mkdirSync(path.dirname(dest), { recursive: true });
  if (
    existsSync(dest) &&
    statSync(dest).size === expectedBytes &&
    sha256File(dest) === expectedSha256
  ) {
    console.log(`✓ Verified existing ${path.relative(outDir, dest)}`);
    return;
  }

  const tmp = `${dest}.part`;
  if (existsSync(tmp)) {
    unlinkSync(tmp);
  }

  console.log(`↓ Downloading ${url} (${(expectedBytes / 1024 / 1024).toFixed(1)} MB)...`);
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }

  let received = 0;
  let lastLoggedPct = -1;
  const reader = res.body.getReader();
  const nodeStream = new Readable({
    async read() {
      try {
        const { done, value } = await reader.read();
        if (done) {
          this.push(null);
          return;
        }
        received += value.length;
        const pct = Math.floor((received / expectedBytes) * 100);
        if (pct >= lastLoggedPct + 5 || received === expectedBytes) {
          lastLoggedPct = pct;
          process.stdout.write(
            `\r  ${path.basename(path.dirname(path.dirname(dest)))}: ${pct}% (${(received / 1024 / 1024).toFixed(1)} / ${(expectedBytes / 1024 / 1024).toFixed(1)} MB)`,
          );
        }
        this.push(Buffer.from(value));
      } catch (err) {
        this.destroy(err);
      }
    },
  });

  await pipeline(nodeStream, createWriteStream(tmp));
  process.stdout.write("\n");

  const actualBytes = statSync(tmp).size;
  const actualSha = sha256File(tmp);
  if (actualBytes !== expectedBytes || actualSha !== expectedSha256) {
    unlinkSync(tmp);
    throw new Error(
      `Integrity mismatch for ${url}: bytes=${actualBytes}/${expectedBytes}, sha=${actualSha}/${expectedSha256}`,
    );
  }

  renameSync(tmp, dest);
  console.log(`✓ Saved ${path.relative(outDir, dest)}`);
}

console.log(`Preparing Tilawa v2 mirror in: ${outDir}\n`);

// 1. Copy verified phoneme reference index from installed @tilawa/core package.
ensureVerifiedCopy(
  path.join(tilawaRoot, "assets/ref-v3.json"),
  path.join(outDir, "v2", refSpec.path),
  refSpec.bytes,
  refSpec.sha256,
);

// 2. Copy version-pinned onnxruntime-web WASM/MJS files.
const ortTargetDir = path.join(outDir, `v2/runtime/ort/${ortVersion}`);
mkdirSync(ortTargetDir, { recursive: true });
const ortFiles = readdirSync(ortDist).filter((f) =>
  /^ort-wasm-simd-threaded.*\.(wasm|mjs)$/.test(f),
);
for (const file of ortFiles) {
  copyFileSync(path.join(ortDist, file), path.join(ortTargetDir, file));
}
console.log(
  `✓ Copied ${ortFiles.length} ONNX Runtime ${ortVersion} files into v2/runtime/ort/${ortVersion}/`,
);

// 3. Download and verify v2 ONNX models from tilawa.dev.
const tiers = liteOnly
  ? modelsV2.tiers.filter((t) => t.tier === "lite")
  : modelsV2.tiers;

for (const tier of tiers) {
  const relPath = `${tier.base}${tier.manifest.file}`;
  const url = `${DEFAULTS.assetBase}${relPath}`;
  const dest = path.join(outDir, "v2", relPath);
  await downloadVerified(url, dest, tier.bytes, tier.sha256);
}

// 4. Add attribution NOTICE.md and Hugging Face Hub README.md (CC BY 4.0).
copyFileSync(
  path.join(tilawaRoot, "NOTICE.md"),
  path.join(outDir, "NOTICE.md"),
);
writeFileSync(
  path.join(outDir, "README.md"),
  `---
license: cc-by-4.0
tags:
  - audio
  - automatic-speech-recognition
  - quran
  - onnx
  - tilawa
---

# Tilawa v2 Mirror for Furqan

Static mirror of [Tilawa](https://tilawa.dev) v2 on-device Quran recitation models, \`ref-v3.json\`, and \`onnxruntime-web@${ortVersion}\` WASM runtime files for faster CDN delivery.

- Upstream project: https://github.com/yazinsai/tilawa
- License & training dataset attributions: CC BY 4.0 (see \`NOTICE.md\`)
`,
  "utf8",
);

console.log("\nDone! Upload the contents of this directory (with `v2/`, `README.md`, and `NOTICE.md` at repo root).");
