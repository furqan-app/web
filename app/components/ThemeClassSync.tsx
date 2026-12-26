"use client";

import { useIsomorphicLayoutEffect } from "@/app/hooks/use-isomorphic-layout-effect";
import { applyThemeClass, getInitialTheme } from "@/app/hooks/use-theme";
import type { Locale } from "@/app/types/config";
import { getLanguageDirection } from "@/app/utils/i18n";

/**
 * Restores the `.theme-light`/`.theme-dark`/`.theme-gold` class and document
 * `lang`/`dir` attributes on `<html>` when Next.js 16 renders a `notFound()`
 * recovery shell (`<html id="__next_error__">`), which skips `DocumentShell`'s
 * `<html>` attributes and inline `<head>` theme script and would otherwise leave
 * CSS theme tokens undefined and document semantics unset.
 */
export function ThemeClassSync({ locale }: { locale: Locale }) {
  useIsomorphicLayoutEffect(() => {
    const html = document.documentElement;
    const classes = html.classList;
    if (
      !classes.contains("theme-light") &&
      !classes.contains("theme-dark") &&
      !classes.contains("theme-gold")
    ) {
      applyThemeClass(getInitialTheme());
    }
    if (html.lang !== locale) {
      html.lang = locale;
    }
    const dir = getLanguageDirection(locale);
    if (html.dir !== dir) {
      html.dir = dir;
    }
  }, [locale]);

  return null;
}
