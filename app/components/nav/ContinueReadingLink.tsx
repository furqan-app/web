"use client";

import { Bookmark } from "lucide-react";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/routing";
import useTranslations from "@hooks/use-translations";
import { useLastReadPage } from "@/app/contexts/LastReadPageContext";
import { useReaderNavigation, handleReaderJump } from "@/app/contexts/ReaderNavigationContext";
import { cn } from "@/lib/utils";

type Props = {
  className?: string;
};

/**
 * Navbar entry back to the user's last-read mushaf page on non-reader routes
 * and shared-mushaf reader routes (hidden on the user's own reader where the
 * user is already reading and the surah trigger owns this slot).
 * Reads LastReadPageContext (live state, kept in sync by LastReadPageSync)
 * rather than localStorage directly — Nav never remounts during in-app
 * navigation, so a one-shot localStorage read would go stale the moment the
 * reader saves a new page. Starts at page 1 (Al-Fatiha) for SSR/hydration
 * agreement, same as the context's own initial value. Icon + label on
 * desktop, icon-only on mobile, mirrors MarksLink/PlansLink.
 */
export const ContinueReadingLink = ({ className }: Props = {}) => {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const { lastReadPage } = useLastReadPage();
  const { jumpTo } = useReaderNavigation();
  const isSharedMushafRoute = pathname?.includes("/mushaf/") ?? false;

  return (
    <Link
      href={`/pages/${lastReadPage}`}
      locale={locale}
      onClick={(e) => {
        // On a shared mushaf grant route, jumpTo belongs to the grant pager —
        // let the <Link> perform a real navigation back to the user's own reader.
        if (!isSharedMushafRoute) {
          handleReaderJump(e, jumpTo, lastReadPage);
        }
      }}
      // Bespoke (not NavPillLink's shared navPillClassName) so mobile can be
      // a true size-10 square icon button matching the other mobile-visible
      // nav triggers' footprint (search, settings, account — all size-10).
      // Borderless integrated chrome control (ADR 0083) using fq-chrome-btn-live
      // hover/press states without a resting box or pill border.
      // flex-row-reverse (user request): visually swaps icon/label sides
      // without touching DOM order (icon is still the first child, so
      // screen readers hit it before "Continue Reading" either way).
      // Resuming where you left off is the one genuinely LIVE thing in the
      // chrome, and on home it is the page's single live element — so it takes
      // --primary. It does not collide with the settings gear, which is
      // --control-live, a neutral tone rather than the state accent.
      className={cn(
        "fq-chrome-btn-live fq-focus-ring flex-none flex flex-row-reverse items-center justify-center rounded-full size-10 md:w-auto md:h-9 md:justify-start md:gap-2 md:px-3 md:text-xs md:font-medium",
        className,
      )}
    >
      <Bookmark className="size-[19px] md:size-4 flex-none" strokeWidth={1.75} />
      <span className="hidden md:inline">
        {t("continueReading.navLink", "Continue Reading")}
      </span>
    </Link>
  );
};
