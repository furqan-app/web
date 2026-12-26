import { setRequestLocale, getTranslations } from "next-intl/server";

import { Locale } from "@/app/types/config";
import { PageShell } from "@/app/components/ui/PageShell";
import { PageHeader } from "@/app/components/ui/PageHeader";

// Contact address shown in the policy (deletion requests, questions). Must be
// a monitored mailbox and match the Play Console contact details.
// Temporary address until the official support mailbox exists.
const SUPPORT_EMAIL = "taha.mohamed4213@gmail.com";

const SECTIONS = [
  { title: "s1t", body: "s1b" },
  { title: "s2t", body: "s2b" },
  { title: "s3t", body: "s3b" },
  { title: "s4t", body: "s4b" },
  { title: "s5t", body: "s5b" },
  { title: "s6t", body: "s6b" },
  { title: "s7t", body: "s7b" },
] as const;

// Static public document (also serves as the Play Console privacy-policy URL).
// No session, no user data — safe to pre-render for both locales.
export default async function PrivacyPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("privacy");

  return (
    <PageShell>
      <PageHeader title={t("title")} subtitle={t("updated")} />

      <p className="mb-6 text-sm text-foreground leading-7">{t("intro")}</p>

      {SECTIONS.map(({ title, body }) => (
        <section key={title} className="mb-5">
          <h2 className="font-semibold text-sm text-foreground mb-1.5">
            {t(title)}
          </h2>
          <p className="text-sm text-foreground leading-7">{t(body)}</p>
        </section>
      ))}

      <section className="mb-5">
        <h2 className="font-semibold text-sm text-foreground mb-1.5">
          {t("s8t")}
        </h2>
        <p className="text-sm text-foreground leading-7">
          {t("s8b", { email: SUPPORT_EMAIL })}
        </p>
      </section>
    </PageShell>
  );
}
