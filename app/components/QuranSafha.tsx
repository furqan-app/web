"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { WifiOff } from "lucide-react";
import { QuranLine } from "@components/QuranLine";
import { useMarks } from "@hooks/use-marks";
import { DESKTOP_QURAN_FONT_SIZES } from "@constants/font";
import { useDesktopQuranFontSize } from "@contexts/DesktopQuranFontSizeContext";
import { useQuranMushaf } from "@contexts/QuranMushafContext";
import { QCF_V2_MUSHAF_ID } from "@utils/mushaf-editions";
import { isPageFontLoaded } from "@utils/page-font-registry";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { getMarkMeta } from "@utils/marks";
import BismillahSVG from "@/app/bismillah.svg";
import SurahFrameSVG from "@/app/surah-frame.svg";
import { CHAPTERS_WITHOUT_BISMILLAH } from "@constants/surah";
import { VERSE_SNIPPET_WORD_LIMIT } from "@constants/marks";
import { MarkModal } from "./MarkModal";
import { ViewingChip } from "./reader/ViewingChip";
import { PageMetadataWithChapter, VerseForMark, WordWithVerse } from "../types/prisma";
import { useIsTablet } from "@/app/hooks/use-is-tablet";
import { useNavOverlay } from "@/app/contexts/NavOverlayContext";
import { useSearchParams } from "next/navigation";

// worst-case line-width/font-size ratio (p2, 2% margin); locks card minWidth
// to font scale so it's stable from first render, independent of font metrics
const QURAN_LINE_WIDTH_RATIO = 14.7;
// Widest line/font-size ratio actually MEASURED across all 604 pages (range
// 14.13–14.42; page 580 is the worst). Distinct from QURAN_LINE_WIDTH_RATIO on
// purpose: that one is a padded FLOOR for the card's width and deliberately
// exceeds any real line, this one is where the ink genuinely ends. Used to size
// the surah frame so it matches the text block instead of overhanging it by
// ~15px. Do not "unify" the two — they answer different questions.
const QURAN_MAX_LINE_WIDTH_RATIO = 14.42;
// Slots per page, not lines of words: pages 1-2 render their surah banner,
// bismillah, and blank slots as slots of their own alongside the text lines.
// This count is load-bearing now that the bars can BE the card's content —
// they set its height while the page JSON is in flight, so an undercount makes
// the card grow when the real page lands. Measured against the real layout at
// desktop spread: 15 x 1em + 14 gaps reproduces the loaded card's height exactly.
const SKELETON_LINE_COUNT = 15;
// Stable keys for the bars, so switching between the in-flow and overlay shapes
// (see the render) doesn't remount them and restart the pulse animation.
const SKELETON_BARS = Array.from({ length: SKELETON_LINE_COUNT }, (_, i) => i);

const STACK_LAYER_BASE =
  "fq-stack-layer absolute inset-0 rounded-none bg-card dark:bg-muted border border-muted-foreground/30 opacity-100 pointer-events-none hidden lg:block";

// Slim 3-leaf open-book stack (back-to-front, 3px horizontal × 2px vertical per
// leaf = 9px × 6px total) with per-leaf tonal classes so each page reads as a
// solid physical sheet separated by a hairline shadow groove, not a wireframe.
const STACK_LAYERS = [
  { y: "translate-y-[6px]", right: "translate-x-[9px]", left: "-translate-x-[9px]", tone: "fq-stack-leaf-3" },
  { y: "translate-y-[4px]", right: "translate-x-[6px]", left: "-translate-x-[6px]", tone: "fq-stack-leaf-2" },
  { y: "translate-y-[2px]", right: "translate-x-[3px]", left: "-translate-x-[3px]", tone: "fq-stack-leaf-1" },
] as const;

// The frame art (KFGQPC glyph U+E000) is natively 8.11:1, far squatter than a
// line slot, so spanning the text column makes its INK taller than 1em while its
// LAYOUT slot stays 1em like every other line — the overflow is absolutely
// positioned into the inter-line gap, leaving the 15-slot budget and the
// equal-height spread untouched.
//
// height MUST stay `auto` so it follows the viewBox ratio and the art is never
// distorted.
//
// WIDTH is measured from the real rendered `.fq-safha-row` lines on this same
// page, not a fixed em ratio — the two fixed-ratio attempts before this one
// (QURAN_MAX_LINE_WIDTH_RATIO, then a percentage shrink of it) each got the
// relationship between the frame and the actual line width wrong in opposite
// directions (overhanging real lines, or under/over-clearing depending on that
// page's real line width, which varies 14.13–14.42em across the mushaf) because
// neither could see what a real line on THIS page actually rendered at, in THIS
// mode/breakpoint/edition. Measuring it directly is the only way the frame is
// guaranteed to look "like any other line" everywhere. Falls back to the old
// worst-case ratio only for SSR/first paint, before the effect can measure.
// See Addendum 11.
const SurahBannerLine = ({ surahId, fontReady }: { surahId: number; fontReady: boolean }) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const [lineWidth, setLineWidth] = useState<number | null>(null);
  // Gates the banner's OWN visibility, independent of the container's
  // fontReady-driven reveal. `measure()` is called from several triggers below
  // (the immediate call, ResizeObserver, document.fonts.ready) that can ALL
  // still return a stale pre-font-settle width — the comment further down
  // ("Two frames later is the first reliable point") is exactly why they can't
  // be trusted to reveal. Only the two calls already treated as reliable — the
  // double-RAF callback and the 150ms fallback timer — are allowed to flip this
  // true, via `reveal()`. An earlier version flipped it inside plain `measure()`
  // and still showed the jump empirically (Playwright trace during
  // implementation: 224.25px revealed, then silently corrected to 364px) —
  // confirming an untrusted call really can win the race. Reset false on every
  // effect run — defensive: in practice a mounted instance's fontReady only
  // ever transitions false→true once, never back, since a loaded font stays
  // loaded for the component's lifetime. See Issue #373.
  const [measured, setMeasured] = useState(false);

  useLayoutEffect(() => {
    setMeasured(false);
    const safha = outerRef.current?.closest(".fq-quran-safha");
    if (!safha) return;
    const measure = () => {
      let max = 0;
      safha.querySelectorAll<HTMLElement>(".fq-safha-row").forEach((row) => {
        max = Math.max(max, row.getBoundingClientRect().width);
      });
      if (max > 0) setLineWidth(max);
    };
    const reveal = () => {
      measure();
      setMeasured(true);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(safha);
    // The container's width is fixed by the page card, but its individual rows
    // widen when the QPC font replaces fallback glyphs. Observe those boxes too;
    // observing only `safha` cannot see that metric change.
    safha.querySelectorAll<HTMLElement>(".fq-safha-row").forEach((row) => {
      ro.observe(row);
    });
    // A page's QPC font commonly finishes after this component mounts. The
    // safha box itself does not resize when its glyph metrics settle, so the
    // ResizeObserver alone preserves a stale system-font measurement and makes
    // the frame visibly narrower than the Quran rows. Re-measure on font-ready
    // events as well as physical safha resizes.
    const onFontsDone = () => measure();
    document.fonts.ready.then(onFontsDone).catch(() => {});
    document.fonts.addEventListener("loadingdone", onFontsDone);
    // `document.fonts` resolves before a browser necessarily commits the new
    // glyph metrics to layout. Two frames later is the first reliable point to
    // read the final row boxes on Chromium and WebKit.
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(reveal);
    });
    const delayedMeasure = window.setTimeout(reveal, 150);
    return () => {
      ro.disconnect();
      document.fonts.removeEventListener("loadingdone", onFontsDone);
      cancelAnimationFrame(raf);
      window.clearTimeout(delayedMeasure);
    };
  }, [fontReady]);

  return (
    <div
      ref={outerRef}
      className="fq-surah-frame leading-none relative mx-auto"
      style={{
        // marginBottom matches every other row (`.fq-safha-row`'s own inline
        // margin) so spacing below stays identical to the normal rhythm — in
        // `.fq-spread`/mobile it's zeroed by the `> * { margin-bottom: 0
        // !important }` rule same as every other row, and the container's own
        // `gap`/`space-between` takes over from there, contributing one
        // --fq-line-gap between the frame and its neighbours either way.
        // marginTop ADDS a further 0.3em on top of that — nothing zeroes
        // margin-top, in any mode — because the frame's ink overflows its 1em
        // slot on both sides (below), which ate almost all of the single
        // --fq-line-gap and left the frame touching the tashkeel of the line
        // above it (Addendum 11).
        marginTop: "0.3em",
        marginBottom: "var(--fq-line-gap)",
        height: "1em",
        width:
          lineWidth != null
            ? `${lineWidth}px`
            : `calc(${QURAN_MAX_LINE_WIDTH_RATIO} * var(--fq-safha-font))`,
        maxWidth: "100%",
        visibility: measured ? "visible" : "hidden",
      }}
    >
      <SurahFrameSVG
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          display: "block",
          width: "100%",
          height: "auto",
        }}
      />
      <span
        className="absolute inset-0 flex items-center justify-center text-black dark:text-white"
        translate="no"
        style={{ fontFamily: "var(--surah-names)", fontSize: "0.9em", lineHeight: 1 }}
      >
        {`${surahId}`.padStart(3, "0")}
      </span>
    </div>
  );
};

// Mobile open-book page indicator (Addendum 2026-10-10, #771) — replaces the green
// ribbon on mobile. Positioned via `stackPeekSide` on the outer edge of the card,
// displaying the page numeral on the active open half of the miniature book.
const BookSafhaNumber = ({
  pageNumber,
  side,
}: {
  pageNumber: string;
  side: "left" | "right";
}) => {
  const isRight = side === "right";
  const isThreeDigits = pageNumber.length >= 3;
  return (
    <div
      aria-hidden="true"
      dir="ltr"
      className="relative inline-flex items-center justify-center w-10 h-7 select-none text-muted-foreground/80 pointer-events-none"
    >
      <svg
        viewBox="0 0 32 22"
        className="w-full h-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Left page */}
        <path
          d="M16 3.5 C 11.5 1.5, 6 1.5, 2 2.5 L 2 17.5 C 6 16.5, 11.5 16.5, 16 18.5 Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
          className={
            !isRight
              ? "fill-primary/15 text-foreground stroke-foreground/40"
              : "fill-transparent stroke-muted-foreground/50"
          }
        />
        {/* Right page */}
        <path
          d="M16 3.5 C 20.5 1.5, 26 1.5, 30 2.5 L 30 17.5 C 26 16.5, 20.5 16.5, 16 18.5 Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
          className={
            isRight
              ? "fill-primary/15 text-foreground stroke-foreground/40"
              : "fill-transparent stroke-muted-foreground/50"
          }
        />
        {/* Center spine */}
        <line
          x1="16"
          y1="3.5"
          x2="16"
          y2="18.5"
          stroke="currentColor"
          strokeWidth="1.2"
          className="stroke-muted-foreground/60"
        />
      </svg>
      {/* Page number on active side */}
      <span
        className={`absolute inset-y-0 flex items-center justify-center font-bold leading-none text-foreground ${
          isThreeDigits ? "text-[9px] tracking-tight" : "text-[11px]"
        } ${
          isRight ? "right-0 w-1/2 pr-1" : "left-0 w-1/2 pl-1"
        }`}
      >
        {pageNumber}
      </span>
    </div>
  );
};

const BismillahLine = () => (
  <div
    className="fq-bismillah leading-none relative flex justify-center text-black dark:text-white"
    style={{ marginTop: "var(--fq-surah-start-clearance)", marginBottom: "var(--fq-line-gap)", height: "1em" }}
  >
    <BismillahSVG style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", height: "1.2em", width: "auto" }} />
  </div>
);

// A real, empty line slot — used by the pages 1-2 fixed template (see
// buildOpeningPageRenderItems) so leftover space renders as actual 1em slots
// participating in the page's flex layout, not a CSS centering/gap trick.
const BlankLine = () => (
  <div className="leading-none" style={{ marginBottom: "var(--fq-line-gap)", height: "1em" }} />
);

// Stable empty reference for the not-yet-loaded case, so the `lines`-keyed memo
// and callbacks below don't see a new object on every render while the page's
// content JSON is still in flight.
const NO_LINES: Record<string, Array<WordWithVerse>> = {};

// Flips true once, after the first client paint. Gates whether `fontReady`'s
// lazy initializer may read live font state directly: doing so during
// the INITIAL hydration render risks a Suspense mismatch (server always
// renders false; a bfcache'd client could read true). Every QuranSafha mounted
// AFTER hydration — a pager panel created by a swipe/jump/far-neighbor
// recreate — has no server-rendered counterpart to mismatch against, so a live
// check there is always safe. Deliberately NOT a per-font memory (e.g. a
// loadedFonts Set): that was tried and reverted (see fix-safha-swipe-flicker.md's
// 2026-08-23 addendum) because a remembered "ever loaded" flag goes stale once
// the persistent pager evicts and re-injects a font's @font-face rule. This
// boolean answers only "has the hydration boundary passed" — the per-font
// truth always comes from a fresh isPageFontLoaded() read of the live face.
let hasHydrated = false;

// Placeholder that reserves a header cell's line box while its value is unknown.
// The header is the card's ONLY content-dependent dimension — the text area is
// `flex: 1 1 0%` and the card's width is floored by the worst-case line-width
// formula — so leaving its cells empty would let the header grow when the page
// JSON lands, shrinking the text area and shifting every skeleton line under it.
// A cell's height is font-size x line-height regardless of which glyph or how
// many digits it holds, so one non-breaking space reserves exactly the filled
// height rather than an approximation of it. See ADR 0034.
const RESERVED_CELL = " ";

type QuranSafhaProps = {
  page: number;
  // Both null until this page's content JSON arrives. The card still renders in
  // that state, showing its loading skeleton, so a page turn never leaves an
  // empty reader on a slow connection (ADR 0034). Rendering the real card rather
  // than a stand-in placeholder is deliberate: a duplicate skeleton drifts out of
  // sync with the layout it imitates (docs/plans/fix-quran-page-font-loading.md,
  // Issue 3), and a placeholder of a different height toggles the scrollbar and
  // reflows the document (docs/plans/fix-panel-placeholder-reflow.md).
  lines: Record<string, Array<WordWithVerse>> | null;
  pageMetadata: PageMetadataWithChapter | null;
  // True when this page's content query has no data AND is paused (offline,
  // React Query's default networkMode skips the fetch entirely rather than
  // erroring) or errored outright. Without this the skeleton above renders
  // forever — there is no other signal that the page will never arrive
  // (ADR 0014 Addendum 3). False/undefined is indistinguishable from "still
  // loading, will resolve shortly", which is correct for every other caller.
  unavailableOffline?: boolean;
  locale: string;
  // When set, this safha shows/edits another user's mushaf via an access grant
  // (see ADR 0012). Undefined = the viewer's own mushaf.
  grantId?: string;
  // Owner of the mushaf being viewed via a grant — drives the in-header viewing
  // indicator. Null/undefined = own mushaf, no indicator.
  viewingOwnerName?: string | null;
  // When true, MarkModal renders in view-only mode (no edits/deletes).
  readOnly?: boolean;
  // Which side the "stacked pages underneath" decoration peeks toward — also
  // doubles as a left-page/right-page indicator even in single-page view.
  // See ADR 0013 addendum.
  stackPeekSide?: "left" | "right";
  // Marks this card as part of a spread so it gets the `fq-compensate-*` class:
  // globals.css then reserves a physical ~9px margin (same side as stackPeekSide)
  // for the stack layers' protrusion at md+, and removes it only when the spread
  // actually shows both pages (lg + data-safha-view="double") — so single-page
  // display keeps both nav arrows equidistant while double view stays symmetric.
  // Standalone QuranSafha (QuranPage) leaves this false → no margin. See ADR 0013
  // Addenda 4 & 7.
  compensateStackGap?: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const tailwindFontUtility = [
  "md:text-[max(24px,3.1vh)]",
  "md:text-[max(24px,3.3vh)]",
  "md:text-[max(24px,3.5vh)]",
  "md:text-[max(24px,3.7vh)]",
  "md:text-[max(24px,3.9vh)]",
  "md:text-[max(24px,4.1vh)]",
  "md:text-[max(24px,4.3vh)]",
  "md:text-[max(24px,4.5vh)]",
  "md:text-[max(24px,4.7vh)]",
  "md:text-[max(24px,4.9vh)]",
];

type MarkWordRestorerProps = {
  hasContent: boolean;
  lines: Record<string, WordWithVerse[]>;
  selectWord: (word: WordWithVerse) => void;
};

const MarkWordRestorer = ({
  hasContent,
  lines,
  selectWord,
}: MarkWordRestorerProps) => {
  const searchParams = useSearchParams();
  const markWordParam = searchParams.get("markWord");
  const restoredMarkRef = useRef<string | null>(null);

  useEffect(() => {
    if (!markWordParam || !hasContent || restoredMarkRef.current === markWordParam) {
      return;
    }

    const allWords = Object.values(lines).flat();
    if (allWords.length === 0) return;

    const segments = markWordParam.split(":");
    let matchedWord: WordWithVerse | undefined;

    if (segments.length === 3) {
      matchedWord = allWords.find(
        (w) => w.location === markWordParam && w.char_type_name === "word",
      );
    } else if (segments.length === 2) {
      matchedWord = allWords.find(
        (w) => w.verse_key === markWordParam && w.char_type_name === "end",
      );
      if (!matchedWord) {
        matchedWord = allWords.find((w) => w.verse_key === markWordParam);
      }
    }

    if (matchedWord) {
      restoredMarkRef.current = markWordParam;
      selectWord(matchedWord);

      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("markWord");
        window.history.replaceState(null, "", url.pathname + (url.search ? url.search : ""));
      }
    }
  }, [markWordParam, hasContent, lines, selectWord]);

  return null;
};

export const QuranSafha = ({
  page,
  lines: linesProp,
  pageMetadata,
  unavailableOffline = false,
  locale,
  grantId,
  viewingOwnerName,
  readOnly,
  stackPeekSide = "left",
  compensateStackGap = false,
}: QuranSafhaProps) => {
  // Content still in flight: everything downstream degrades on its own — no line
  // keys means no render items, and useMarks is disabled on an empty page list —
  // so only the header and the skeleton trigger need to know about it.
  const hasContent = linesProp !== null && pageMetadata !== null;
  const lines = linesProp ?? NO_LINES;
  const t = useTranslations();
  // Marks are stored against the DEFAULT edition's page. This edition's page may
  // span two of them (36 pages disagree between editions), so collect the pages
  // actually represented on screen rather than assuming `page` (ADR 0033).
  const markPages = useMemo(
    () => Array.from(new Set(Object.values(lines).flat().map((w) => w.page_number))),
    [lines],
  );
  const { data: marks } = useMarks(markPages, grantId);
  const { desktopQuranFontSize } = useDesktopQuranFontSize();
  const { edition } = useQuranMushaf();
  const isTablet = useIsTablet();
  // Word interaction follows the capability-gated flag (ADR 0071), not the
  // width-gated layout mode: a fine-pointer laptop in the tablet band keeps
  // click-to-mark while the band keeps its tablet shape around it.
  const { isTouchOverlay } = useNavOverlay();

  const [selectedForMark, setSelectedForMark] = useState<
    WordWithVerse | VerseForMark | null
  >(null);
  const [verseDisplayText, setVerseDisplayText] = useState<string | undefined>(
    undefined,
  );

  // Prevent garbled system-font fallback: show skeleton until the page-specific
  // font is ready. `font-display: block` keeps text invisible during download, so
  // the skeleton overlays the hidden text elements — nothing garbled underneath.
  // See docs/plans/fix-quran-page-font-loading.md.
  const pageFontFamily = edition.fontFamily(page);
  const fontSpec = `1px "${pageFontFamily}"`;

  // QCF V2 and the QCF V4 tajweed font are the same glyph family — tajweed is
  // that font with baked-in colour layers — so both are drawn wider per em than
  // QCF V1 (measured line-width/font-size ratio ~15.6 vs V1's ~14.2) and need
  // the same compact sizing: font-size scaled down + line-gap compensated so 15
  // lines still fill the page height. `.fq-mushaf-v2` carries those rules;
  // `.fq-tajweed` is kept separately for the colour-palette selectors only.
  const compactMetrics =
    edition.usesColorGlyphs || edition.id === QCF_V2_MUSHAF_ID;
  // `fontReady` is authoritative via isPageFontLoaded(): true ONLY when this
  // page's font is currently registered, loaded and paint-ready. This is load-bearing for the
  // persistent pager (ADR 0028): FontFaceInjector keeps @font-face rules only for
  // the current window, so a page's font rule is removed when it leaves the window
  // and re-injected (re-downloaded) when it returns. A module-level "already loaded"
  // Set goes stale here — it reports ready while the re-injected font is still
  // downloading, so font-display:block renders the text invisible with NO skeleton:
  // a blank page. Reading the live face reports the true state, so the skeleton shows until the
  // glyphs can actually paint.
  //
  // The lazy initializer reads live font state directly ONLY once
  // hasHydrated is true — on the very first (SSR/hydration) render it still
  // starts false, matching the server, so there is no Suspense mismatch. Every
  // later mount (a swipe/jump/far-neighbor panel created post-hydration) is a
  // pure client insertion, so checking live is safe and eliminates the
  // guaranteed one-paint flash a hardcoded `false` used to cause even when the
  // font was already loaded (Issue #373). The effect below still drives the
  // genuinely-loading and re-eviction cases — this only shortcuts the common
  // already-ready case.
  //
  // Readiness is isPageFontLoaded(), not a bare check(): check() also returns
  // true when no face for the family is registered at all, which painted
  // evicted/not-yet-registered pages in the fallback font with no skeleton
  // (#833). A missing face re-syncs on loadingdone once the window registers
  // it; an errored one stays on the skeleton until it is re-created.
  const [fontReady, setFontReady] = useState(() =>
    hasHydrated ? isPageFontLoaded(page, edition) : false,
  );
  useEffect(() => {
    hasHydrated = true;
  }, []);
  useEffect(() => {
    let cancelled = false;
    const sync = () => {
      if (!cancelled) setFontReady(isPageFontLoaded(page, edition));
    };
    sync();
    if (!isPageFontLoaded(page, edition)) {
      document.fonts.load(fontSpec).then(sync).catch(() => {});
    }
    document.fonts.addEventListener("loadingdone", sync);
    document.fonts.addEventListener("loadingerror", sync);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener("loadingdone", sync);
      document.fonts.removeEventListener("loadingerror", sync);
    };
  }, [fontSpec, page, edition]);

  // One shimmer covers BOTH waits. Before ADR 0034 the overlay tracked the font
  // alone, so a page whose JSON had not arrived rendered an empty card — and if
  // its font happened to be ready, an empty card with no shimmer either. Content
  // and font resolve independently, so the loading state has to answer to both or
  // it leaves a hole whenever the faster one wins.
  const showSkeleton = !fontReady || !hasContent;

  // Shared selection logic for both click (non-overlay) and long-press (overlay).
  // Stable across marks re-renders (lines only changes on page navigation).
  const selectWord = useCallback(
    (word: WordWithVerse) => {
      const allWords = Object.values(lines).flat();
      const displayWords = allWords
        .filter(
          (w) => w.verse_key === word.verse_key && w.char_type_name === "word",
        )
        .map((w) => w.qpc_uthmani_hafs);
      const displayText =
        displayWords.length > VERSE_SNIPPET_WORD_LIMIT
          ? `${displayWords.slice(0, VERSE_SNIPPET_WORD_LIMIT).join(" ")} ...`
          : displayWords.join(" ");

      if (word.char_type_name === "word") {
        setSelectedForMark(word);
        setVerseDisplayText(displayText);
      } else if (word.char_type_name === "end") {
        setSelectedForMark(word.verse);
        setVerseDisplayText(displayText);
      }
    },
    [lines],
  );

  // Prevent click from bubbling to the ReaderPager strip's overlay-toggle handler.
  const wordClicked = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, word: WordWithVerse) => {
      e.stopPropagation();
      selectWord(word);
    },
    [selectWord],
  );

  // Long-press handler for overlay mode (mobile + tablet): no stopPropagation —
  // e.preventDefault() on touchend in QuranWord suppresses the synthetic click.
  const wordLongPressed = useCallback(
    (word: WordWithVerse) => selectWord(word),
    [selectWord],
  );

  const closeMarkModal = () => {
    setSelectedForMark(null);
  };



  const getCurrentMarkMeta = (markFor: WordWithVerse | VerseForMark) => {
    const markedId = "location" in markFor ? markFor.location : markFor.verse_key;
    return getMarkMeta(marks?.[markedId]);
  };

  const hizbDefaults: Record<string, string> = {
    hizb: "الحزب",
    "hizb-quarter": "ربع الحزب",
    "hizb-half": "نصف الحزب",
    "hizb-three-quarters": "ثلاثة أرباع الحزب",
  };
  // juz and the surah glyph fall back to a reserved cell rather than empty text:
  // both are tall enough to drive the header row's height (the glyph at its CSS
  // font-size, juz at 10px x the inherited 1.5 line-height), so an empty one
  // would shrink the header and shift the text block below it. hizb needs no
  // fallback — it is already legitimately empty on pages with no hizb position,
  // so the row height never depends on it.
  const surahGlyph = pageMetadata
    ? `${pageMetadata.chapter.chapter_number}`.padStart(3, "0")
    : RESERVED_CELL;
  const juz = pageMetadata
    ? `${t("juz", "الجزء")} ${toLocaleNumeral(pageMetadata.juz_number, locale)}`
    : RESERVED_CELL;
  const hizb = pageMetadata?.hizb_position
    ? `${t(pageMetadata.hizb_position, hizbDefaults[pageMetadata.hizb_position])} ${toLocaleNumeral(pageMetadata.hizb_number, locale)}`
    : null;

  // `lines` already arrives grouped by the ACTIVE edition's own line numbers —
  // composed from that edition's page assignment too (ADR 0033). There is no
  // client-side re-grouping: mixing one edition's page composition with another's
  // line numbers is exactly the defect this replaced, and it fails silently
  // because each page's font has its own local glyph codepoint space.
  //
  // lineKeys must be sorted numerically; Object.keys() order is not guaranteed.
  const lineKeys = Object.keys(lines).sort((a, b) => Number(a) - Number(b));

  type RenderItem =
    | { type: "words"; slot: number; lineKey: string; suppressSurahId?: number }
    | { type: "surahBanner"; slot: number; surahId: number }
    | { type: "bismillah"; slot: number }
    | { type: "blank"; slot: number };

  let renderItems: RenderItem[];

  if (page <= 2 && lineKeys.length > 0) {
    // Fixed 15-slot template — NOT gap-derived (Addendum 10, Trello #135,
    // supersedes the "no special-casing" claim for these two pages in
    // DECISIONS.md). Banner always at slot 4, bismillah always at slot 6 when
    // the surah has one (page 1's Bismillah is verse 1:1 text, already the
    // first content line — no separate slot), content re-sequenced to start
    // right after, blank real 1em slots filling the rest. Fixed regardless of
    // the real `line_number` gap size (8 on page 1, 9 on page 2) — both pages'
    // content-line counts happen to fit this same template.
    const firstSurahId = Number(lines[lineKeys[0]][0].location.split(":")[0]);
    const hasBismillah = !CHAPTERS_WITHOUT_BISMILLAH.includes(String(firstSurahId));
    const contentStartSlot = hasBismillah ? 7 : 6;
    renderItems = [
      { type: "blank", slot: 1 },
      { type: "blank", slot: 2 },
      { type: "blank", slot: 3 },
      { type: "surahBanner", slot: 4, surahId: firstSurahId },
      { type: "blank", slot: 5 },
      ...(hasBismillah ? [{ type: "bismillah" as const, slot: 6 }] : []),
      ...lineKeys.map((k, i) => ({
        type: "words" as const,
        slot: contentStartSlot + i,
        lineKey: k,
        ...(i === 0 ? { suppressSurahId: firstSurahId } : {}),
      })),
    ];
    for (let slot = contentStartSlot + lineKeys.length; slot <= 15; slot++) {
      renderItems.push({ type: "blank", slot });
    }
  } else {
    // Find consecutive runs of slot numbers (1–15) absent from lineKeys — each
    // run is a banner/bismillah group in the printed mushaf layout.
    const occupiedSet = new Set(lineKeys.map(Number));
    const missing = Array.from({ length: 15 }, (_, i) => i + 1).filter(
      (n) => !occupiedSet.has(n),
    );
    const gapGroups: Array<{ start: number; end: number; size: number }> = [];
    for (const slot of missing) {
      const last = gapGroups[gapGroups.length - 1];
      if (last && last.end === slot - 1) {
        last.end = slot;
        last.size++;
      } else {
        gapGroups.push({ start: slot, end: slot, size: 1 });
      }
    }

    renderItems = lineKeys.map((k) => ({
      type: "words" as const,
      slot: Number(k),
      lineKey: k,
    }));

    for (const gap of gapGroups) {
      const lineAfterKey = lineKeys.find((k) => Number(k) > gap.end);
      const lineBeforeKey = [...lineKeys]
        .reverse()
        .find((k) => Number(k) < gap.start);

      if (lineAfterKey) {
        const firstWord = lines[lineAfterKey][0];
        const [surahIdStr, verseNumStr, wordNumStr] = firstWord.location.split(":");
        if (verseNumStr === "1" && wordNumStr === "1") {
          const surahId = Number(surahIdStr);
          const hasBismillah = !CHAPTERS_WITHOUT_BISMILLAH.includes(surahIdStr);
          if (gap.size >= 2 || !hasBismillah) {
            renderItems.push({ type: "surahBanner", slot: gap.start, surahId });
          }
          if (hasBismillah) {
            renderItems.push({
              type: "bismillah",
              slot: gap.size >= 2 ? gap.start + 1 : gap.start,
            });
          }
          const wordItem = renderItems.find(
            (item) => item.type === "words" && item.lineKey === lineAfterKey,
          );
          if (wordItem && wordItem.type === "words") {
            wordItem.suppressSurahId = surahId;
          }
        }
      } else if (lineBeforeKey) {
        const wordsOnLine = lines[lineBeforeKey];
        const lastWord = wordsOnLine[wordsOnLine.length - 1];
        const [surahIdStr, verseNumStr] = lastWord.verse_key.split(":");
        const surahId = Number(surahIdStr);
        const versesCount = lastWord.verse.chapter.verses_count;
        if (Number(verseNumStr) === versesCount && surahId < 114) {
          renderItems.push({ type: "surahBanner", slot: gap.start, surahId: surahId + 1 });
        }
      }
    }
  }

  renderItems.sort((a, b) => a.slot - b.slot);

  return (
    <>
      <Suspense fallback={null}>
        <MarkWordRestorer
          hasContent={hasContent}
          lines={lines}
          selectWord={selectWord}
        />
      </Suspense>
      {selectedForMark ? (
        (() => {
          const markMeta = getCurrentMarkMeta(
            selectedForMark as WordWithVerse | VerseForMark,
          );
          return (
            <MarkModal
              isOpen={true}
              close={closeMarkModal}
              markFor={selectedForMark as WordWithVerse | VerseForMark}
              verseDisplayText={verseDisplayText}
              currentCategory={markMeta?.category}
              currentComment={markMeta?.comment ?? undefined}
              authorName={markMeta && !markMeta.isOwn ? markMeta.authorName : null}
              grantId={grantId}
              readOnly={readOnly}
            />
          );
        })()
      ) : null}
      <div className="fq-full-safha flex justify-center w-full md:w-auto md:h-full">
        <div
          // No height utility below `md`: the card is a stretched flex item of
          // `.fq-full-safha`, whose height chains up to the ICB-anchored reader
          // wrapper (ADR 0044). This used to carry an arbitrary height utility of
          // calc(100dvh - 5.5rem) — a viewport unit that goes stale across the
          // installed PWA's fullscreen transition. Deliberately spelled out rather
          // than written as a class token: Tailwind's extractor scans comments too,
          // so quoting the original token here re-emitted the unused utility into
          // the production bundle.
          className={`relative w-full md:w-auto md:h-full ${compensateStackGap ? (stackPeekSide === "right" ? "fq-compensate-r" : "fq-compensate-l") : ""}`}
        >
          {/* Stacked paper layers are hidden below lg (<1024px) and paint behind the active
              card at lg+ (tablet landscape and desktop). 3 tonal leaves staggered by 3px × 2px
              each (9px × 6px total) peek toward stackPeekSide (the outer edge) to form a slim
              open-book edge. Below 1024px, cards use the in-card ::after stack cue instead so
              neighbor panels in the 100vw pager strip cannot bleed across the seam. */}
          {STACK_LAYERS.map((layer, index) => (
            <div
              key={index}
              className={`${STACK_LAYER_BASE} ${layer.tone} ${layer.y} ${stackPeekSide === "right" ? layer.right : layer.left}`}
            />
          ))}
          {/* On desktop the card width and word ink share --fq-card-word. That keeps
              a 26/28/30px preference proportional rather than shrinking the text
              inside an old, oversized card. Tablet/mobile rules own their widths. */}
          <div
            className={`fq-safha-card relative rounded-none overflow-hidden w-full h-full ${isTablet ? "bg-card" : "md:bg-card md:shadow-[0_2px_8px_rgba(0,0,0,0.06),0_16px_48px_-16px_rgba(0,0,0,0.14)] md:w-auto md:h-full"}`}
            style={{ "--fq-desktop-word": `${DESKTOP_QURAN_FONT_SIZES[desktopQuranFontSize]}px` } as React.CSSProperties}
          >
            {/* All desktop metrics derive from this same resolved word size. */}
            <div
              className={`fq-content relative z-0 py-1 flex flex-col h-full ${isTablet ? "" : "md:px-7 md:pt-2 md:pb-1"}`}
            >
              {/* Header: 3-column — juz | ◆ surah ◆ | hizb */}
              <div
                dir="rtl"
                className="fq-safha-header shrink-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-cols-3 items-center pt-1 pb-3 px-6"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {grantId ? (
                    <ViewingChip ownerName={viewingOwnerName} />
                  ) : null}
                  <span className="fq-safha-meta min-w-0 truncate text-[10px] font-bold tracking-normal md:tracking-widest text-muted-foreground">
                    {juz}
                  </span>
                </span>
                <div className="flex items-center justify-center gap-1.5">
                  <span className="fq-ornament inline-block rotate-45 text-[6px] text-primary">◆</span>
                  <span
                    className="fq-safha-surah-glyph"
                    translate="no"
                    style={{ fontFamily: "var(--surah-names)", lineHeight: 1 }}
                  >
                    {surahGlyph}
                  </span>
                  <span className="fq-ornament inline-block rotate-45 text-[6px] text-primary">◆</span>
                </div>
                <span className="fq-safha-meta whitespace-nowrap text-[10px] font-bold tracking-normal md:tracking-widest text-muted-foreground text-end">{hizb ?? ""}</span>
              </div>
              {/* Quran text */}
              {/* visibility:hidden keeps the real text in the DOM (preserving the
                  intrinsic width AND height the md:w-auto, content-sized card is
                  built on — ADR 0013 Addendum 2) while the skeleton overlay covers
                  it. The overlay uses visibility:visible to escape the parent's
                  hidden state — CSS visibility is overridable on children. Nothing
                  is hidden when there is no text yet; the bars below are then the
                  card's only content and must stay visible. */}
              <div
                className={`fq-quran-safha relative md:flex md:flex-col md:items-center ${edition.usesColorGlyphs ? "fq-tajweed " : ""}${compactMetrics ? "fq-mushaf-v2" : ""}`}
                style={{
                  fontFamily: pageFontFamily,
                  ...(hasContent && !fontReady ? { visibility: "hidden" as const } : {}),
                }}
              >
                {/* Two shapes, one look. With content mounted the bars overlay it,
                    absolutely positioned so they add no height of their own. With
                    NO content they ARE the content: rendered in flow as direct
                    children, they inherit this element's real flex distribution,
                    --fq-line-gap and padding, so 15 bars of 1em reproduce the
                    loaded page's height exactly (measured: identical to the px).
                    An overlay here instead would contribute zero height and, on the
                    content-sized desktop spread, collapse the whole card to its
                    header and footer — which is what shipped and had to be fixed. */}
                {/* Layered over the skeleton bars rather than replacing them —
                    the bars are what gives this no-content state its correct
                    height (see the comment above); this only adds a message on
                    top, same technique as the fontReady overlay. */}
                {!hasContent && unavailableOffline && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center px-4">
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground text-center">
                      <WifiOff className="size-3.5 shrink-0" strokeWidth={1.8} />
                      {t(
                        "offline.notAvailableOffline",
                        "This page hasn't been downloaded yet — connect to the internet to read it.",
                      )}
                    </p>
                  </div>
                )}
                {showSkeleton &&
                  (hasContent ? (
                    <div
                      className={`absolute inset-0 flex flex-col fq-skeleton-lines justify-between ${compactMetrics ? "pt-[1em] md:pt-[0.5em]" : "pt-[0.5em]"} pb-[0.5em]`}
                      style={{ visibility: "visible" }}
                    >
                      {SKELETON_BARS.map((i) => (
                        <div key={i} className="h-[1em] w-full rounded-sm bg-muted/60 animate-pulse" />
                      ))}
                    </div>
                  ) : (
                    SKELETON_BARS.map((i) => (
                      <div
                        key={i}
                        className="h-[1em] shrink-0 rounded-sm bg-muted/60 animate-pulse"
                        // Width in em, NOT w-full. These bars are the card's only
                        // content while the JSON is in flight, and the card is
                        // shrink-to-fit (md:w-auto) — a percentage width does not
                        // contribute to intrinsic sizing, so the card resolved
                        // against available space instead (measured 785px against a
                        // real 523px, correcting a frame later, and publishing that
                        // over-wide value into --fq-spread-width, which is what made
                        // the recitation bar jump). A real mushaf line is
                        // QURAN_LINE_WIDTH_RATIO em wide by construction, so this
                        // reproduces it exactly. max-width keeps mobile honest, where
                        // the font can hit its 28px cap before the line fills the
                        // viewport. Inline style, not a Tailwind arbitrary value: the
                        // ratio is a JS constant and a dynamic class would need a
                        // literal safelist entry to exist at all (ADR 0005).
                        style={{ width: `${QURAN_LINE_WIDTH_RATIO}em`, maxWidth: "100%" }}
                      />
                    ))
                  ))}
                <Suspense fallback={null}>
                  {renderItems.map((item) => {
                    if (item.type === "surahBanner") {
                      return (
                        <SurahBannerLine
                          key={`banner-${item.slot}`}
                          surahId={item.surahId}
                          fontReady={fontReady}
                        />
                      );
                    }
                    if (item.type === "bismillah") {
                      return <BismillahLine key={`bismillah-${item.slot}`} />;
                    }
                    if (item.type === "blank") {
                      return <BlankLine key={`blank-${item.slot}`} />;
                    }
                    return (
                      <QuranLine
                        key={item.lineKey}
                        onWordClicked={wordClicked}
                        onWordLongPressed={wordLongPressed}
                        isOverlayMode={isTouchOverlay}
                        words={lines[item.lineKey]}
                        marks={marks ?? {}}
                        suppressInlineHeaderForSurahId={item.suppressSurahId}
                      />
                    );
                  })}
                </Suspense>
              </div>
              {/* Footer */}
              <div
                dir="ltr"
                className={`fq-safha-footer shrink-0 flex items-center pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] md:pb-0 text-muted-foreground text-xs ${
                  compensateStackGap
                    ? stackPeekSide === "right"
                      ? "justify-end pr-4 md:justify-center md:pr-0"
                      : "justify-start pl-4 md:justify-center md:pl-0"
                    : "justify-center"
                }`}
              >
                {/* Mobile reader: open-book indicator on the outer edge */}
                {compensateStackGap ? (
                  <div className="md:hidden flex items-center">
                    <BookSafhaNumber
                      pageNumber={toLocaleNumeral(page, locale)}
                      side={stackPeekSide}
                    />
                  </div>
                ) : null}

                {/* Desktop/Tablet (and standalone cards): centered diamonds */}
                <div
                  className={`items-center justify-center gap-2 ${
                    compensateStackGap ? "hidden md:flex" : "flex"
                  }`}
                >
                  <span className="fq-ornament text-primary opacity-70 text-[10px]">◆</span>
                  <span>{toLocaleNumeral(page, locale)}</span>
                  <span className="fq-ornament text-primary opacity-70 text-[10px]">◆</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
