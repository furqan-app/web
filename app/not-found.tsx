import arMessages from "../messages/ar.json";
import { DocumentShell } from "@components/DocumentShell";
import { NotFoundView } from "@components/NotFoundView";

/**
 * App-wide 404 rendered outside `[locale]`. Reads catalogue strings directly
 * from `messages/ar.json` instead of calling `next-intl` server APIs — under
 * Next 16 + `next-intl@4`, an uncached `useTranslations()` call here falls back
 * to `await headers()` and silently forces every route in the app to dynamic
 * rendering. Localized `/ar` and `/en` 404s render through
 * `app/[locale]/not-found.tsx` instead.
 */
export default function Custom404() {
  return (
    <DocumentShell locale="ar">
      <NotFoundView
        locale="ar"
        labels={{
          title: arMessages.notFound.title,
          description: arMessages.notFound.description,
          homeLink: arMessages.notFound.homeLink,
          sharedMushafLink: arMessages.mushaf.navLink,
          returnToReading: arMessages.notFound.returnToReading,
        }}
      />
    </DocumentShell>
  );
}
