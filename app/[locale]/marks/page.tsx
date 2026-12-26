import { setRequestLocale, getTranslations } from "next-intl/server";

import { MyMarksList } from "@/app/components/marks/MyMarksList";
import { Locale } from "@/app/types/config";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";

export default async function MarksPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations();

  return (
    <PageShell>
      <PageHeader title={t("marks.pageTitle")} />

      {/* No server session seed (ADR 0014 Addendum 10, #591): this route is a
          static precached shell, so per-request session HTML must never bake
          into it. MyMarksList resolves the live session client-side. */}
      <MyMarksList />
    </PageShell>
  );
}
