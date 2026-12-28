import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  icon: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
  variant?: "group" | "card" | "plain";
  className?: string;
  "data-testid"?: string;
};

/**
 * Shared empty/error state surface with unified icon well, title, hint, and
 * optional action slot.
 */
export function EmptyStateCard({
  icon,
  title,
  hint,
  action,
  variant = "group",
  className,
  "data-testid": testId,
}: Props) {
  return (
    <div
      data-testid={testId}
      className={cn(
        variant === "group" && "fq-section-group",
        variant === "card" && "fq-card",
      )}
    >
      <div
        className={cn(
          "flex flex-col items-center gap-3 px-6 py-12 text-center",
          className,
        )}
      >
        <span className="fq-well grid size-11 place-items-center rounded-2xl text-[hsl(var(--control-inert))]">
          {icon}
        </span>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {hint ? (
          <p className="max-w-xs text-xs text-muted-foreground leading-relaxed">
            {hint}
          </p>
        ) : null}
        {action ? <div className="flex w-full justify-center pt-2">{action}</div> : null}
      </div>
    </div>
  );
}
