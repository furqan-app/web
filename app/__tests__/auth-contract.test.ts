import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function walkFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "generated") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function extractProtectedRegexes(source: string): RegExp[] {
  const match = source.match(/const protectedRoutes = \[([\s\S]*?)\];/);
  if (!match) return [];
  return [...match[1].matchAll(/new RegExp\("([^"]+)"\)/g)].map(
    (m) => new RegExp(m[1]),
  );
}

describe("Next 16 auth & API contract (#758)", () => {
  it("pins next-auth to a stable v4 release (no prerelease/beta tags)", () => {
    const pkg = JSON.parse(read("package.json")) as {
      dependencies: Record<string, string>;
    };
    const nextAuth = pkg.dependencies["next-auth"];
    expect(nextAuth).toBeDefined();
    expect(nextAuth).toMatch(/^\^?4\./);
    expect(nextAuth).not.toMatch(/-(alpha|beta|rc|canary|preview|next)/i);
  });

  it("keeps getServerSession out of API routes and layouts wrapping the 604 Quran pages", () => {
    const apiFiles = walkFiles(path.join(ROOT, "app/api")).filter(
      (f) => !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"),
    );
    const apiHits = apiFiles
      .filter((f) => fs.readFileSync(f, "utf8").includes("getServerSession"))
      .map((f) => path.relative(ROOT, f));
    expect(apiHits).toEqual([]);

    const staticBoundaryFiles = [
      "app/layout.tsx",
      "app/[locale]/layout.tsx",
      ...walkFiles(path.join(ROOT, "app/[locale]/pages")).map((f) =>
        path.relative(ROOT, f),
      ),
    ];
    const staticHits = staticBoundaryFiles.filter((rel) =>
      read(rel).includes("getServerSession"),
    );
    expect(staticHits).toEqual([]);
  });

  it("covers every extractUser API route under auth-middleware protectedRoutes", () => {
    const authMiddleware = read("app/middlewares/auth-middleware.ts");
    const regexes = extractProtectedRegexes(authMiddleware);
    expect(regexes.length).toBeGreaterThanOrEqual(5);

    const apiRoutes = walkFiles(path.join(ROOT, "app/api")).filter((f) =>
      f.endsWith("/route.ts"),
    );
    const uncovered: string[] = [];

    for (const file of apiRoutes) {
      const content = fs.readFileSync(file, "utf8");
      if (!content.includes("extractUser(")) continue;
      const rel = path.relative(ROOT, file);
      const samplePath =
        "/" +
        rel
          .replace(/^app\//, "")
          .replace(/\/route\.ts$/, "")
          .replace(/\[pageId\]/g, "1")
          .replace(/\[[^\]]+\]/g, "abc");
      if (!regexes.some((rx) => rx.test(samplePath))) {
        uncovered.push(`${rel} -> ${samplePath}`);
      }
    }

    expect(uncovered).toEqual([]);
  });

  it("keeps grant guard redirect semantics (unauthenticated -> locale home, revoked -> removed=1 hub)", () => {
    const grantLayout = read("app/[locale]/mushaf/[grant]/layout.tsx")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(grantLayout).toContain("getServerSession(authOptions)");
    expect(grantLayout).toMatch(/redirect\(\s*`\/\$\{locale\}`\s*\)/);
    expect(grantLayout).toMatch(
      /redirect\(\s*`\/\$\{locale\}\/mushaf\?removed=1`\s*\)/,
    );
    expect(grantLayout).not.toContain("notFound(");
  });

  it("routes all API responses through jsonResponse() rather than raw NextResponse.json()", () => {
    const apiFiles = walkFiles(path.join(ROOT, "app/api")).filter(
      (f) =>
        !f.endsWith("app/api/response.ts") &&
        !f.endsWith(".test.ts") &&
        !f.endsWith(".test.tsx"),
    );
    const hits = apiFiles
      .filter((f) => fs.readFileSync(f, "utf8").includes("NextResponse.json("))
      .map((f) => path.relative(ROOT, f));
    expect(hits).toEqual([]);
  });
});
