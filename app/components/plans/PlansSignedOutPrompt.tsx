"use client";

import { Target } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import { SignedOutCard } from "@/app/components/ui/SignedOutCard";

interface PlansSignedOutPromptProps {
  descriptionKey?: string;
  defaultDescription?: string;
}

export function PlansSignedOutPrompt({
  descriptionKey = "plans.signedOut",
  defaultDescription = "Sign in to see your daily awrad and learning plans.",
}: PlansSignedOutPromptProps) {
  const t = useTranslations();

  return (
    <SignedOutCard
      icon={Target}
      description={t(descriptionKey, defaultDescription)}
      signInLabel={t("signIn", "Sign in")}
    />
  );
}
