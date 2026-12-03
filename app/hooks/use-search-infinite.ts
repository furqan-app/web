import { useInfiniteQuery } from "@tanstack/react-query";
import { SearchPage, VerseResult } from "../types";
import { isSearchQueryValid } from "../constants/search";
import { useQuranMushaf } from "@/app/contexts/QuranMushafContext";
import { useVersePages } from "@hooks/use-verse-pages";
import { searchVersesOffline } from "@hooks/use-search";

// Chunk size for one infinite-scroll page of verse results. Kept small so each
// chunk renders quickly without blocking the main thread (decisions/search.md).
export const SEARCH_RESULTS_PAGE_TAKE = 20;

const EMPTY_VERSES: SearchPage<VerseResult> = { results: [], total: 0 };

export const useSearchInfiniteVerses = (
  query: string,
  take = SEARCH_RESULTS_PAGE_TAKE,
) => {
  const { mushafId } = useQuranMushaf();
  // Shared React Query cache (staleTime: Infinity, networkMode: "always") —
  // one ~73 KB fetch per edition, SW-cached, resolves offline. Gating on it
  // avoids caching page_number=1 fallbacks if verse-pages fails concurrently
  // and ensures Retry in SearchResultsPage cleanly recovers links (ADR 0033).
  const versePages = useVersePages();

  return useInfiniteQuery({
    queryKey: ["search-verses-infinite", query, take, mushafId],
    initialPageParam: 0,
    queryFn: async ({
      pageParam,
    }): Promise<SearchPage<VerseResult>> => {
      if (!query.trim()) return EMPTY_VERSES;
      return searchVersesOffline(
        query,
        take,
        pageParam * take,
        mushafId,
        versePages.data,
      );
    },
    getNextPageParam: (lastPage, allPages) =>
      allPages.length * take < lastPage.total ? allPages.length : undefined,
    enabled: isSearchQueryValid(query) && !!versePages.data,
    // Quran content is immutable — never refetch on remount, and run even
    // while offline (local search reads SW-cached JSON).
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: "always",
  });
};
