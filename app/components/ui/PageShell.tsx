import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const MAX_WIDTH_CLASS = {
  "2xl": "max-w-2xl",
  "5xl": "max-w-5xl",
  "6xl": "max-w-6xl",
} as const;

type Props = {
  children: ReactNode;
  maxWidth?: keyof typeof MAX_WIDTH_CLASS;
  className?: string;
};

/**
 * Shared layout shell for all non-reader routes, standardizing page width and
 * vertical rhythm.
 */
export function PageShell({ children, maxWidth = "2xl", className }: Props) {
  return (
    <main
      className={cn(
        "container mx-auto px-4 py-6 md:py-8 min-h-[calc(100dvh-3.5rem)]",
        MAX_WIDTH_CLASS[maxWidth],
        className,
      )}
    >
      {children}
    </main>
  );
}
