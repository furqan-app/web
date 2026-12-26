import { setRequestLocale, getTranslations } from "next-intl/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/app/api/auth/options";
import { MyPlansList } from "@/app/components/plans/MyPlansList";
import { PlansSignedOutPrompt } from "@/app/components/plans/PlansSignedOutPrompt";
import { AddPlanButton } from "@/app/components/plans/AddPlanButton";
import { Locale } from "@/app/types/config";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";

export default async function PlansPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [session, t] = await Promise.all([
    getServerSession(authOptions),
    getTranslations(),
  ]);

  return (
    <PageShell>
      <PageHeader
        title={t("plans.pageTitle")}
        action={session?.user ? <AddPlanButton variant="header" /> : undefined}
      />

      {session?.user ? (
        <MyPlansList />
      ) : (
        <PlansSignedOutPrompt />
      )}
    </PageShell>
  );
}
