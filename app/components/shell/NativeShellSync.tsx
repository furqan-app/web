"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  hideNativeSplash,
  isNativePlatform,
  syncShellTheme,
} from "@/app/utils/platform";

const SPLASH_SAFETY_MS = 5000;

/**
 * Root-level shell synchronizer mounted in app/[locale]/layout.tsx (#858).
 * - Syncs <meta name="theme-color"> and native system bars to "chrome" on
 *   non-reader routes (reader routes manage "chrome" | "paper" via ReaderPager).
 * - Dismisses the held native splash screen on non-reader routes (reader
 *   routes dismiss from LaunchSplashCover once visible data + fonts settle).
 * - Arms a bounded 5s safety timer on native startup so the splash can never
 *   hang on any route.
 */
export const NativeShellSync = () => {
  const pathname = usePathname();
  const isReaderRoute = /\/pages\/\d+/.test(pathname ?? "");

  useEffect(() => {
    if (!isReaderRoute) {
      syncShellTheme(undefined, "chrome");
    }
  }, [isReaderRoute, pathname]);

  useEffect(() => {
    if (!isNativePlatform() || isReaderRoute) {
      return;
    }
    hideNativeSplash(false);
  }, [isReaderRoute]);

  useEffect(() => {
    if (!isNativePlatform()) {
      return;
    }
    const timer = setTimeout(() => {
      hideNativeSplash(true);
    }, SPLASH_SAFETY_MS);
    return () => clearTimeout(timer);
  }, []);

  return null;
};
