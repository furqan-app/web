"use client";

import { useEffect, useRef } from "react";
import {
  BookOpen,
  Bookmark,
  CalendarCheck,
  Heart,
  LayoutGrid,
  LogOut,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link, usePathname } from "@/i18n/routing";
import useTranslations from "@hooks/use-translations";
import { useStudentWorkspace } from "@/app/contexts/StudentWorkspaceContext";
import { PersonAvatar } from "./PersonAvatar";
import { cn } from "@/lib/utils";

type NavItem = {
  key: string;
  href: string;
  labelKey: string;
  defaultLabel: string;
  icon: LucideIcon;
  exact?: boolean;
  matchPrefix?: string;
};

const READER_ROUTE_RE = /\/pages(\/|$)/;

/**
 * Compact workspace header + horizontally scrollable section nav mounted inside
 * `/mushaf/[grant]/layout.tsx`. Deliberately returns `null` inside `/pages/[id]`
 * reader routes so reader height, swipe, and overlay invariants are untouched
 * (ADR 0028 / 0079 / 0083 / 0086).
 */
export const StudentWorkspaceBar = () => {
  const pathname = usePathname();
  const workspace = useStudentWorkspace();
  const t = useTranslations();
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const nav = navRef.current;
    const activeEl = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && activeEl && nav.scrollWidth > nav.clientWidth) {
      const navRect = nav.getBoundingClientRect();
      const elRect = activeEl.getBoundingClientRect();
      const delta =
        elRect.left + elRect.width / 2 - (navRect.left + navRect.width / 2);
      nav.scrollLeft += delta;
    }
  }, [pathname]);

  if (!workspace || !pathname || READER_ROUTE_RE.test(pathname)) {
    return null;
  }

  const { grantId, ownerName, permissions } = workspace;
  const basePath = `/mushaf/${grantId}`;
  const displayName = ownerName ?? t("mushaf.unknownUser", "Unknown user");

  const items: NavItem[] = [
    {
      key: "overview",
      href: basePath,
      labelKey: "mushaf.workspace.tabs.overview",
      defaultLabel: "Overview",
      icon: LayoutGrid,
      exact: true,
    },
    ...(permissions.mushafMarksView
      ? [
          {
            key: "mushaf",
            href: `${basePath}/pages/1`,
            labelKey: "mushaf.workspace.tabs.mushaf",
            defaultLabel: "Mushaf",
            icon: BookOpen,
            matchPrefix: `${basePath}/pages`,
          },
        ]
      : []),
    ...(permissions.marksListView
      ? [
          {
            key: "marks",
            href: `${basePath}/marks`,
            labelKey: "mushaf.workspace.tabs.marks",
            defaultLabel: "Marks",
            icon: Bookmark,
            matchPrefix: `${basePath}/marks`,
          },
        ]
      : []),
    ...(permissions.plansView
      ? [
          {
            key: "plans",
            href: `${basePath}/plans`,
            labelKey: "mushaf.workspace.tabs.plans",
            defaultLabel: "Plans",
            icon: CalendarCheck,
            matchPrefix: `${basePath}/plans`,
          },
        ]
      : []),
    ...(permissions.progressView
      ? [
          {
            key: "progress",
            href: `${basePath}/progress`,
            labelKey: "mushaf.workspace.tabs.progress",
            defaultLabel: "Progress",
            icon: TrendingUp,
            matchPrefix: `${basePath}/progress`,
          },
        ]
      : []),
    ...(permissions.heartView
      ? [
          {
            key: "heart",
            href: `${basePath}/heart`,
            labelKey: "mushaf.workspace.tabs.heart",
            defaultLabel: "Heart",
            icon: Heart,
            matchPrefix: `${basePath}/heart`,
          },
        ]
      : []),
  ];

  const isActive = (item: NavItem): boolean => {
    if (item.exact) {
      return pathname === item.href || pathname === `${item.href}/`;
    }
    const prefix = item.matchPrefix ?? item.href;
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  };

  return (
    <div className="border-b border-border bg-[hsl(var(--card))]">
      <div className="mx-auto max-w-4xl px-4">
        <div className="flex items-center justify-between gap-3 pt-2.5 pb-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <PersonAvatar name={ownerName} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground leading-tight">
                {displayName}
              </p>
              <p className="truncate text-[11px] text-muted-foreground leading-tight">
                {t("mushaf.workspace.label", "Student workspace")}
              </p>
            </div>
          </div>

          <Link
            href="/mushaf"
            className="fq-focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:text-foreground"
          >
            <LogOut className="size-4 shrink-0 rtl:rotate-180" strokeWidth={1.8} />
            <span>{t("mushaf.workspace.exit", "Exit")}</span>
          </Link>
        </div>

        <nav
          ref={navRef}
          aria-label={t("mushaf.workspace.label", "Student workspace")}
          className="flex items-center gap-1 overflow-x-auto fq-scroll-nice -mx-1 px-1"
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "fq-focus-ring relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-xs transition-colors duration-150 after:content-[''] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-primary dark:after:bg-accent-foreground after:transition-opacity after:duration-150",
                  active
                    ? "font-semibold text-foreground after:opacity-100"
                    : "font-medium text-muted-foreground hover:text-foreground after:opacity-0",
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.8} />
                <span>{t(item.labelKey, item.defaultLabel)}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
