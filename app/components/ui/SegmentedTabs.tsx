"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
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
 * Shared underline navigation tablist with emerald active indicator and
 * accessible ARIA tab semantics (including roving tabIndex and Arrow/Home/End keys).
 */
export function SegmentedTabs<T extends string>({
  value,
  onChange,
  items,
  ariaLabel,
  className,
}: Props<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (items.length <= 1) return;
    const isRtl =
      typeof window !== "undefined" &&
      typeof window.getComputedStyle === "function" &&
      window.getComputedStyle(e.currentTarget).direction === "rtl";

    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") {
      nextIndex = (index + (isRtl ? -1 : 1) + items.length) % items.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index + (isRtl ? 1 : -1) + items.length) % items.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = items.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      onChange(items[nextIndex].value);
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      className={cn(
        "flex w-full border-b border-border text-xs font-medium",
        className,
      )}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item, index) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={item.id}
            data-testid={item.testId}
            aria-selected={selected}
            aria-controls={item.panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              "relative flex-1 min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 transition-colors duration-150 fq-focus-ring after:content-[''] after:absolute after:inset-x-3 after:-bottom-px after:h-[2.5px] after:rounded-full after:bg-primary dark:after:bg-accent-foreground after:transition-opacity after:duration-150",
              selected
                ? "font-semibold text-foreground after:opacity-100"
                : "text-muted-foreground hover:text-foreground after:opacity-0",
            )}
          >
            {item.srOnlyTestId ? (
              <span
                data-testid={item.srOnlyTestId}
                className="sr-only"
                aria-hidden="true"
              />
            ) : null}
            <span className="whitespace-nowrap">{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
