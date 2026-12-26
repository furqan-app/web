import { setRequestLocale, getTranslations } from "next-intl/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/app/api/auth/options";
import { MushafHub } from "@/app/components/mushaf/MushafHub";
import { SignedOutPrompt } from "@/app/components/mushaf/SignedOutPrompt";
import { AccessRemovedBanner } from "@/app/components/mushaf/AccessRemovedBanner";
import { Locale } from "@/app/types/config";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";

export default async function MushafHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ removed?: string }>;
}) {
  const [{ locale }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  setRequestLocale(locale);

  const [session, t] = await Promise.all([
    getServerSession(authOptions),
    getTranslations(),
  ]);

  return (
    <PageShell>
      <PageHeader title={t("mushaf.hubTitle")} subtitle={t("mushaf.hubTagline")} />

      {session?.user ? (
        <div className="flex flex-col gap-5">
          {resolvedSearchParams?.removed ? <AccessRemovedBanner /> : null}
          <MushafHub />
        </div>
      ) : (
        <SignedOutPrompt />
      )}
    </PageShell>
  );
}
