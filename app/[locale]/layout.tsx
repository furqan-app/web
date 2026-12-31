import { VisitSync } from "@/app/components/visits/VisitSync";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";

import { Nav } from "@components/nav/Nav";
import { QueryProvider } from "@/app/providers/QueryProvider";
import { DesktopQuranFontSizeProvider } from "@/app/contexts/DesktopQuranFontSizeContext";
import { QuranSafhaViewProvider } from "@/app/contexts/QuranSafhaViewContext";
import { QuranMushafProvider } from "@/app/contexts/QuranMushafContext";
import { RecitationProvider } from "@/app/contexts/RecitationContext";
import { MemorizationProvider } from "@/app/contexts/MemorizationContext";
import { SidebarProvider } from "@/app/contexts/SidebarContext";
import { SettingsSidebarProvider } from "@/app/contexts/SettingsSidebarContext";
import { NavOverlayProvider } from "@/app/contexts/NavOverlayContext";
import { ReaderPageProvider } from "@/app/contexts/ReaderPageContext";
import { ReaderNavigationProvider } from "@/app/contexts/ReaderNavigationContext";
import { LastReadPageProvider } from "@/app/contexts/LastReadPageContext";
import { KeepScreenAwakeProvider } from "@/app/contexts/KeepScreenAwakeContext";
import { TafsirProvider } from "@/app/contexts/TafsirContext";
import { RecitationPlayerBar } from "@components/RecitationPlayerBar";
import { RecitationSettingsSheet } from "@components/RecitationSettingsSheet";
import { PlansWidget } from "@components/plans/PlansWidget";
import { LastReadPageSync } from "@components/reader/LastReadPageSync";
import { MarksSync } from "@components/marks/MarksSync";
import { TafsirReaderSync } from "@components/tafsir/TafsirReaderSync";
import { KeepScreenAwakeSync } from "@components/KeepScreenAwakeSync";
import { OfflineSetupGate } from "@components/offline/OfflineSetupGate";
import { OfflineInstallPrompt } from "@components/offline/OfflineInstallPrompt";
import { SwUpdateBanner } from "@components/offline/SwUpdateBanner";
import { NativeAppLinkListener } from "@components/shell/NativeAppLinkListener";
import { NativePushTapListener } from "@components/shell/NativePushTapListener";
import { NativeSignInErrorNotice } from "@components/shell/NativeSignInErrorNotice";
import { NativeBackButtonListener } from "@components/shell/NativeBackButtonListener";
import { NativeShellSync } from "@components/shell/NativeShellSync";
import { getLanguageDirection } from "../utils/i18n";
import { Locale } from "../types/config";
import { DocumentShell, sharedMetadata, sharedViewport } from "@components/DocumentShell";
import SessionProvider from "@/app/providers/SessionProvider";

export const metadata = sharedMetadata;
export const viewport = sharedViewport;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  if (!routing.locales.includes(rawLocale as Locale)) {
    notFound();
  }
  const locale = rawLocale as Locale;

  setRequestLocale(locale);

  const messages = await getMessages();

  return (
    <DocumentShell locale={locale}>
      <div
        dir={getLanguageDirection(locale)}
        className="bg-background antialiased"
      >
      <NextIntlClientProvider messages={messages}>
        <SessionProvider>
          <DesktopQuranFontSizeProvider>
            <QuranMushafProvider>
              <QuranSafhaViewProvider>
                <RecitationProvider>
                  <QueryProvider>
                    <MemorizationProvider>
                      <TafsirProvider>
                      <SidebarProvider>
                        <SettingsSidebarProvider>
                          <NavOverlayProvider>
                            <ReaderPageProvider>
                              <ReaderNavigationProvider>
                                <LastReadPageProvider>
                                  <KeepScreenAwakeProvider>
                                    <SwUpdateBanner />
                                    <Nav />
                                    {children}
                                    <RecitationPlayerBar />
                                    <RecitationSettingsSheet />
                                    <PlansWidget />
                                    <LastReadPageSync />
                                    <MarksSync />
                                    <VisitSync />
                                    <NativeAppLinkListener />
                                    <NativePushTapListener />
                                    <NativeSignInErrorNotice />
                                    <NativeBackButtonListener />
                                    <NativeShellSync />
                                    <TafsirReaderSync />
                                    <KeepScreenAwakeSync />
                                    <OfflineInstallPrompt />
                                    <OfflineSetupGate />
                                  </KeepScreenAwakeProvider>
                                </LastReadPageProvider>
                              </ReaderNavigationProvider>
                            </ReaderPageProvider>
                          </NavOverlayProvider>
                        </SettingsSidebarProvider>
                      </SidebarProvider>
                    </TafsirProvider>
                    </MemorizationProvider>
                  </QueryProvider>
                </RecitationProvider>
              </QuranSafhaViewProvider>
            </QuranMushafProvider>
          </DesktopQuranFontSizeProvider>
        </SessionProvider>
      </NextIntlClientProvider>
      </div>
    </DocumentShell>
  );
}
