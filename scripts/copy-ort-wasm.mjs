#!/usr/bin/env node

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const ortPkgPath = path.join(REPO_ROOT, "node_modules/onnxruntime-web/package.json");
const ortDist = path.join(REPO_ROOT, "node_modules/onnxruntime-web/dist");

if (!existsSync(ortPkgPath) || !existsSync(ortDist)) {
  console.warn("[copy-ort-wasm] onnxruntime-web not installed; skipping.");
  process.exit(0);
}

const { version } = JSON.parse(readFileSync(ortPkgPath, "utf8"));
// Outside public/: Hostinger's static layer intercepts public/* before
// Next.js and serves these as text/plain (#854). The Next.js route handler
// at app/ort/[...path]/route.ts serves them with explicit MIME types.
const targetDir = path.join(REPO_ROOT, ".ort-runtime", version);
mkdirSync(targetDir, { recursive: true });

// Remove any stale public/ort/ copy so it can never shadow the route handler.
const stalePublicDir = path.join(REPO_ROOT, "public/ort");
if (existsSync(stalePublicDir)) {
  rmSync(stalePublicDir, { recursive: true, force: true });
}

// Pure-WASM SIMD runtime only (14.2 MB vs 28.3 MB JSEP/WebGPU binary unused by @tilawa/core).
const FILES = [
  "ort-wasm-simd-threaded.wasm",
  "ort-wasm-simd-threaded.mjs",
];

for (const file of FILES) {
  const src = path.join(ortDist, file);
  const dest = path.join(targetDir, file);
  if (!existsSync(src)) {
    throw new Error(`[copy-ort-wasm] Missing expected ORT asset: ${src}`);
  }
  const srcSize = statSync(src).size;
  if (existsSync(dest) && statSync(dest).size === srcSize) {
    continue;
  }
  copyFileSync(src, dest);
}
