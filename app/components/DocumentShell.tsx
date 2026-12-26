import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { getLanguageDirection } from "../utils/i18n";
import type { Locale } from "../types/config";

const TITLE = "Furqan";
const DESCRIPTION = "The word focused Quran app";

export const sharedMetadata: Metadata = {
  // Required for Next to resolve openGraph/twitter image URLs to absolute
  // ones — without it social-platform crawlers (LinkedIn, Facebook) can't
  // fetch the preview image.
  metadataBase: new URL("https://furqan.app"),
  title: TITLE,
  description: DESCRIPTION,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/favicon.ico", sizes: "any" },
      { url: "/icons/favicon-16.png", type: "image/png", sizes: "16x16" },
      { url: "/icons/favicon-32.png", type: "image/png", sizes: "32x32" },
    ],
    apple: [{ url: "/icons/icon-apple-180.png", sizes: "180x180" }],
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    siteName: TITLE,
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512 }],
    type: "website",
  },
  twitter: {
    card: "summary",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/icons/icon-512.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Furqan",
  },
};

export const sharedViewport: Viewport = {
  themeColor: "#E7EBF0",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

const ibmPlexSansArabic = IBM_Plex_Sans_Arabic({
  weight: ["300", "400", "500", "600", "700"],
  subsets: ["arabic", "latin"],
  variable: "--tajawal",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
});

const uthmanic = localFont({
  src: [
    { path: "../fonts/hafs/uthmanic/UthmanicHafs1Ver18.woff2" },
    { path: "../fonts/hafs/uthmanic/UthmanicHafs1Ver18.ttf" },
  ],
  variable: "--uthmanic",
});

const surahNames = localFont({
  src: "../fonts/surah/v1/sura_names.ttf",
  variable: "--surah-names",
});

const THEME_INIT_SCRIPT = `try{var el=document.documentElement;var t=JSON.parse(localStorage.getItem('theme'));var tc='#E7EBF0';if(t==='dark'||(t==null&&window.matchMedia('(prefers-color-scheme: dark)').matches)){el.classList.add('dark','theme-dark');tc='#101318'}else if(t==='gold'){el.classList.add('theme-gold');tc='#E8DCC6'}else{el.classList.add('theme-light')}var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute('content',tc)}var v=JSON.parse(localStorage.getItem('quranSafhaView'));el.setAttribute('data-safha-view',v==='single'?'single':'double')}catch(e){document.documentElement.setAttribute('data-safha-view','double')}`;

export function DocumentShell({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  return (
    <html
      lang={locale}
      className={`${ibmPlexSansArabic.variable} ${uthmanic.variable} ${surahNames.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        suppressHydrationWarning
        dir={getLanguageDirection(locale)}
        className="font-sans bg-background antialiased"
      >
        {children}
      </body>
    </html>
  );
}
