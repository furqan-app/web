"use client";

import { Share2 } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { SignedOutCard } from "@/app/components/ui/SignedOutCard";

export const SignedOutPrompt = () => {
  const t = useTranslations();

  return (
    <SignedOutCard
      icon={Share2}
      description={t(
        "mushaf.signedOut",
        "Sign in to share your mushaf or open one shared with you.",
      )}
      signInLabel={t("signIn", "Sign in")}
    />
  );
};
