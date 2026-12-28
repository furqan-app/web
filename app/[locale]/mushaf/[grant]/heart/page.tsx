import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { appPrisma } from "@/app/utils/db";
import { QuranHeartMapTab } from "@/app/components/plans/QuranHeartMapTab";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";
import { Locale } from "@/app/types/config";

export default async function StudentHeartPage({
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

  const auth = await requireGrantPermission(grant, viewerId, "heartView");
  if (!auth.ok) {
    if (auth.reason === "revoked") {
      redirect(`/${locale}/mushaf?removed=1`);
    }
    redirect(`/${locale}/mushaf/${grant}`);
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

  const ownerName = owner?.name ?? tr("mushaf.unknownUser", "Unknown user");
  const isViewOnly = !auth.permissions.heartEdit;

  return (
    <PageShell maxWidth="6xl" className="flex flex-col justify-start pb-12 sm:pb-16">
      <PageHeader
        title={tr("mushaf.permissions.area.heart", "Heart map")}
        subtitle={ownerName}
        action={
          isViewOnly ? (
            <span className="inline-flex items-center rounded-full border border-border bg-[hsl(var(--well)/var(--well-alpha))] px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground leading-tight">
              {tr("mushaf.permissions.level.view", "View")}
            </span>
          ) : undefined
        }
        className="mb-4 sm:mb-5"
      />

      <QuranHeartMapTab
        grantId={grant}
        readOnly={isViewOnly}
        canOpenMushaf={auth.permissions.mushafMarksView}
        canManageHeartPulse={
          auth.permissions.plansEdit && auth.permissions.heartView
        }
      />
    </PageShell>
  );
}
