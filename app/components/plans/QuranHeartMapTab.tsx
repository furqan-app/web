"use client";

import React, { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, BookOpen, Heart, Plus, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import { Link } from "@/i18n/routing";
import { toLocaleNumeral } from "@/app/utils/i18n";
import { useMemorizationMap } from "@/app/hooks/use-memorization-map";
import { usePlans } from "@/app/hooks/use-plans";
import { useStudentWorkspace } from "@/app/contexts/StudentWorkspaceContext";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import { QuranHeartMap } from "./QuranHeartMap";
import { SurahInspector } from "./SurahInspector";
import { HeartPulsePlanDialog } from "./HeartPulsePlanDialog";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { SurfaceCard } from "@/app/components/ui/SurfaceCard";
import { cn } from "@/lib/utils";

export interface QuranHeartMapTabProps {
  grantId?: string;
  readOnly?: boolean;
  canOpenMushaf?: boolean;
  canManageHeartPulse?: boolean;
}

export function QuranHeartMapTab({
  grantId,
  readOnly = false,
  canOpenMushaf,
  canManageHeartPulse,
}: QuranHeartMapTabProps = {}) {
  const workspace = useStudentWorkspace();
  const hasHeartView = !grantId || !workspace || workspace.permissions.heartView;
  const effectiveReadOnly =
    grantId && workspace ? !workspace.permissions.heartEdit : readOnly;
  const effectiveCanOpenMushaf =
    grantId && workspace
      ? workspace.permissions.mushafMarksView
      : (canOpenMushaf ?? !grantId);
  const effectiveCanManageHeartPulse =
    grantId && workspace
      ? workspace.permissions.plansEdit && workspace.permissions.heartEdit
      : (canManageHeartPulse ?? !grantId);
  const showHeartPulse = !grantId || effectiveCanManageHeartPulse;
  const showMushafLink = !grantId || effectiveCanOpenMushaf;
  const mushafBasePath = grantId ? `/mushaf/${grantId}/pages` : undefined;

  const t = useTranslations();
  const locale = useLocale();
  const {
    memorizationMap,
    globalStats,
    isLoading,
    isError,
    refetch,
    updateBatch,
    isUpdating,
  } = useMemorizationMap({ grantId, enabled: hasHeartView });

  const { data: plans } = usePlans({
    enabled: showHeartPulse && hasHeartView,
    grantId,
  });
  const heartPulsePlan = plans?.find(
    (p) => p.template_key === "heart-pulse" && (p.status === "active" || p.status === "paused")
  );
  const [heartPulseDialogOpen, setHeartPulseDialogOpen] = useState(false);

  const [selectedSurahId, setSelectedSurahId] = useState<number>(1); // Default to Al-Fatihah
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const handleSelectSurah = (chapterId: number) => {
    setSelectedSurahId(chapterId);
    // On mobile screens, open the bottom sheet
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileSheetOpen(true);
    }
  };

  const handleUpdateBatch = (
    updates: Array<{
      page_number: number;
      status: "mastered" | "needs_review" | "unmemorized";
    }>
  ) => {
    if (effectiveReadOnly) return;
    updateBatch({
      chapter_id: selectedSurahId,
      updates,
    });
  };

  if (grantId && workspace && !workspace.permissions.heartView) {
    return (
      <EmptyStateCard
        variant="card"
        icon={<ShieldAlert className="size-5" strokeWidth={1.6} />}
        title={t("mushaf.workspace.marks.permissionDeniedTitle", {
          default: "Access unavailable",
        })}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 animate-pulse motion-reduce:animate-none">
        <div className="h-28 rounded-3xl bg-muted/50 border border-border" />
        <div className="w-full aspect-[576/600] rounded-3xl bg-muted/40 border border-border" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center rounded-3xl border border-destructive/30 bg-destructive/5 text-destructive gap-3">
        <p className="text-sm font-semibold">{t("error.title")}</p>
        <button
          onClick={() => refetch()}
          className="px-4 py-2 text-xs font-medium rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors fq-focus-ring"
        >
          {t("error.retryLink")}
        </button>
      </div>
    );
  }

  // Compact Circular / Donut Ring Geometry for 604 Physical Pages
  const R = 38;
  const C = 2 * Math.PI * R; // ~238.76
  const totalPages = 604;

  const masteredLen = (globalStats.totalMasteredPages / totalPages) * C;
  const needsReviewLen = (globalStats.totalNeedsReviewPages / totalPages) * C;

  const masteredOffset = 0;
  const needsReviewOffset = -masteredLen;

  const masteredPct = Math.round((globalStats.totalMasteredPages / totalPages) * 100);
  const needsReviewPct = Math.round((globalStats.totalNeedsReviewPages / totalPages) * 100);
  const unmemorizedPct = Math.max(0, 100 - masteredPct - needsReviewPct);

  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      {/* Main Interactive Grid / View: Heart Map on one side, Inspector + Stats Card on the other */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* Column 1: Heart Map (6 cols on desktop) */}
        <div className="lg:col-span-6 w-full flex flex-col gap-2 lg:order-1">
          <QuranHeartMap
            selectedSurahId={selectedSurahId}
            onSelectSurah={handleSelectSurah}
            memorizationMap={memorizationMap}
            className="w-full"
          />
        </div>

        {/* Column 2: Surah Inspector (desktop) + Heart Stats Card (6 cols on desktop) */}
        <div className="lg:col-span-6 w-full flex flex-col gap-3 lg:order-2">
          {/* Section 1: Desktop Surah Inspector */}
          <div className="hidden lg:block">
            <SurahInspector
              chapterId={selectedSurahId}
              surahRecords={memorizationMap[selectedSurahId]}
              onUpdateBatch={handleUpdateBatch}
              isUpdating={isUpdating}
              readOnly={effectiveReadOnly}
              showMushafLink={showMushafLink}
              mushafBasePath={mushafBasePath}
            />
          </div>

          {/* Section 2: Progress Stats Card: "حالة قلبي" / "My Heart's State" */}
          <SurfaceCard padding="sm" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between pb-1.5 border-b border-border/50">
              <h2 className="text-sm font-semibold text-foreground">
                {grantId
                  ? t("plans.student.heart.progressTitle", { default: "Memorization State" })
                  : t("heart.progressTitle")}
              </h2>
              <span className="text-[11px] text-muted-foreground font-medium">
                {toLocaleNumeral(globalStats.masteredSurahsCount, locale)} / {toLocaleNumeral(114, locale)} {t("plans.heart.inspector.surahPrefix")}
              </span>
            </div>

            {/* Donut Chart & Progress Info */}
            <div className="flex items-center gap-3.5 sm:gap-4 py-0.5">
              {/* Compact Donut Chart SVG */}
              <div className="relative size-20 sm:size-[88px] flex-none flex items-center justify-center">
                <svg className="size-full -rotate-90 transform" viewBox="0 0 100 100">
                  {/* Background Track - clearly visible neutral */}
                  <circle
                    cx="50"
                    cy="50"
                    r={R}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="9"
                    className="text-muted/60 dark:text-white/[0.12]"
                  />
                  {/* Mastered Arc */}
                  {masteredLen > 0 && (
                    <circle
                      cx="50"
                      cy="50"
                      r={R}
                      fill="none"
                      stroke="hsl(var(--primary))"
                      strokeWidth="9"
                      strokeDasharray={`${masteredLen} ${C}`}
                      strokeDashoffset={masteredOffset}
                      className="transition-all duration-500 motion-reduce:transition-none"
                    />
                  )}
                  {/* Needs Review Arc */}
                  {needsReviewLen > 0 && (
                    <circle
                      cx="50"
                      cy="50"
                      r={R}
                      fill="none"
                      stroke="hsl(var(--heart-review))"
                      strokeWidth="9"
                      strokeDasharray={`${needsReviewLen} ${C}`}
                      strokeDashoffset={needsReviewOffset}
                      className="transition-all duration-500 motion-reduce:transition-none"
                    />
                  )}
                </svg>

                {/* Center Completion Metric */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                  <span className="text-sm sm:text-base font-semibold tabular-nums text-foreground leading-none">
                    {toLocaleNumeral(globalStats.completionPercentage, locale)}٪
                  </span>
                  <span className="text-[11px] text-muted-foreground font-medium mt-0.5 leading-none">
                    {t("plans.heart.stats.completion")}
                  </span>
                </div>
              </div>

              {/* Progress Bar & Colors with Percentages */}
              <div className="flex-1 flex flex-col gap-2 min-w-0">
                {/* Global Mushaf Progress Bar */}
                <div className="flex flex-col gap-1">
                  <div className="w-full h-2 rounded-full bg-muted/60 dark:bg-white/[0.08] overflow-hidden flex">
                    {globalStats.totalMasteredPages > 0 && (
                      <div
                        style={{ width: `${(globalStats.totalMasteredPages / 604) * 100}%` }}
                        className="bg-primary h-full transition-all duration-300 motion-reduce:transition-none"
                      />
                    )}
                    {globalStats.totalNeedsReviewPages > 0 && (
                      <div
                        style={{ width: `${(globalStats.totalNeedsReviewPages / 604) * 100}%` }}
                        className="bg-heart-review h-full transition-all duration-300 motion-reduce:transition-none"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-medium">
                    <span>
                      {toLocaleNumeral(globalStats.totalPagesMemorized, locale)} / {toLocaleNumeral(604, locale)} {t("plans.heart.stats.pagesMemorized")}
                    </span>
                    <span>
                      {t("plans.heart.stats.pagesRemaining", {
                        count: toLocaleNumeral(604 - globalStats.totalPagesMemorized, locale),
                      })}
                    </span>
                  </div>
                </div>

                {/* Clean 3-State Legend based on physical page coverage */}
                <div className="pt-1.5 border-t border-border/50 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1.5 truncate">
                    <span className="size-2 rounded-full bg-primary flex-none" />
                    <span className="font-medium text-foreground">
                      {toLocaleNumeral(masteredPct, locale)}٪
                    </span>
                    <span className="truncate">{t("plans.heart.legend.mastered")}</span>
                  </span>
                  <span className="flex items-center gap-1.5 truncate">
                    <span className="size-2 rounded-full bg-heart-review flex-none" />
                    <span className="font-medium text-foreground">
                      {toLocaleNumeral(needsReviewPct, locale)}٪
                    </span>
                    <span className="truncate">{t("plans.heart.legend.needsReview")}</span>
                  </span>
                  <span className="flex items-center gap-1.5 truncate">
                    <span className="size-2 rounded-full bg-muted-foreground/40 flex-none" />
                    <span className="font-medium text-foreground">
                      {toLocaleNumeral(unmemorizedPct, locale)}٪
                    </span>
                    <span className="truncate">{t("plans.heart.legend.unmemorized")}</span>
                  </span>
                </div>
              </div>
            </div>
          </SurfaceCard>

          {/* Section 3: Dedicated Heart Pulse Wird Card */}
          {showHeartPulse && (
            <SurfaceCard padding="sm" className="flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <span className="grid place-items-center size-9 rounded-xl bg-accent/60 border border-primary/25 text-accent-foreground flex-none mt-0.5">
                  <Heart className="size-[18px]" strokeWidth={1.75} />
                </span>
                <div className="flex flex-col min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">
                      {t("plans.heartPulse.cardTitle", { default: "ورد نبض القلب الذكي" })}
                    </h3>
                    {heartPulsePlan && (
                      <span
                        className={cn(
                          "text-[11px] font-medium px-2 py-0.5 rounded-full",
                          heartPulsePlan.status === "active"
                            ? "text-accent-foreground bg-accent/60 border border-primary/25"
                            : "text-muted-foreground bg-muted",
                        )}
                      >
                        {heartPulsePlan.status === "active"
                          ? t("plans.status.active", { default: "نشط" })
                          : t("plans.status.paused", { default: "متوقف" })}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
                    {heartPulsePlan
                      ? heartPulsePlan.name ||
                        (grantId
                          ? t("plans.student.heartPulse.activeDesc", {
                              default: "Daily plan based on the student's memorization state.",
                            })
                          : t("plans.heartPulse.activeDesc", {
                              default: "خطة يومية مبنية على نبض صدرك وحفظك في القلب القرآني.",
                            }))
                      : grantId
                        ? t("plans.student.heartPulse.bannerHint", {
                            default: "Create a tailored plan from the student's memorization map.",
                          })
                        : t("plans.heartPulse.bannerHint", {
                            default: "أنشئ خطة مخصصة للحفظ والمراجعة مبنية على نبض صدرك.",
                          })}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {heartPulsePlan && (
                  <Link
                    href={grantId ? `/mushaf/${grantId}/plans` : "/plans"}
                    className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-medium text-xs sm:text-[13px] transition-colors flex items-center justify-center gap-1.5 fq-focus-ring active:scale-[0.98] cursor-pointer"
                  >
                    <BookOpen className="size-4" strokeWidth={1.75} />
                    <span>{t("plans.heartPulse.goToWird", { default: "الذهاب إلى ورد اليوم" })}</span>
                    <ArrowRight className="size-3.5 rtl:rotate-180" />
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setHeartPulseDialogOpen(true)}
                  className={cn(
                    "min-h-[40px] px-3.5 py-2 rounded-xl font-medium text-xs sm:text-[13px] transition-colors flex items-center justify-center gap-1.5 fq-focus-ring active:scale-[0.98] cursor-pointer",
                    heartPulsePlan
                      ? "border border-border bg-background hover:bg-accent hover:text-accent-foreground text-foreground"
                      : "flex-1 bg-accent/60 text-accent-foreground hover:bg-accent border border-primary/25"
                  )}
                >
                  {heartPulsePlan ? (
                    <SlidersHorizontal className="size-3.5" strokeWidth={1.75} />
                  ) : (
                    <Plus className="size-4" strokeWidth={2} />
                  )}
                  <span>
                    {heartPulsePlan
                      ? t("plans.heartPulse.editButton", { default: "تعديل الورد" })
                      : t("plans.heartPulse.createButton", { default: "إنشاء ورد القلب" })}
                  </span>
                </button>
              </div>
            </SurfaceCard>
          )}
        </div>
      </div>

      {/* Heart Pulse Plan Dialog */}
      {showHeartPulse && (
        <HeartPulsePlanDialog
          open={heartPulseDialogOpen}
          onOpenChange={setHeartPulseDialogOpen}
          memorizationMap={memorizationMap}
          isLoadingMap={isLoading}
          existingPlan={heartPulsePlan}
          grantId={grantId}
        />
      )}

      {/* Mobile Bottom Sheet Inspector */}
      <div className="lg:hidden">
        <Sheet open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
          <SheetContent
            side="bottom"
            hideDefaultClose
            className="min-h-[48dvh] max-h-[88dvh] flex flex-col p-0 gap-0 overflow-hidden"
          >
            {/* Centered header with borderless close button */}
            <div data-sheet-drag-header="true" className="shrink-0 flex items-center justify-between gap-2 px-4 pt-1 pb-3 border-b fq-chrome-divider">
              <span className="size-9 shrink-0" aria-hidden="true" />
              <SheetTitle className="flex-1 truncate text-center text-[15px] font-semibold text-foreground">
                {t("plans.heart.inspector.sheetTitle")}
              </SheetTitle>
              <SheetClose className="fq-chrome-btn fq-focus-ring size-9 shrink-0">
                <X className="size-[18px]" strokeWidth={1.8} />
                <span className="sr-only">{t("close")}</span>
              </SheetClose>
            </div>
            <SheetDescription className="sr-only">
              {t("plans.heart.inspector.sheetDescription")}
            </SheetDescription>
            <div className="min-h-0 flex-1 overflow-y-auto fq-scroll-nice px-5 sm:px-6 pt-4 pb-[max(1.5rem,calc(1rem+env(safe-area-inset-bottom,0px)))]">
              <SurahInspector
                chapterId={selectedSurahId}
                surahRecords={memorizationMap[selectedSurahId]}
                onUpdateBatch={handleUpdateBatch}
                isUpdating={isUpdating}
                variant="embedded"
                readOnly={effectiveReadOnly}
                showMushafLink={showMushafLink}
                mushafBasePath={mushafBasePath}
              />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
};
