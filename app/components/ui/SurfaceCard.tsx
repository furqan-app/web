import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

const PADDING_CLASS = {
  none: "",
  sm: "p-3.5 sm:p-4",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
} as const;

type Props = {
  children: ReactNode;
  as?: "div" | "section";
  variant?: "default" | "hero";
  padding?: keyof typeof PADDING_CLASS;
  className?: string;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  "data-testid"?: string;
};

/**
 * Shared elevated card surface backed by `.fq-card` tokens so every card
 * carries identical border, background, radius, and theme-aware cast.
 */
export function SurfaceCard({
  children,
  as: Component = "div",
  variant = "default",
  padding = "md",
  className,
  onClick,
  "data-testid": testId,
}: Props) {
  return (
    <Component
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "fq-card",
        variant === "hero" && "fq-card-hero",
        PADDING_CLASS[padding],
        className,
      )}
    >
      {children}
    </Component>
  );
}
