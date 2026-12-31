import { cn } from "@/lib/utils";

export type ChoiceChipSize = "xs" | "sm" | "md";

const SIZE_CLASSES: Record<ChoiceChipSize, string> = {
  xs: "min-h-[34px] px-3 py-1 text-[11px]",
  sm: "min-h-[38px] px-3.5 py-1.5 text-xs",
  md: "min-h-[44px] px-3.5 py-2 text-xs",
};

/**
 * Shared compact tonal rounded-full choice chip styling for form and settings
 * pickers across Furqan. Active chips use the soft emerald accent surface so
 * the primary form CTA stays the sole solid emerald action.
 */
export function choiceChipClassName(
  selected: boolean,
  options?: {
    size?: ChoiceChipSize;
    disabled?: boolean;
    className?: string;
  },
): string {
  const size = options?.size ?? "sm";
  return cn(
    "fq-focus-ring inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border transition-colors duration-150 active:scale-[0.97] motion-reduce:active:scale-100",
    SIZE_CLASSES[size],
    selected
      ? "border-primary/35 bg-accent font-semibold text-accent-foreground dark:border-accent-foreground/30"
      : "border-transparent bg-foreground/[0.06] font-medium text-muted-foreground hover:bg-foreground/[0.1] hover:text-foreground dark:bg-foreground/[0.09] dark:hover:bg-foreground/[0.14]",
    options?.disabled && "pointer-events-none opacity-45",
    options?.className,
  );
}
