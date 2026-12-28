import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  CalendarCheck,
  Heart,
  ShieldOff,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { hasAnyPermission } from "@/app/lib/mushaf/permissions";
import { appPrisma } from "@/app/utils/db";
import { getLanguageDirection } from "@/app/utils/i18n";
import { Link } from "@/i18n/routing";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";
import { SurfaceCard } from "@/app/components/ui/SurfaceCard";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import { Locale } from "@/app/types/config";
import { cn } from "@/lib/utils";

type OverviewSection = {
  key: string;
  href: string;
  icon: LucideIcon;
  titleKey: string;
  titleFallback: string;
  descKey: string;
  descFallback: string;
  level: "view" | "edit";
};

export default async function StudentWorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ locale: Locale; grant: string }>;
}) {
  const { locale, grant } = await params;
  setRequestLocale(locale);

  const session = await getServerSession(authOptions);
  const viewerId = (session?.user as { id?: number } | undefined)?.id;
  if (!viewerId) {
    redirect(`/${locale}`);
  }

  const auth = await requireGrantPermission(grant, viewerId);
  if (!auth.ok) {
    redirect(`/${locale}/mushaf?removed=1`);
  }

  const [owner, t] = await Promise.all([
    appPrisma.user.findUnique({
      where: { id: auth.grant.owner_user },
      select: { name: true },
    }),
    getTranslations(),
  ]);

  const tr = (key: string, fallback: string) => {
    const value = t(key);
    return value === key ? fallback : value;
  };

  const isRTL = getLanguageDirection(locale) === "rtl";
  const ownerDisplayName = owner?.name ?? tr("mushaf.unknownUser", "Unknown user");
  const { permissions } = auth;

  const sections: OverviewSection[] = [
    ...(permissions.mushafMarksView
      ? [
          {
            key: "mushaf",
            href: `/mushaf/${grant}/pages/1`,
            icon: BookOpen,
            titleKey: "mushaf.permissions.area.mushafMarks",
            titleFallback: "Mushaf marks",
            descKey: permissions.mushafMarksEdit
              ? "mushaf.workspace.overview.mushafDescription"
              : "mushaf.workspace.overview.mushafDescriptionViewOnly",
            descFallback: permissions.mushafMarksEdit
              ? "Read the student's mushaf and view or add word-level marks."
              : "Read the student's mushaf and view word-level marks.",
            level: permissions.mushafMarksEdit ? ("edit" as const) : ("view" as const),
          },
        ]
      : []),
    ...(permissions.marksListView
      ? [
          {
            key: "marks",
            href: `/mushaf/${grant}/marks`,
            icon: Bookmark,
            titleKey: "mushaf.permissions.area.marksList",
            titleFallback: "Marks list",
            descKey: "mushaf.workspace.overview.marksDescription",
            descFallback:
              "Browse all marked words and verses by surah or category.",
            level: permissions.marksListEdit ? ("edit" as const) : ("view" as const),
          },
        ]
      : []),
    ...(permissions.plansView
      ? [
          {
            key: "plans",
            href: `/mushaf/${grant}/plans`,
            icon: CalendarCheck,
            titleKey: "mushaf.permissions.area.plans",
            titleFallback: "Plans & awrad",
            descKey: permissions.plansEdit
              ? "mushaf.workspace.overview.plansDescription"
              : "mushaf.workspace.overview.plansDescriptionViewOnly",
            descFallback: permissions.plansEdit
              ? "Follow and manage the student's reading and memorization plans."
              : "Follow the student's reading and memorization plans.",
            level: permissions.plansEdit ? ("edit" as const) : ("view" as const),
          },
        ]
      : []),
    ...(permissions.progressView
      ? [
          {
            key: "progress",
            href: `/mushaf/${grant}/progress`,
            icon: TrendingUp,
            titleKey: "mushaf.permissions.area.progress",
            titleFallback: "Progress",
            descKey: "mushaf.workspace.overview.progressDescription",
            descFallback:
              "Review reading streaks, milestones, and plan progress.",
            level: "view" as const,
          },
        ]
      : []),
    ...(permissions.heartView
      ? [
          {
            key: "heart",
            href: `/mushaf/${grant}/heart`,
            icon: Heart,
            titleKey: "mushaf.permissions.area.heart",
            titleFallback: "Heart map",
            descKey: "mushaf.workspace.overview.heartDescription",
            descFallback: "Explore the student's Quran Heart memorization map.",
            level: permissions.heartEdit ? ("edit" as const) : ("view" as const),
          },
        ]
      : []),
  ];

  const anyEnabled = hasAnyPermission(permissions);

  return (
    <PageShell maxWidth="5xl">
      <PageHeader title={ownerDisplayName} />

      {!anyEnabled ? (
        <EmptyStateCard
          variant="card"
          icon={<ShieldOff className="size-5" strokeWidth={1.6} />}
          title={tr("mushaf.workspace.overview.pausedTitle", "Access paused")}
          hint={tr(
            "mushaf.workspace.overview.pausedHint",
            "The student hasn't enabled any sections yet.",
          )}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {sections.map((section) => {
            const Icon = section.icon;
            const isEdit = section.level === "edit";
            return (
              <Link
                key={section.key}
                href={section.href}
                className="fq-focus-ring group block rounded-2xl last:odd:sm:col-span-2"
              >
                <SurfaceCard
                  padding="md"
                  className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-[hsl(var(--well)/var(--well-alpha))]"
                >
                  <div className="flex h-full flex-col gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <span className="fq-well grid size-10 shrink-0 place-items-center rounded-xl text-accent-foreground">
                        <Icon className="size-5" strokeWidth={1.8} />
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-tight",
                          isEdit
                            ? "border-primary/25 bg-accent/60 text-accent-foreground"
                            : "border-border bg-[hsl(var(--well)/var(--well-alpha))] text-muted-foreground",
                        )}
                      >
                        {isEdit
                          ? tr("mushaf.permissions.level.edit", "Edit")
                          : tr("mushaf.permissions.level.view", "View")}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <h2 className="text-sm font-semibold text-foreground">
                        {tr(section.titleKey, section.titleFallback)}
                      </h2>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {tr(section.descKey, section.descFallback)}
                      </p>
                    </div>

                    <div className="flex items-center justify-end pt-1">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-accent-foreground">
                        {tr("mushaf.accessible.open", "Open")}
                        <ArrowRight
                          className={cn(
                            "size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none",
                            isRTL && "rotate-180 group-hover:-translate-x-0.5",
                          )}
                          strokeWidth={2}
                        />
                      </span>
                    </div>
                  </div>
                </SurfaceCard>
              </Link>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
