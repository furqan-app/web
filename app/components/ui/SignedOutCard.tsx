"use client";

import { signIn } from "next-auth/react";
import { LogIn, type LucideIcon } from "lucide-react";
import { isNativePlatform } from "@/app/utils/platform";
import { nativeGoogleSignIn } from "@/app/lib/shell/native-signin";
import { SurfaceCard } from "./SurfaceCard";
import { cn } from "@/lib/utils";

type Props = {
  icon: LucideIcon;
  description: string;
  signInLabel: string;
  className?: string;
};

/**
 * Shared signed-out prompt card used across gated routes (Marks, Plans,
 * Heart Map, Shared Mushaf) with identical framing and native-aware sign-in.
 */
export function SignedOutCard({
  icon: Icon,
  description,
  signInLabel,
  className,
}: Props) {
  const startSignIn = () => {
    if (isNativePlatform()) {
      void nativeGoogleSignIn();
    } else {
      signIn("google");
    }
  };

  return (
    <SurfaceCard
      variant="hero"
      padding="lg"
      className={cn(
        "flex flex-col items-center gap-4 py-10 sm:py-12 text-center",
        className,
      )}
    >
      <span className="grid place-items-center size-11 rounded-2xl bg-primary/10 text-primary">
        <Icon className="size-5" strokeWidth={1.6} />
      </span>
      <p className="max-w-xs text-sm text-muted-foreground leading-relaxed">
        {description}
      </p>
      <button
        type="button"
        onClick={startSignIn}
        className="fq-focus-ring flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground active:scale-[0.98] transition-transform duration-150"
      >
        <LogIn className="size-4" strokeWidth={1.8} />
        {signInLabel}
      </button>
    </SurfaceCard>
  );
}
