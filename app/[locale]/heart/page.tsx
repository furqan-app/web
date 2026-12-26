import { setRequestLocale, getTranslations } from "next-intl/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/app/api/auth/options";
import { QuranHeartMapTab } from "@/app/components/plans/QuranHeartMapTab";
import { PlansSignedOutPrompt } from "@/app/components/plans/PlansSignedOutPrompt";
import { Locale } from "@/app/types/config";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";

export default async function HeartPage({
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
    <PageShell maxWidth="6xl" className="flex flex-col justify-start">
      <PageHeader title={t("heart.pageTitle")} className="mb-4 sm:mb-5" />

      {session?.user ? (
        <QuranHeartMapTab />
      ) : (
        <div className="max-w-2xl mx-auto flex flex-col gap-6 w-full">
          <PlansSignedOutPrompt
            descriptionKey="heart.signedOut"
            defaultDescription="Sign in to track your Quran memorization through My Quranic Heart map."
          />
        </div>
      )}
    </PageShell>
  );
}
