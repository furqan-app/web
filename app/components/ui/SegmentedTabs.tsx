"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SegmentedTabItem<T extends string> = {
  value: T;
  label: string;
  id?: string;
  panelId?: string;
  testId?: string;
  srOnlyTestId?: string;
  badge?: ReactNode;
};

type Props<T extends string> = {
  value: T;
  onChange: (value: T) => void;
  items: SegmentedTabItem<T>[];
  ariaLabel: string;
  className?: string;
};

/**
 * Shared segmented tablist with calm active surface (`bg-card`) and accessible
 * ARIA tab semantics.
 */
export function SegmentedTabs<T extends string>({
  value,
  onChange,
  items,
  ariaLabel,
  className,
}: Props<T>) {
  return (
    <div
      className={cn(
        "flex p-1 rounded-2xl bg-muted/50 border border-border text-xs font-medium",
        className,
      )}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={item.id}
            data-testid={item.testId}
            aria-selected={selected}
            aria-controls={item.panelId}
            onClick={() => onChange(item.value)}
            className={cn(
              "flex-1 min-h-[44px] flex items-center justify-center gap-2 py-2 px-3 rounded-xl transition-all duration-150 fq-focus-ring",
              selected
                ? "bg-card text-foreground shadow-sm border border-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.srOnlyTestId ? (
              <span
                data-testid={item.srOnlyTestId}
                className="sr-only"
                aria-hidden="true"
              />
            ) : null}
            <span>{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
