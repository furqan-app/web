import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockReadFile } = vi.hoisted(() => ({
  mockReadFile: vi.fn(),
}));

vi.mock("node:fs/promises", () => ({
  readFile: mockReadFile,
}));

import { GET, HEAD } from "./route";

const VERSION = "1.30.0";
const MJS = "ort-wasm-simd-threaded.mjs";
const WASM = "ort-wasm-simd-threaded.wasm";
const MJS_BYTES = Buffer.from("export const simd = true;\n");
const WASM_BYTES = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

function enoent(filePath: string): Error {
  const err = new Error(`ENOENT: no such file or directory, open '${filePath}'`);
  (err as NodeJS.ErrnoException).code = "ENOENT";
  return err;
}

/** Primary `.ort-runtime/` hits return the given bytes; everything else 404s at fs level. */
function mockPrimary(bytes: Buffer) {
  mockReadFile.mockImplementation(async (filePath: unknown) => {
    if (String(filePath).includes(".ort-runtime")) return bytes;
    throw enoent(String(filePath));
  });
}

/**
 * Primary misses; package.json reports `installedVersion` and the
 * `node_modules/onnxruntime-web/dist/` fallback returns `fallbackBytes`
 * (or throws when `fallbackBytes` is undefined).
 */
function mockFallback(installedVersion: string, fallbackBytes?: Buffer) {
  mockReadFile.mockImplementation(async (filePath: unknown) => {
    const p = String(filePath);
    if (p.includes(".ort-runtime")) throw enoent(p);
    if (p.endsWith("onnxruntime-web/package.json")) {
      return JSON.stringify({ version: installedVersion });
    }
    if (p.includes("onnxruntime-web/dist") && fallbackBytes) return fallbackBytes;
    throw enoent(p);
  });
}

const req = (path: string[], method: "GET" | "HEAD" = "GET") =>
  new NextRequest(`https://furqan.athar-group.com/ort/${path.join("/")}`, {
    method,
  });

const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });

describe("app/ort/[...path] route handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves .mjs with JavaScript MIME, immutable cache headers and body", async () => {
    mockPrimary(MJS_BYTES);

    const path = [VERSION, MJS];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Length")).toBe(String(MJS_BYTES.byteLength));
    expect(await res.text()).toBe(MJS_BYTES.toString("utf8"));
    expect(mockReadFile).toHaveBeenCalledWith(
      expect.stringContaining(`.ort-runtime/${VERSION}/${MJS}`),
    );
  });

  it("serves .wasm with application/wasm MIME, immutable cache headers and body", async () => {
    mockPrimary(WASM_BYTES);

    const path = [VERSION, WASM];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/wasm");
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Length")).toBe(String(WASM_BYTES.byteLength));
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WASM_BYTES);
  });

  it("supports HEAD for .mjs with identical headers and an empty body", async () => {
    mockPrimary(MJS_BYTES);

    const path = [VERSION, MJS];
    const res = await HEAD(req(path, "HEAD"), ctx(path));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Length")).toBe(String(MJS_BYTES.byteLength));
    expect(await res.text()).toBe("");
  });

  it("supports HEAD for .wasm with identical headers and an empty body", async () => {
    mockPrimary(WASM_BYTES);

    const path = [VERSION, WASM];
    const res = await HEAD(req(path, "HEAD"), ctx(path));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/wasm");
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Length")).toBe(String(WASM_BYTES.byteLength));
    expect(await res.text()).toBe("");
  });

  it("returns 404 with no-store on HEAD for an invalid filename", async () => {
    mockPrimary(MJS_BYTES);

    const path = [VERSION, "ort-wasm-simd-threaded.jsep.wasm"];
    const res = await HEAD(req(path, "HEAD"), ctx(path));

    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockReadFile).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong segment count (one)", [VERSION]],
    ["wrong segment count (three)", [VERSION, MJS, "extra"]],
    ["empty path", []],
    ["invalid version (not semver)", ["latest", MJS]],
    ["invalid version (partial)", ["1.30", MJS]],
    ["invalid version (prefixed)", ["v1.30.0", MJS]],
    ["invalid version (suffixed)", ["1.30.0-beta", MJS]],
    ["unknown filename", [VERSION, "ort-wasm-simd-threaded.jsep.wasm"]],
    ["unknown filename (other asset)", [VERSION, "evil.mjs"]],
    ["unknown filename (case mismatch)", [VERSION, "ORT-WASM-SIMD-THREADED.MJS"]],
    ["path traversal in version", ["..", MJS]],
    ["path traversal in filename", [VERSION, ".."]],
    ["path traversal filename", [VERSION, "../../etc/passwd"]],
    ["path traversal version with slashes", ["1.30.0/../../etc", MJS]],
    ["absolute-ish filename", [VERSION, "/etc/passwd"]],
  ])("returns 404 for %s without touching the filesystem", async (_label, path) => {
    mockPrimary(MJS_BYTES);

    const segs = path as string[];
    const res = await GET(req(segs), ctx(segs));

    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockReadFile).not.toHaveBeenCalled();
  });

  it("falls back to node_modules/onnxruntime-web/dist when .ort-runtime is missing and versions match", async () => {
    mockFallback(VERSION, MJS_BYTES);

    const path = [VERSION, MJS];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(res.headers.get("Content-Length")).toBe(String(MJS_BYTES.byteLength));
    expect(await res.text()).toBe(MJS_BYTES.toString("utf8"));
    expect(mockReadFile).toHaveBeenCalledWith(
      expect.stringContaining(`node_modules/onnxruntime-web/dist/${MJS}`),
    );
  });

  it("falls back for .wasm when .ort-runtime is missing and versions match", async () => {
    mockFallback(VERSION, WASM_BYTES);

    const path = [VERSION, WASM];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/wasm");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WASM_BYTES);
  });

  it("does not fall back when the requested version differs from the installed version", async () => {
    mockFallback(VERSION, MJS_BYTES);

    const path = ["9.9.9", MJS];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(404);
    const readPaths = mockReadFile.mock.calls.map((call) => String(call[0]));
    expect(
      readPaths.some((p) => p.includes("onnxruntime-web/dist")),
    ).toBe(false);
  });

  it("returns 404 when both .ort-runtime and the node_modules fallback are missing", async () => {
    mockFallback(VERSION, undefined);

    const path = [VERSION, WASM];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(404);
  });

  it("returns 404 when .ort-runtime is missing and the installed version cannot be read", async () => {
    mockReadFile.mockRejectedValue(new Error("ENOENT"));

    const path = [VERSION, MJS];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(404);
  });

  it("returns 404 for a valid-looking version/filename whose file is absent from .ort-runtime", async () => {
    mockFallback("2.0.0", undefined);

    const path = ["2.0.0", MJS];
    const res = await GET(req(path), ctx(path));

    expect(res.status).toBe(404);
  });
});
