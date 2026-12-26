import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, create } from "react-test-renderer";

const mockApplyThemeClass = vi.fn();
const mockGetInitialTheme = vi.fn(() => "dark" as const);

vi.mock("@/app/hooks/use-isomorphic-layout-effect", async () => {
  const React = await import("react");
  return { useIsomorphicLayoutEffect: React.useEffect };
});

vi.mock("@/app/hooks/use-theme", () => ({
  applyThemeClass: (...args: unknown[]) => mockApplyThemeClass(...args),
  getInitialTheme: () => mockGetInitialTheme(),
}));

import { ThemeClassSync } from "./ThemeClassSync";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe("ThemeClassSync", () => {
  const origDocument = globalThis.document;
  let classSet: Set<string>;
  let htmlEl: {
    lang: string;
    dir: string;
    classList: { contains: (c: string) => boolean };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    classSet = new Set<string>();
    htmlEl = {
      lang: "",
      dir: "",
      classList: {
        contains: (c: string) => classSet.has(c),
      },
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        documentElement: htmlEl,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: origDocument,
    });
  });

  it("applies stored theme, lang, and dir when <html> is missing them (e.g. __next_error__ 404 shell)", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<ThemeClassSync locale="en" />);
    });
    expect(mockGetInitialTheme).toHaveBeenCalledTimes(1);
    expect(mockApplyThemeClass).toHaveBeenCalledWith("dark");
    expect(htmlEl.lang).toBe("en");
    expect(htmlEl.dir).toBe("ltr");
    act(() => {
      renderer.unmount();
    });
  });

  it("does not overwrite an already-applied theme class and syncs rtl semantics for ar", () => {
    classSet.add("theme-gold");
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<ThemeClassSync locale="ar" />);
    });
    expect(mockApplyThemeClass).not.toHaveBeenCalled();
    expect(htmlEl.lang).toBe("ar");
    expect(htmlEl.dir).toBe("rtl");
    act(() => {
      renderer.unmount();
    });
  });
});
