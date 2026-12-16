import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { create, act } from "react-test-renderer";
import SearchResultsPage from "./SearchResultsPage";

let currentQueryParam = "والسماء";
const capturedQueries: string[] = [];

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "q" ? currentQueryParam : null),
  }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "ar",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@hooks/use-translations", () => ({
  default: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@hooks/use-reader-base-path", () => ({
  useReaderBasePath: () => "/pages",
}));

vi.mock("@hooks/use-verse-pages", () => ({
  useVersePages: () => ({
    data: { "55:1": 531 },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@hooks/use-search", () => ({
  useSearchChapters: (q: string) => {
    capturedQueries.push(q);
    return {
      data: { results: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
}));

vi.mock("@hooks/use-search-infinite", () => ({
  useSearchInfiniteVerses: () => ({
    data: { pages: [{ results: [], total: 0 }] },
    isLoading: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
}));

vi.mock("@/i18n/routing", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));

describe("SearchResultsPage URL ?q= synchronization", () => {
  beforeEach(() => {
    currentQueryParam = "والسماء";
    capturedQueries.length = 0;
    vi.stubGlobal("window", {
      location: { pathname: "/ar/search" },
      history: { replaceState: vi.fn() },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("updates input and search query immediately when ?q= changes while already mounted", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<SearchResultsPage />);
    });

    const inputBefore = renderer.root.findByType("input");
    expect(inputBefore.props.value).toBe("والسماء");
    expect(capturedQueries[capturedQueries.length - 1]).toBe("والسماء");

    // Simulate soft navigation from Nav SearchBar to /ar/search?q=الرحمن
    currentQueryParam = "الرحمن";
    act(() => {
      renderer.update(<SearchResultsPage />);
    });

    const inputAfter = renderer.root.findByType("input");
    expect(inputAfter.props.value).toBe("الرحمن");
    expect(capturedQueries[capturedQueries.length - 1]).toBe("الرحمن");
  });

  it("clears the query via the clear button and updates history via replaceState after debounce", () => {
    vi.useFakeTimers();
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { pathname: "/ar/search" },
      history: { replaceState },
    });

    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(<SearchResultsPage />);
    });

    const clearBtn = renderer.root.find(
      (n) => n.type === "button" && n.props["aria-label"] === "Clear search",
    );
    act(() => {
      clearBtn.props.onClick();
    });

    expect(renderer.root.findByType("input").props.value).toBe("");

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/ar/search");
    vi.useRealTimers();
  });
});
