import { setRequestLocale } from "next-intl/server";

import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import { ReaderPage } from "@/app/components/reader/ReaderPage";
import { appPrisma } from "@/app/utils/db";
import { Locale } from "@/app/types/config";

// Dynamic per-grant view — deliberately NOT statically generated (unlike the
// self reader). Access is guarded by both layout and page (ADR 0012).
type MushafGrantPageProps = {
  params: Promise<{ id: string; locale: Locale; grant: string }>;
};

const MushafGrantPage = async ({
  params,
}: MushafGrantPageProps) => {
  const { id: pageId, locale, grant } = await params;
  setRequestLocale(locale);

  const session = await getServerSession(authOptions);
  const viewerId = (session?.user as { id?: number } | undefined)?.id;

  if (!viewerId) {
    redirect(`/${locale}`);
  }

  // Guard access on every page request (essential for client-side Next.js child transitions)
  const auth = await requireGrantPermission(grant, viewerId, "mushafMarksView");
  if (!auth.ok) {
    if (auth.reason === "revoked") {
      redirect(`/${locale}/mushaf?removed=1`);
    }
    redirect(`/${locale}/mushaf/${grant}`);
  }

  const owner = await appPrisma.user.findUnique({
    where: { id: auth.grant.owner_user },
    select: { name: true },
  });

  return (
    <ReaderPage
      pageId={pageId}
      locale={locale}
      basePath={`/${locale}/mushaf/${grant}/pages`}
      grantId={grant}
      viewingOwnerName={owner?.name ?? null}
      readOnly={!auth.permissions.mushafMarksEdit}
    />
  );
};

export default MushafGrantPage;
