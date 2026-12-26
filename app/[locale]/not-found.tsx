"use client";

import { useLocale, useTranslations } from "next-intl";
import { NotFoundView } from "@components/NotFoundView";
import type { Locale } from "@/app/types/config";

export default function LocaleNotFound() {
  const locale = useLocale() as Locale;
  const t = useTranslations();

  return (
    <NotFoundView
      locale={locale}
      labels={{
        title: t("notFound.title"),
        description: t("notFound.description"),
        homeLink: t("notFound.homeLink"),
        sharedMushafLink: t("mushaf.navLink"),
        returnToReading: t("notFound.returnToReading"),
      }}
    />
  );
}
