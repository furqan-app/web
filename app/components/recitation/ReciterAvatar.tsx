"use client";

import { useEffect, useState } from "react";
import { Speech } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  src: string | null | undefined;
  className?: string;
  iconClassName?: string;
};

export const ReciterAvatar = ({
  src,
  className,
  iconClassName = "size-[18px]",
}: Props) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full bg-accent/40 text-primary",
          className,
        )}
      >
        <Speech className={iconClassName} strokeWidth={1.7} />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex shrink-0 overflow-hidden rounded-full bg-muted",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-cover object-top"
      />
    </span>
  );
};
