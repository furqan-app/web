"use client";

import { useRef, useState } from "react";
import { useLocale } from "next-intl";
import { Maximize2, Minimize2, PanelLeftOpen, ChevronDown, Settings } from "lucide-react";
import { SearchBar } from "@components/search/SearchBar";
import { RecitationReturnStrip } from "@components/recitation/RecitationReturnStrip";
import { ContinueReadingLink } from "./ContinueReadingLink";

import { UserMenu } from "./UserMenu";
import { SettingsSidebar } from "../SettingsSidebar";
import { FurqanLogo } from "./FurqanLogo";
import { useNavOverlay } from "@/app/contexts/NavOverlayContext";
import { useSidebar } from "@/app/contexts/SidebarContext";
import { useSettingsSidebar } from "@/app/contexts/SettingsSidebarContext";
import { useIsDesktopUp } from "@/app/hooks/use-is-desktop-up";
import { useIsReaderRoute } from "@/app/hooks/use-is-reader-route";
import { useIsomorphicLayoutEffect } from "@/app/hooks/use-isomorphic-layout-effect";
import { getLanguageDirection, toLocaleNumeral } from "@/app/utils/i18n";
import useTranslations from "@hooks/use-translations";
import { cn } from "@/lib/utils";

export const Nav = () => {
  const t = useTranslations();
  const { overlayVisible } = useNavOverlay();
  const isDesktopUp = useIsDesktopUp();
  const { open, setOpen, currentSurah, currentJuzHizb } = useSidebar();
  const { open: settingsOpen, setOpen: setSettingsOpen, openSettings } = useSettingsSidebar();
  const locale = useLocale();
  const isRTL = getLanguageDirection(locale) === "rtl";
  const isOnPagesRoute = useIsReaderRoute();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenEnabled, setFullscreenEnabled] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useIsomorphicLayoutEffect(() => {
    setFullscreenEnabled(!!document.fullscreenEnabled);
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    if (!isDesktopUp) {
      root.style.removeProperty("--fq-desktop-chrome-top");
      return;
    }
    const nav = navRef.current;
    if (!nav) return;

    const syncDesktopChromeTop = () => {
      const bottom = Math.round(nav.getBoundingClientRect().bottom + window.scrollY);
      if (bottom > 0) {
        root.style.setProperty("--fq-desktop-chrome-top", `${bottom}px`);
      }
    };

    syncDesktopChromeTop();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncDesktopChromeTop) : null;
    ro?.observe(nav);

    const parent = nav.parentElement;
    const mo =
      parent && typeof MutationObserver !== "undefined"
        ? new MutationObserver(syncDesktopChromeTop)
        : null;
    if (parent && mo) {
      mo.observe(parent, { childList: true });
    }

    window.addEventListener("resize", syncDesktopChromeTop);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener("resize", syncDesktopChromeTop);
      root.style.removeProperty("--fq-desktop-chrome-top");
    };
  }, [isDesktopUp]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen();
    }
  };

  return (
    <nav
      ref={navRef}
      className={cn(
        // fq-chrome-bar: opaque face, rim and cast from one rule in every
        // theme. Replaces `bg-background/75 backdrop-blur-md` plus a hardcoded
        // rgba shadow — glass over a (7,15,23) desk is a hole, not a bar.
        "fq-chrome-bar relative z-10 text-foreground px-4",
        isOnPagesRoute && "fq-nav-overlay-page",
        isOnPagesRoute && overlayVisible && "fq-nav-visible",
      )}
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <div className="relative h-11 md:h-14 flex items-center gap-2">
        <FurqanLogo className="order-1 shrink-0" />
        <span className="hidden md:block h-4 w-px bg-border shrink-0 order-2 mx-1" aria-hidden="true" />
        {isOnPagesRoute && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            className="fq-focus-ring order-2 shrink-0 flex items-center justify-center gap-1.5 h-8 px-3 rounded-full bg-[var(--nav-tab-bg)] border border-border/70 shadow-sm md:border-transparent md:shadow-none md:absolute md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:z-10 md:h-auto md:max-w-none md:gap-3 md:px-0 md:py-0 md:bg-transparent cursor-pointer transition-transform active:scale-[0.97] group"
          >
            {currentSurah ? (
              <>
                {/* Mobile: sleek single-line calligraphic pill */}
                <span className="md:hidden flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-medium text-muted-foreground shrink-0">
                    {toLocaleNumeral(currentSurah.id, locale)}
                  </span>
                  {isRTL ? (
                    <span
                      className="font-surahnames text-[19px] leading-none whitespace-nowrap text-foreground"
                      translate="no"
                    >
                      {String(currentSurah.id).padStart(3, "0")}
                    </span>
                  ) : (
                    <span className="text-xs font-semibold truncate leading-none text-foreground">
                      {currentSurah.name_simple}
                    </span>
                  )}
                  <ChevronDown
                    className={cn(
                      "size-3 shrink-0 text-muted-foreground group-hover:text-foreground transition-transform duration-200",
                      open && "rotate-180",
                    )}
                    strokeWidth={2}
                  />
                </span>
                {/* Desktop: drawn green ornaments flanking the translucent surah capsule */}
                <span className="hidden md:flex md:items-center md:gap-3">
                  <span className="fq-nav-ornament" aria-hidden="true" />
                  <span className="flex flex-col items-center justify-center px-8 py-2 rounded-full bg-[var(--nav-tab-bg)] border border-border/70 group-hover:bg-muted/70 group-hover:border-border transition-all duration-150 shadow-sm">
                    <span className="flex items-center gap-1.5">
                      {isRTL ? (
                        <span
                          className="font-surahnames text-[22px] leading-none whitespace-nowrap text-foreground"
                          translate="no"
                        >
                          {String(currentSurah.id).padStart(3, "0")}
                        </span>
                      ) : (
                        <span className="text-[15px] font-semibold leading-none whitespace-nowrap text-foreground">
                          {currentSurah.name_simple}
                        </span>
                      )}
                      <ChevronDown
                        className={cn(
                          "size-3 shrink-0 text-muted-foreground group-hover:text-foreground transition-transform duration-200",
                          open && "rotate-180",
                        )}
                        strokeWidth={2}
                      />
                    </span>
                    {currentJuzHizb && (
                      <span className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground tracking-[0.06em] whitespace-nowrap">
                        {t("juz", "Juz")} {toLocaleNumeral(currentJuzHizb.juz, locale)}
                        {/* Identity, not state: juz/hizb is the page's own
                            metadata — where you are — so the separator takes
                            the warm accent. */}
                        <span className="text-primary" aria-hidden="true">•</span>
                        {t("hizb", "Hizb")} {toLocaleNumeral(currentJuzHizb.hizb, locale)}
                      </span>
                    )}
                  </span>
                  <span className="fq-nav-ornament fq-nav-ornament--flip" aria-hidden="true" />
                </span>
              </>
            ) : (
              <PanelLeftOpen className={cn("size-4", isRTL && "rotate-180")} strokeWidth={1.8} />
            )}
          </button>
        )}
        <ContinueReadingLink className={cn("order-3 shrink-0", isOnPagesRoute && "hidden md:flex")} />
        <div className="order-5 flex-1 min-w-0" aria-hidden="true" />

        {/* The secondary cluster. Grouped in one recessed well so it reads as a
            single dimmed group rather than three things that each look like
            the main action — the lab's navbar is the reference. Below md the
            well drops its border and fill (fq-chrome-well): its other members
            have already relocated into the account menu, and a lone icon in a
            pill outline is noise. */}
        <div className="fq-well fq-chrome-well order-6 shrink-0">
          <SearchBar />
          {isDesktopUp && fullscreenEnabled && (
            <button
              type="button"
              className="fq-chrome-btn fq-focus-ring hidden md:flex size-7"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? "Exit focus mode" : "Enter focus mode"}
              aria-pressed={isFullscreen}
            >
              {isFullscreen ? (
                <Minimize2 className="size-4" strokeWidth={1.8} />
              ) : (
                <Maximize2 className="size-4" strokeWidth={1.8} />
              )}
            </button>
          )}
        </div>

        <span className="hidden md:block h-4 w-px bg-border shrink-0 order-7 mx-1" aria-hidden="true" />

        {/* The one live control on this surface, outside the well and warmer at
            rest, so which icon actually opens something is legible without
            hovering it. */}
        <button
          type="button"
          data-testid="nav-settings-button"
          onClick={() => openSettings()}
          aria-label={t("settings", "Settings")}
          className="fq-chrome-btn-live fq-focus-ring flex size-7 order-8 shrink-0"
        >
          <Settings className="size-[18px]" strokeWidth={1.8} />
        </button>

        <span className="hidden md:block h-4 w-px bg-border shrink-0 order-9 mx-1" aria-hidden="true" />

        <div className="order-10 shrink-0">
          <UserMenu />
        </div>
      </div>

      {/* A second nav row while a recitation is parked away from the reader.
          Flow child of <nav>: it toggles with the overlay on mobile/tablet and
          pushes content elsewhere — never floats over it (ADR 0050). */}
      <RecitationReturnStrip />

      <SettingsSidebar open={settingsOpen} onOpenChange={setSettingsOpen} />
    </nav>
  );
};
