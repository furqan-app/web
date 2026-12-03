"use client";

import { Bookmark } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { SignedOutCard } from "@/app/components/ui/SignedOutCard";

export const MarksSignedOutPrompt = () => {
  const t = useTranslations();

  return (
    <SignedOutCard
      icon={Bookmark}
      description={t("marks.signedOut", "Sign in to see your marks.")}
      signInLabel={t("signIn", "Sign in")}
    />
  );
};
