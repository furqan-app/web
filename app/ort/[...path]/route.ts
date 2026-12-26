import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const ALLOWED_FILENAMES = new Set([
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]);

type RouteContext = { params: Promise<{ path: string[] }> };

function notFound(): Response {
  return new Response("Not Found", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

function contentTypeFor(filename: string): string {
  return filename.endsWith(".wasm")
    ? "application/wasm"
    : "text/javascript; charset=utf-8";
}

async function getInstalledOrtVersion(): Promise<string | undefined> {
  try {
    const pkgPath = path.join(
      process.cwd(),
      "node_modules",
      "onnxruntime-web",
      "package.json",
    );
    const raw = await readFile(pkgPath, "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" ? parsed.version : undefined;
  } catch {
    return undefined;
  }
}

async function loadOrtBytes(
  version: string,
  filename: string,
): Promise<Buffer | undefined> {
  const primaryPath = path.join(
    process.cwd(),
    ".ort-runtime",
    version,
    filename,
  );
  try {
    return await readFile(primaryPath);
  } catch {
    // Fall through to the node_modules fallback below.
  }

  // Fallback only when the requested version matches the installed
  // onnxruntime-web version, so a host that skipped copying still serves
  // byte-exact runtime files with zero version mismatch.
  const installedVersion = await getInstalledOrtVersion();
  if (installedVersion !== version) {
    return undefined;
  }

  const fallbackPath = path.join(
    process.cwd(),
    "node_modules",
    "onnxruntime-web",
    "dist",
    filename,
  );
  try {
    return await readFile(fallbackPath);
  } catch {
    return undefined;
  }
}

async function handle(
  method: "GET" | "HEAD",
  { params }: RouteContext,
): Promise<Response> {
  const segments = (await params)?.path;
  if (!Array.isArray(segments) || segments.length !== 2) {
    return notFound();
  }

  const [version, filename] = segments;
  if (!VERSION_PATTERN.test(version) || !ALLOWED_FILENAMES.has(filename)) {
    return notFound();
  }

  const bytes = await loadOrtBytes(version, filename);
  if (!bytes) {
    return notFound();
  }

  const headers = {
    "Content-Type": contentTypeFor(filename),
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": String(bytes.byteLength),
  };

  if (method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }

  return new Response(new Uint8Array(bytes), { status: 200, headers });
}

export async function GET(
  _request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  return handle("GET", context);
}

export async function HEAD(
  _request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  return handle("HEAD", context);
}
