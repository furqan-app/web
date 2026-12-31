import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { appPrisma } from "@/app/utils/db";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";
import { StudentMarksList } from "@/app/components/mushaf/StudentMarksList";
import { Locale } from "@/app/types/config";

export default async function StudentMarksPage({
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

  const auth = await requireGrantPermission(grant, viewerId, "marksListView");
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
  const isViewOnly = !auth.permissions.marksListEdit;
  const subtitle = isViewOnly
    ? `${ownerName} (${tr("mushaf.permissions.level.view", "View")})`
    : ownerName;

  return (
    <PageShell>
      <PageHeader
        title={tr("mushaf.permissions.area.marksList", "Marks list")}
        subtitle={subtitle}
      />
      <StudentMarksList
        grantId={grant}
        canEdit={auth.permissions.marksListEdit}
        canOpenMushaf={auth.permissions.mushafMarksView}
      />
    </PageShell>
  );
}
