"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { QuranSafha } from "@/app/components/QuranSafha";
import { useQuranSafhaView } from "@/app/contexts/QuranSafhaViewContext";
import { useIsLgUp } from "@/app/hooks/use-is-lg-up";
import { useIsTablet } from "@/app/hooks/use-is-tablet";
import { PageWords } from "@/app/hooks/get-page-words";

type NavHrefs = { prevHref: string; nextHref: string };

// `pageId` is always known (the pager derives both pair members from its anchor
// without fetching anything); the content is null until that page's JSON lands,
// which is enough for QuranSafha to render its loading state. See ADR 0034.
type PagePayload = {
  pageId: number;
  lines: PageWords["lines"] | null;
  pageMetadata: PageWords["pageMetadata"] | null;
  // See QuranSafhaProps — true when this page will never arrive (offline,
  // not precached) rather than merely still loading.
  unavailableOffline?: boolean;
};

type QuranSpreadProps = {
  currentPageId: number;
  rightPage: PagePayload;
  leftPage: PagePayload;
  isRTL: boolean;
  locale: string;
  grantId?: string;
  viewingOwnerName?: string | null;
  readOnly?: boolean;
  singleStepNav: NavHrefs;
  pairStepNav: NavHrefs;
  forceDouble?: boolean;
  // When provided (persistent pager), an arrow click swaps the page client-side
  // via this callback instead of navigating the <Link> (which would remount the
  // reader). The href is kept for SSR/no-JS + middle-click. See ADR 0028.
  onNavigate?: (targetPage: number) => void;
};

const NavigationArrow = ({
  href,
  isRTL,
  isNext,
  onNavigate,
}: {
  href: string;
  isRTL: boolean;
  isNext: boolean;
  onNavigate?: (targetPage: number) => void;
}) => {
  // Flex row order flips visually under RTL, so the browser always places
  // the first DOM child (isNext=false) at the row's main-start (right, in RTL).
  // The chevron shape follows that visual position, not the prev/next label.
  const showLeft = isRTL ? isNext : !isNext;
  const Icon = showLeft ? ChevronLeft : ChevronRight;

  return (
    <Link
      href={href}
      onClick={
        onNavigate
          ? (e) => {
              // Plain left-click → client-side swap; let modified clicks
              // (cmd/ctrl/middle → open in new tab) fall through to the <Link>.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              onNavigate(Number(href.split("/").pop()));
            }
          : undefined
      }
      aria-label={isNext ? "Next page" : "Previous page"}
      // Native tooltip matching the accessible name — a small discoverability
      // hint for mouse users. Zero visual change.
      title={isNext ? "Next page" : "Previous page"}
      // A quiet rim that warms on hover, not a filled chip — two saturated
      // blobs flanking the page compete with it. It was --primary, the state
      // accent, on a control that is navigation and never live.
      className="fq-nav-arrow fq-focus-ring hidden md:flex relative z-20 items-center justify-center shrink-0 text-[hsl(var(--control-inert))] hover:text-foreground active:scale-[0.95] motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <Icon className="w-6 h-6 md:w-8 md:h-8" strokeWidth={1.6} />
    </Link>
  );
};


export const QuranSpread = ({
  currentPageId,
  rightPage,
  leftPage,
  isRTL,
  locale,
  grantId,
  viewingOwnerName,
  readOnly,
  singleStepNav,
  pairStepNav,
  forceDouble = false,
  onNavigate,
}: QuranSpreadProps) => {
  const { view } = useQuranSafhaView();
  const isLgUp = useIsLgUp();
  const isTablet = useIsTablet();
  // useIsLgUp is used ONLY to pick the nav-arrow href (single-step vs pair-step).
  // The double-vs-single *display* is gated entirely by CSS (the pre-paint
  // `html[data-safha-view]` attribute + the `lg` media query on `.fq-spread`),
  // so it's correct at first paint on slow connections — no matchMedia in the
  // display path. See ADR 0013 Addendum 4. The arrow href's pre-hydration
  // staleness is invisible (same icon, only the target differs).
  const nav =
    forceDouble || isTablet || (view === "double" && isLgUp) ? pairStepNav : singleStepNav;

  // The non-current pair member is the "partner": CSS hides it unless the spread
  // is actually showing (lg + data-safha-view="double"). Exactly one of the two
  // always equals currentPageId.
  const rightIsPartner = rightPage.pageId !== currentPageId;
  const leftIsPartner = leftPage.pageId !== currentPageId;

  return (
    <div className="fq-spread-col flex-1 min-w-0 flex justify-center items-center md:h-full md:items-stretch">
      <NavigationArrow href={nav.prevHref} isRTL={isRTL} isNext={false} onNavigate={onNavigate} />
      {/* `.fq-spread` (static) scopes every CSS display/cap/margin gate to cards
          inside a spread, so the standalone QuranSafha in QuranPage is unaffected.
          gap-0: the two cards' spine-adjacent edges touch directly, matching a
          closed book — see ADR 0013 addendum. Each card's own stacked "pages
          underneath" layers peek toward its outer (spine-away) edge via
          stackPeekSide, never bridging the seam. */}
      <div
        className={`flex ${!isRTL ? "flex-row-reverse" : ""} items-stretch gap-0 fq-spread md:h-full`}
      >
        <div className={rightIsPartner ? "fq-safha-partner" : undefined}>
          <QuranSafha
            page={rightPage.pageId}
            lines={rightPage.lines}
            pageMetadata={rightPage.pageMetadata}
            unavailableOffline={rightPage.unavailableOffline}
            locale={locale}
            grantId={grantId}
            viewingOwnerName={viewingOwnerName}
            readOnly={readOnly}
            stackPeekSide="right"
            compensateStackGap
          />
        </div>
        <div className={leftIsPartner ? "fq-safha-partner" : undefined}>
          <QuranSafha
            page={leftPage.pageId}
            lines={leftPage.lines}
            pageMetadata={leftPage.pageMetadata}
            unavailableOffline={leftPage.unavailableOffline}
            locale={locale}
            grantId={grantId}
            viewingOwnerName={viewingOwnerName}
            readOnly={readOnly}
            stackPeekSide="left"
            compensateStackGap
          />
        </div>
      </div>
      <NavigationArrow href={nav.nextHref} isRTL={isRTL} isNext={true} onNavigate={onNavigate} />
    </div>
  );
};
