"use client";

import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { Maximize2, Minimize2, PanelLeftOpen, ChevronDown, Settings, LayoutGrid } from "lucide-react";
import { Link } from "@/i18n/routing";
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
import { extractGrantIdFromPathname } from "@/app/hooks/use-reader-base-path";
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
  const pathname = usePathname();
  const isOnPagesRoute = useIsReaderRoute();
  const grantId = extractGrantIdFromPathname(pathname);
  const isGrantWorkspaceRoute = Boolean(grantId);
  const showContinueReading = !isOnPagesRoute && !isGrantWorkspaceRoute;
  const showWorkspaceChip = isGrantWorkspaceRoute && isOnPagesRoute && grantId !== null;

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
        // fq-chrome-bar: opaque Material tonal surface seamless with OS status
        // bar & safe-area (ADR 0083). Keeps relative z-10 in non-overlay mode.
        "fq-chrome-bar relative z-10 text-foreground",
        isOnPagesRoute && "fq-nav-overlay-page",
        isOnPagesRoute && overlayVisible && "fq-nav-visible",
      )}
      style={{
        paddingTop: "env(safe-area-inset-top, 0px)",
        paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
        paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
      }}
    >
      <div className="relative h-12 md:h-14 flex items-center gap-0.5 md:gap-1.5">
        <FurqanLogo className="order-1 shrink-0" />
        {isOnPagesRoute && (
          <div className="fq-nav-center-spacer order-3 flex-1 min-w-0" aria-hidden="true" />
        )}
        {isOnPagesRoute && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            className={cn(
              "fq-focus-ring order-4 min-w-0 max-w-full overflow-hidden shrink md:shrink-0 flex items-center justify-center min-h-10 px-2.5 py-1 rounded-xl bg-transparent cursor-pointer transition-[color,background-color,transform] duration-150 active:scale-[0.96] active:bg-[hsl(var(--chrome-tonal))] motion-reduce:transition-none motion-reduce:active:scale-100 group",
              open && "bg-[hsl(var(--chrome-tonal))]",
            )}
          >
            {currentSurah ? (
              <span className="fq-surah-trigger-stack min-w-0">
                <span className="flex items-center gap-1 min-w-0">
                  {isRTL ? (
                    <span
                      className="font-surahnames text-[18px] md:text-[22px] leading-none whitespace-nowrap text-foreground shrink-0"
                      translate="no"
                    >
                      {String(currentSurah.id).padStart(3, "0")}
                    </span>
                  ) : (
                    <span className="text-xs md:text-sm font-medium leading-tight truncate text-foreground min-w-0">
                      {currentSurah.name_simple}
                    </span>
                  )}
                  <ChevronDown
                    className={cn(
                      "fq-surah-chevron-compact size-3 shrink-0 text-[hsl(var(--control-inert))] transition-transform duration-200 motion-reduce:transition-none",
                      open && "rotate-180",
                    )}
                    strokeWidth={2}
                  />
                </span>
                {currentJuzHizb && (
                  <>
                    <span
                      className="fq-surah-trigger-sep h-3.5 w-px bg-[hsl(var(--chrome-hairline))] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="flex items-center gap-1 text-[11px] md:text-xs leading-tight font-normal text-[hsl(var(--control-inert))] whitespace-nowrap shrink-0">
                      {t("juz", "Juz")} {toLocaleNumeral(currentJuzHizb.juz, locale)}
                      <span className="hidden min-[360px]:inline opacity-60" aria-hidden="true">·</span>
                      <span className="hidden min-[360px]:inline">
                        {t("hizb", "Hizb")} {toLocaleNumeral(currentJuzHizb.hizb, locale)}
                      </span>
                    </span>
                  </>
                )}
                <ChevronDown
                  className={cn(
                    "fq-surah-chevron-desktop hidden size-3 shrink-0 text-[hsl(var(--control-inert))] transition-transform duration-200 motion-reduce:transition-none",
                    open && "rotate-180",
                  )}
                  strokeWidth={2}
                />
              </span>
            ) : (
              <PanelLeftOpen className={cn("size-[19px]", isRTL && "rotate-180")} strokeWidth={1.75} />
            )}
          </button>
        )}
        {showContinueReading && (
          <ContinueReadingLink
            className={cn(
              isOnPagesRoute ? "order-5 hidden md:flex" : "order-2",
              "shrink-0",
            )}
          />
        )}
        {showWorkspaceChip && (
          <Link
            href={`/mushaf/${grantId}`}
            aria-label={t("mushaf.workspace.backToWorkspace", "Workspace")}
            className="fq-chrome-btn-live fq-focus-ring order-5 flex-none flex items-center justify-center rounded-full size-10 md:w-auto md:h-9 md:gap-1.5 md:px-3 text-xs font-medium"
          >
            <LayoutGrid className="size-[18px] md:size-3.5 shrink-0" strokeWidth={1.75} />
            <span className="hidden md:inline">
              {t("mushaf.workspace.backToWorkspace", "Workspace")}
            </span>
          </Link>
        )}
        <div className="order-5 flex-1 min-w-0" aria-hidden="true" />

        {/* Integrated search trigger: sits on start alongside FurqanLogo on
            <1367px reader routes (symmetric with Settings + UserMenu), and
            rejoins the trailing utilities cluster on desktop and non-reader routes. */}
        <div
          className={cn(
            "fq-chrome-well flex items-center gap-0.5 md:gap-1 shrink-0",
            isOnPagesRoute ? "fq-nav-search-reader" : "order-6",
          )}
        >
          <SearchBar />
        </div>

        {isDesktopUp && fullscreenEnabled && (
          <button
            type="button"
            className="fq-chrome-btn fq-focus-ring hidden md:flex size-9 order-7"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? "Exit focus mode" : "Enter focus mode"}
            aria-pressed={isFullscreen}
          >
            {isFullscreen ? (
              <Minimize2 className="size-[18px]" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="size-[18px]" strokeWidth={1.75} />
            )}
          </button>
        )}

        <button
          type="button"
          data-testid="nav-settings-button"
          onClick={() => openSettings()}
          aria-label={t("settings", "Settings")}
          className="fq-chrome-btn-live fq-focus-ring flex size-10 md:size-9 order-8 shrink-0"
        >
          <Settings className="size-[19px] md:size-[18px]" strokeWidth={1.75} />
        </button>

        <div className="order-9 shrink-0">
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
