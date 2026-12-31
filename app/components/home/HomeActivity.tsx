"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, CircleCheck, Flame, ListTodo } from "lucide-react";
import { cn } from "@/lib/utils";
import { Link } from "@/i18n/routing";
import type { TodayPlanAssignments } from "@/app/server/actions/plans";
import { localVisitDate } from "@/app/lib/visits/dates";
import { serverVisitSnapshot, subscribeVisits, visitSnapshot } from "@/app/lib/visits/store";
import { toLocaleNumeral } from "@/app/utils/i18n";

type Props = {
  heading: ReactNode;
  children: ReactNode;
};

export function HomeActivity({ heading, children }: Props) {
  const t = useTranslations("home");
  const locale = useLocale();
  const { data: session, status } = useSession();
  const userId = (session?.user as { id?: number } | undefined)?.id;
  const [visitOwner, visitCount] = useSyncExternalStore(subscribeVisits, visitSnapshot, serverVisitSnapshot).split(":");
  const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
  const ownerMatches =
    status === "authenticated"
      ? userId != null && visitOwner === String(userId)
      : status === "unauthenticated" && isOnline
        ? visitOwner === "guest"
        : !isOnline;
  const streak = ownerMatches ? Number(visitCount) : 0;
  const today = localVisitDate();
  const { data } = useQuery({
    queryKey: ["/plans", "home-today", userId, today],
    queryFn: async () => {
      const params = new URLSearchParams({ date: today, expectedUserId: String(userId) });
      const response = await fetch(`/api/plans/today?${params}`, { headers: { "content-type": "application/json" }, cache: "no-store" });
      const envelope = await response.json();
      if (!envelope.success || !Array.isArray(envelope.data)) throw new Error("Unable to load today's awrad");
      return envelope.data as TodayPlanAssignments[];
    },
    enabled: status === "authenticated" && userId != null,
    staleTime: 0,
  });
  const rows = data?.flatMap((plan) => plan.assignments) ?? [];
  const done = rows.filter((row) => row.completed).length;
  const total = rows.length;
  const complete = done === total;
  const AwradIcon = complete ? CircleCheck : ListTodo;

  const hasToday = streak > 0 || total > 0;

  return (
    <>
      <header className="mb-4 flex min-h-8 items-baseline">{heading}</header>
      <div
        className={cn(
          "overflow-hidden rounded-[20px] border border-border bg-card lg:grid lg:gap-4 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent",
          hasToday && "lg:grid-cols-2",
        )}
      >
        {children}
        {hasToday && (
          <div className={cn("flex flex-col divide-y divide-border px-4 text-foreground lg:justify-center lg:gap-4 lg:divide-y-0 lg:rounded-[20px] lg:border lg:border-border lg:bg-card lg:px-6 lg:py-5", total > 0 ? "lg:items-stretch" : "lg:items-center")}>
            {streak > 0 && (
              <span className={cn("inline-flex min-w-0 items-center gap-2.5 py-3 text-[13px] font-medium tabular-nums lg:py-0 lg:text-sm", total === 0 && "lg:flex-col lg:text-center")}>
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary lg:size-10">
                  <Flame
                    data-active={streak > 1}
                    className={cn("size-4 lg:size-5", streak > 1 ? "fill-current text-destructive" : "text-muted-foreground")}
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </span>
                {t("visitStreak", { count: streak, n: toLocaleNumeral(streak, locale) })}
              </span>
            )}
            {total > 0 && (
              <Link href="/plans" className="fq-focus-ring flex min-h-11 min-w-0 items-center gap-2.5 py-2.5 text-foreground lg:rounded-xl lg:py-0">
                <AwradIcon className="size-4 shrink-0 text-accent-foreground" strokeWidth={1.7} aria-hidden="true" />
                <span className="whitespace-nowrap text-xs font-medium lg:text-[13px]">{t("dailyTitle")}</span>
                <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                  {complete ? t("dailyComplete") : t("dailyProgress", { done: toLocaleNumeral(done, locale), total: toLocaleNumeral(total, locale) })}
                </span>
                <progress
                  aria-hidden="true"
                  value={done}
                  max={total}
                  className="h-1.5 min-w-8 flex-1 appearance-none overflow-hidden rounded-full bg-foreground/[0.08] dark:bg-foreground/10 [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-foreground/[0.08] dark:[&::-webkit-progress-bar]:bg-foreground/10 [&::-webkit-progress-value]:bg-primary"
                />
                <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" strokeWidth={1.7} aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </div>
    </>
  );
}
