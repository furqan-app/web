import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { setRequestLocale } from "next-intl/server";

import { authOptions } from "@/app/api/auth/options";
import { requireGrantPermission } from "@/app/api/mushaf/access";
import SearchResultsPage from "@/app/components/search/SearchResultsPage";
import { Locale } from "@/app/types/config";

// Grant-scoped search: same view, but mounted under the [grant] layout guard
// (session + viewer check) and guarded by `mushafMarksView` so direct visits
// cannot bypass disabled mushaf access (ADR 0012).
export default async function GrantSearchPage({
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

  const auth = await requireGrantPermission(grant, viewerId, "mushafMarksView");
  if (!auth.ok) {
    if (auth.reason === "revoked") {
      redirect(`/${locale}/mushaf?removed=1`);
    }
    redirect(`/${locale}/mushaf/${grant}`);
  }

  return (
    <Suspense>
      <SearchResultsPage />
    </Suspense>
  );
}
