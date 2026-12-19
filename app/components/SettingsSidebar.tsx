"use client";

import { useEffect } from "react";
import { LanguageToggle } from "@components/LanguageToggle";
import { DesktopQuranFontSizeControls } from "@components/DesktopQuranFontSizeControls";
import { ThemeToggle } from "@components/ThemeToggle";
import { getLanguageDirection } from "../utils/i18n";
import { useLocale } from "next-intl";
import { Settings } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { OfflineRecitationSection } from "@components/offline/OfflineRecitationSection";
import { OfflineTafsirSection } from "@components/offline/OfflineTafsirSection";
import { OfflineMemorizationSection } from "@components/offline/OfflineMemorizationSection";
import { MushafLayoutSection } from "@components/mushaf/MushafLayoutSection";
import { useIsTablet } from "@hooks/use-is-tablet";
import { QuranSafhaViewToggle } from "@components/QuranSafhaViewToggle";
import { EnablePushToggle } from "@components/notifications/EnablePushToggle";
import { AutoWriteSettingSection } from "@components/plans/AutoWriteSettingSection";
import { SettingsSection } from "@components/settings/SettingsSection";
import { useIsMobile } from "@hooks/use-is-mobile";
import { useKeepScreenAwake } from "@contexts/KeepScreenAwakeContext";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useCloseOnBackGesture } from "@/app/hooks/use-close-on-back-gesture";
import { syncShellTheme } from "@/app/utils/platform";

type Props = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export const SettingsSidebar = ({ open, onOpenChange }: Props = {}) => {
  const locale = useLocale();
  const t = useTranslations();
  const isRTL = getLanguageDirection(locale) === "rtl";
  const isTablet = useIsTablet();
  const isMobile = useIsMobile();
  const { enabled: keepScreenAwake, setEnabled: setKeepScreenAwake } =
    useKeepScreenAwake();

  const controlled = onOpenChange !== undefined;
  useCloseOnBackGesture(open ?? false, () => onOpenChange?.(false));

  useEffect(() => {
    if (open) {
      syncShellTheme(undefined, "chrome");
    }
  }, [open]);

  const hasDeviceSettings = true;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {!controlled && (
        <SheetTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("settings", "Settings")}
            className={isRTL ? "mr-4" : "ml-4"}
          >
            <Settings className="size-5" />
          </Button>
        </SheetTrigger>
      )}
      <SheetContent
        side={isRTL ? "left" : "right"}
        dir={getLanguageDirection(locale)}
        closeLabel={t("common.close", "Close")}
        className="w-full sm:max-w-[408px] sm:rounded-s-[24px] gap-0 p-0 flex flex-col overflow-hidden"
      >
        <SheetHeader className="relative shrink-0 px-12 pb-3.5 pt-[max(1rem,calc(0.75rem+env(safe-area-inset-top,0px)))] border-b fq-chrome-divider text-center">
          <SheetTitle className="text-[15px] font-semibold leading-snug text-foreground">
            {t("settings", "Settings")}
          </SheetTitle>
          <SheetDescription className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {t(
              "settingsDescription",
              "Adjust language, font size, appearance, and offline access.",
            )}
          </SheetDescription>
        </SheetHeader>

        {/* Grouped sections with identity overlines and hairline rows — matching
            the Reader Lab's structure. Three cohesive categories: Reading,
            Appearance, and Device & Recitation. */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto fq-scroll-nice px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <SettingsSection
            title={t("settingsSectionReading", "Reading")}
          >
            <LanguageToggle />

            {!isTablet && (
              <div className="hidden lg:block">
                <DesktopQuranFontSizeControls />
              </div>
            )}

            {!isTablet && (
              <div className="hidden lg:block">
                <QuranSafhaViewToggle />
              </div>
            )}

            <MushafLayoutSection />
          </SettingsSection>

          <SettingsSection
            title={t("appearance", "Appearance")}
            className="p-0"
          >
            <ThemeToggle />
          </SettingsSection>

          {hasDeviceSettings && (
            <SettingsSection
              title={t("settingsSectionDevice", "Device & Recitation")}
            >
              {(isMobile || isTablet) && (
                <div className="fq-section-row">
                  <label
                    htmlFor="keep-screen-awake-switch"
                    className="cursor-pointer flex-1 min-w-0"
                  >
                    <span className="text-[13px] font-medium text-foreground leading-tight">
                      {t("keepScreenAwakeLabel", "Keep screen awake")}
                    </span>
                    <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                      {t(
                        "keepScreenAwakeDescription",
                        "Prevent your device screen from sleeping while the app is open",
                      )}
                    </p>
                  </label>
                  <Switch
                    id="keep-screen-awake-switch"
                    checked={keepScreenAwake}
                    onCheckedChange={setKeepScreenAwake}
                  />
                </div>
              )}

              <EnablePushToggle />
              <AutoWriteSettingSection />
              <OfflineRecitationSection />
              <OfflineTafsirSection />
              <OfflineMemorizationSection />
            </SettingsSection>
          )}

          {/* Closes the inventory with the terminal identity mark */}
          <div className="flex justify-center pt-2">
            <span className="fq-rule-mark !inline-block" aria-hidden="true" />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};
