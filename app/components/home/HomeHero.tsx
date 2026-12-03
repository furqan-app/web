import { useTranslations } from "next-intl";
import { PageHeader } from "@/app/components/ui/PageHeader";

type Props = {
  isRTL: boolean;
};

export const HomeHero = ({ isRTL }: Props) => {
  const t = useTranslations("home");

  return (
    <PageHeader
      title={t("title")}
      subtitle={t("tagline")}
      subtitleClassName={isRTL ? "max-w-2xl" : "max-w-xl"}
    />
  );
};
