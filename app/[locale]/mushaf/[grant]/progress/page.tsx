import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { appPrisma } from "@/app/utils/db";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";
import { PlansProgressTab } from "@/app/components/plans/PlansProgressTab";
import { Locale } from "@/app/types/config";

export default async function StudentProgressPage({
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

  const auth = await requireGrantPermission(grant, viewerId, "progressView");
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
  const subtitle = `${ownerName} (${tr("mushaf.permissions.level.view", "View")})`;

  return (
    <PageShell>
      <PageHeader
        title={tr("mushaf.permissions.area.progress", "Progress")}
        subtitle={subtitle}
      />
      <PlansProgressTab grantId={grant} />
    </PageShell>
  );
}
