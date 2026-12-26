import { ReturnToReadingLink } from "@components/nav/ReturnToReadingLink";
import { ThemeClassSync } from "@components/ThemeClassSync";
import type { Locale } from "@/app/types/config";

export interface NotFoundLabels {
  title: string;
  description: string;
  homeLink: string;
  sharedMushafLink: string;
  returnToReading: string;
}

/**
 * Shared 404 presentation for both root `app/not-found.tsx` (which must stay
 * free of `next-intl` server `headers()` calls so Next 16 keeps sibling routes
 * static) and `app/[locale]/not-found.tsx` (which reads localized labels from
 * `NextIntlClientProvider`).
 *
 * Links stay plain `<a>` (full navigation), not `next/link`: a client nav from
 * a 404 boundary into the locale tree can paint before that tree's CSS chunk
 * loads in production.
 */
export function NotFoundView({
  labels,
  locale,
}: {
  labels: NotFoundLabels;
  locale: Locale;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <ThemeClassSync locale={locale} />
      <p className="text-6xl md:text-7xl font-semibold text-foreground">404</p>

      <div className="mt-4 flex items-center justify-center gap-4">
        <span className="fq-rule-mark" aria-hidden="true" />
        <h1 className="text-lg md:text-xl font-semibold tracking-tight text-foreground">
          {labels.title}
        </h1>
        <span className="fq-rule-mark fq-rule-mark--flip" aria-hidden="true" />
      </div>

      <p className="mt-2 max-w-md text-xs sm:text-sm text-muted-foreground leading-relaxed">
        {labels.description}
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <a
          href={`/${locale}`}
          className="fq-focus-ring inline-flex items-center rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-transform duration-150 active:scale-[0.98]"
        >
          {labels.homeLink}
        </a>
        <a
          href={`/${locale}/mushaf`}
          className="fq-focus-ring inline-flex items-center rounded-xl border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-[hsl(var(--well)/var(--well-alpha))] active:scale-[0.98]"
        >
          {labels.sharedMushafLink}
        </a>
        <ReturnToReadingLink label={labels.returnToReading} />
      </div>
    </div>
  );
}
