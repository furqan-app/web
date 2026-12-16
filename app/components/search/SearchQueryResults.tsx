import { highlight } from "@utils/highlight";
import { SurahResult, VerseResult } from "@types";
import useTranslations from "@hooks/use-translations";
import { useLocale } from "next-intl";
import { toLocaleNumeral } from "@utils/i18n";
import { useReaderBasePath } from "@hooks/use-reader-base-path";
import { SearchSectionHeading, SearchSurahRow, SearchVerseRow } from "./SearchResultRows";
import { cn } from "@/lib/utils";

export default function SearchQueryResults({
  chapters,
  verses,
  setIsOpen,
  notifyNavigating,
  className,
}: {
  chapters: SurahResult[];
  verses: VerseResult[];
  setIsOpen: (isOpen: boolean) => void;
  // Back-guard navigation signal (ADR 0055's 2026-08-16 addendum): the
  // overlay's useCloseOnBackGesture cleanup races Next's own pushState for a
  // tapped result link, so the tap must call this synchronously before
  // closing — otherwise the cleanup history.back()s over the in-flight
  // navigation. Optional so the full-results page's direct row usage (no
  // guard there) stays untouched.
  notifyNavigating?: () => void;
  className?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const basePath = useReaderBasePath();
  // Synchronous with setIsOpen(false) — no setTimeout/rAF defer (same rule
  // as SurahListItem's notifyNavigating call).
  const closeForNavigation = () => {
    notifyNavigating?.();
    setIsOpen(false);
  };

  return (
    <div
      className={cn(
        "space-y-3 p-3",
        className,
      )}
    >
      {chapters && chapters.length > 0 && (
        <section>
          <SearchSectionHeading
            label={t("surahs", "Surahs")}
            count={toLocaleNumeral(chapters.length, locale)}
          />
          <div className="overflow-hidden rounded-2xl border fq-chrome-divider bg-card">
            {chapters.map((chapter) => (
              <SearchSurahRow
                key={chapter.id}
                chapter={chapter}
                href={`${basePath}/${chapter.pages.split("-")[0]}`}
                onNavigate={() => closeForNavigation()}
              />
            ))}
          </div>
        </section>
      )}

      {verses && verses.length > 0 && (
        <section>
          <SearchSectionHeading
            label={t("verses", "Verses")}
            count={toLocaleNumeral(verses.length, locale)}
          />
          <div className="overflow-hidden rounded-2xl border fq-chrome-divider bg-card">
            {verses.map((verse) => (
              <SearchVerseRow
                key={verse.verse_key}
                verse={verse}
                href={highlight.addToUrl({
                  verseKey: verse.verse_key,
                  pageNumber: verse.page_number,
                  basePath,
                })}
                onNavigate={() => closeForNavigation()}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
