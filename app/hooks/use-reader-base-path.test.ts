import { describe, expect, it, vi } from "vitest";
import { extractGrantIdFromPathname } from "./use-reader-base-path";

vi.mock("@/i18n/routing", () => ({
  usePathname: () => "/",
}));

describe("extractGrantIdFromPathname", () => {
  it("returns null for empty, self, and hub paths", () => {
    expect(extractGrantIdFromPathname(null)).toBeNull();
    expect(extractGrantIdFromPathname(undefined)).toBeNull();
    expect(extractGrantIdFromPathname("/")).toBeNull();
    expect(extractGrantIdFromPathname("/ar")).toBeNull();
    expect(extractGrantIdFromPathname("/ar/pages/1")).toBeNull();
    expect(extractGrantIdFromPathname("/mushaf")).toBeNull();
    expect(extractGrantIdFromPathname("/ar/mushaf")).toBeNull();
    expect(extractGrantIdFromPathname("/ar/mushaf/")).toBeNull();
  });

  it("extracts grantId for locale-less and locale-prefixed workspace routes", () => {
    expect(extractGrantIdFromPathname("/mushaf/grant-1")).toBe("grant-1");
    expect(extractGrantIdFromPathname("/mushaf/grant-1/pages/42")).toBe("grant-1");
    expect(extractGrantIdFromPathname("/mushaf/grant-1/marks")).toBe("grant-1");
    expect(extractGrantIdFromPathname("/ar/mushaf/grant-abc")).toBe("grant-abc");
    expect(extractGrantIdFromPathname("/en/mushaf/grant-abc/plans")).toBe("grant-abc");
    expect(extractGrantIdFromPathname("/ar/mushaf/grant-abc/pages/1")).toBe("grant-abc");
    expect(extractGrantIdFromPathname("/ar/mushaf/grant-abc/search")).toBe("grant-abc");
  });
});
