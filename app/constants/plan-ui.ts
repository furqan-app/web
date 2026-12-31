/**
 * UI-only display metadata for the plan engine (ADR 0030) — i18n keys and
 * icons for templates/tracks/activities. Kept out of app/constants/plans.ts
 * so the engine-facing template shape stays pure (no UI concerns).
 */

import {
  BookOpen,
  Brain,
  Castle,
  Headphones,
  Heart,
  RotateCcw,
  RefreshCw,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import type { PlanActivity } from "@/app/constants/plans";

export const PLAN_TEMPLATE_UI: Record<
  string,
  { labelKey: string; defaultLabel: string; descriptionKey: string; defaultDescription: string; icon: LucideIcon }
> = {
  "daily-wird": {
    labelKey: "plans.templates.dailyWird.label",
    defaultLabel: "Daily Wird — Reading",
    descriptionKey: "plans.templates.dailyWird.description",
    defaultDescription: "Read N pages a day, cycling the whole mushaf.",
    icon: BookOpen,
  },
  "listening-wird": {
    labelKey: "plans.templates.listeningWird.label",
    defaultLabel: "Daily Wird — Listening",
    descriptionKey: "plans.templates.listeningWird.description",
    defaultDescription: "Listen to N pages a day, cycling the whole mushaf.",
    icon: Headphones,
  },
  "memorizing-wird": {
    labelKey: "plans.templates.memorizingWird.label",
    defaultLabel: "Daily Wird — Memorization",
    descriptionKey: "plans.templates.memorizingWird.description",
    defaultDescription: "Memorize N pages a day, cycling the whole mushaf.",
    icon: Brain,
  },
  "reviewing-wird": {
    labelKey: "plans.templates.reviewingWird.label",
    defaultLabel: "Daily Wird — Review",
    descriptionKey: "plans.templates.reviewingWird.description",
    defaultDescription: "Review N pages a day, cycling the whole mushaf.",
    icon: RotateCcw,
  },
  husun: {
    labelKey: "plans.templates.husun.label",
    defaultLabel: "Al-Husun Al-Khamsa",
    descriptionKey: "plans.templates.husun.description",
    defaultDescription: "A structured 5-track memorization program.",
    icon: Castle,
  },
  custom: {
    labelKey: "plans.templates.custom.label",
    defaultLabel: "Custom wird",
    descriptionKey: "plans.templates.custom.description",
    defaultDescription: "A personalized goal with custom range and cadence.",
    icon: Sparkles,
  },
  "heart-pulse": {
    labelKey: "plans.templates.heartPulse.label",
    defaultLabel: "Heart Pulse",
    descriptionKey: "plans.templates.heartPulse.description",
    defaultDescription: "A smart multi-track wird based on your heart's memorization state.",
    icon: Heart,
  },
};

export const PLAN_TRACK_UI: Record<string, { labelKey: string; defaultLabel: string; icon: LucideIcon }> = {
  reading: { labelKey: "plans.tracks.reading", defaultLabel: "Reading", icon: BookOpen },
  listening: { labelKey: "plans.tracks.listening", defaultLabel: "Listening", icon: Headphones },
  memorizing: { labelKey: "plans.tracks.memorizing", defaultLabel: "Memorizing", icon: Brain },
  reviewing: { labelKey: "plans.tracks.reviewing", defaultLabel: "Reviewing", icon: RotateCcw },
  tilawa: { labelKey: "plans.tracks.tilawa", defaultLabel: "القراءة المستمرة", icon: BookOpen },
  hifz: { labelKey: "plans.tracks.hifz", defaultLabel: "الحفظ الجديد", icon: Brain },
  tahdeer: { labelKey: "plans.tracks.tahdeer", defaultLabel: "التحضير", icon: Headphones },
  qareeb: { labelKey: "plans.tracks.qareeb", defaultLabel: "مراجعة القريب", icon: RotateCcw },
  baeed: { labelKey: "plans.tracks.baeed", defaultLabel: "مراجعة البعيد", icon: RefreshCw },
  motafallit: { labelKey: "plans.tracks.motafallit", defaultLabel: "مراجعة المتفلت", icon: RotateCcw },
  custom: { labelKey: "plans.templates.custom.label", defaultLabel: "Custom wird", icon: Sparkles },
};

// `icon` stands in for the generic custom-wird sparkle, so a list of custom
// wirds reads by what each one asks for (read / listen / memorize / review).
export const PLAN_ACTIVITY_UI: Record<
  PlanActivity,
  { labelKey: string; defaultLabel: string; icon: LucideIcon }
> = {
  read: { labelKey: "plans.activities.read", defaultLabel: "Read", icon: BookOpen },
  listen: { labelKey: "plans.activities.listen", defaultLabel: "Listen", icon: Headphones },
  memorize: { labelKey: "plans.activities.memorize", defaultLabel: "Memorize", icon: Brain },
  review: { labelKey: "plans.activities.review", defaultLabel: "Review", icon: RotateCcw },
};
