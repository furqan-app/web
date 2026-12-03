import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  subtitleClassName?: string;
};

/**
 * Canonical non-reader page header: centered calm H1 flanked by drawn
 * `.fq-rule-mark` ornaments, optional subtitle, and optional end-aligned CTA.
 */
export function PageHeader({
  title,
  subtitle,
  action,
  className,
  subtitleClassName,
}: Props) {
  const headingBlock = (
    <div className="min-w-0">
      <div className="flex items-center justify-center gap-3">
        <span className="fq-rule-mark shrink-0" aria-hidden="true" />
        <h1 className="font-semibold text-lg md:text-xl tracking-tight text-foreground">
          {title}
        </h1>
        <span
          className="fq-rule-mark fq-rule-mark--flip shrink-0"
          aria-hidden="true"
        />
      </div>
      {subtitle ? (
        <p
          className={cn(
            "mt-2 max-w-lg mx-auto text-xs sm:text-sm text-muted-foreground leading-relaxed",
            subtitleClassName,
          )}
        >
          {subtitle}
        </p>
      ) : null}
    </div>
  );

  if (action) {
    return (
      <header className={cn("mb-6 md:mb-7", className)}>
        <div className="flex flex-col items-center gap-3 text-center md:grid md:grid-cols-[1fr_auto_1fr] md:items-center md:gap-2">
          <div className="hidden md:block" aria-hidden="true" />
          {headingBlock}
          <div className="md:flex md:justify-end">{action}</div>
        </div>
      </header>
    );
  }

  return (
    <header className={cn("text-center mb-6 md:mb-7", className)}>
      {headingBlock}
    </header>
  );
}
