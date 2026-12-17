"use client";

import { useLocale } from "next-intl";
import { Link } from "@/i18n/routing";
import { hardNavigateIfOffline } from "@/app/utils/platform";
import { cn } from "@/lib/utils";

type Props = {
  className?: string;
};

export const FurqanLogo = ({ className }: Props = {}) => {
  const locale = useLocale();
  return (
  <Link
    href="/"
    aria-label="Home"
    onClick={(e) => {
      // Offline route coverage (#720): this tap is an RSC soft-nav, which
      // fails for a never-visited home with no connection. Offline,
      // hard-navigate so the service worker serves the precached shell
      // instead of error.tsx + a Sentry report. Online keeps soft nav.
      hardNavigateIfOffline(e, `/${locale}`);
    }}
    className={cn(
      "group relative fq-focus-ring fq-chrome-btn-live flex-none rounded-full size-10 md:size-9 bg-transparent",
      className,
    )}
  >
    <span className="fq-logo-mark size-[34px] md:size-[36px] flex-none relative z-10" aria-hidden="true" />
  </Link>
  );
};
