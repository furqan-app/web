import dynamic from "next/dynamic";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { setRequestLocale } from "next-intl/server";

import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { appPrisma } from "@/app/utils/db";
import { getSurahs } from "@/app/hooks/get-surahs";
import { getRubs } from "@/app/hooks/get-rubs";
import { StudentWorkspaceProvider } from "@/app/contexts/StudentWorkspaceContext";
import { StudentWorkspaceBar } from "@/app/components/mushaf/StudentWorkspaceBar";
import { Locale } from "@/app/types/config";

const Sidebar = dynamic(() => import("@/app/components/nav/Sidebar"));

export default async function MushafGrantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string; grant: string }>;
}) {
  const { locale: rawLocale, grant } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);

  const session = await getServerSession(authOptions);
  const viewerId = (session?.user as { id?: number } | undefined)?.id;

  // Not signed in (e.g. logged out while on this page) → send home rather than
  // 404. A full-load redirect re-applies the theme; a bare notFound() here would
  // render the root 404 (outside the locale layout) and drop the theme colors.
  if (!viewerId) {
    redirect(`/${locale}`);
  }

  const auth = await requireGrantPermission(grant, viewerId);

  // Signed in but not this grant's viewer (or the grant was revoked/deleted) →
  // send them to the hub with a "removed" flag, not a 404. The grant id is not
  // a capability; only its viewer may open it (ADR 0012).
  if (!auth.ok) {
    redirect(`/${locale}/mushaf?removed=1`);
  }

  const owner = await appPrisma.user.findUnique({
    where: { id: auth.grant.owner_user },
    select: { name: true },
  });

  const canViewMushaf = auth.permissions.mushafMarksView;
  const [surahs, rubs] = canViewMushaf
    ? await Promise.all([getSurahs(), getRubs()])
    : [[], []];

  return (
    <StudentWorkspaceProvider
      grantId={grant}
      ownerName={owner?.name ?? null}
      permissions={auth.permissions}
    >
      {canViewMushaf ? <Sidebar surahs={surahs} rubs={rubs} /> : null}
      <StudentWorkspaceBar />
      {children}
    </StudentWorkspaceProvider>
  );
}
