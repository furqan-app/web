"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Check, Loader2, Pause, Play, RotateCw } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/routing";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { PLAN_TRACK_UI, PLAN_ACTIVITY_UI } from "@constants/plan-ui";
import type { TrackAssignment } from "@/app/lib/plans/engine";
import { planPlaybackSessionId } from "@/app/lib/plans/assignment-range";
import { useRecitation } from "@/app/contexts/RecitationContext";
import { usePageVerseBounds } from "@hooks/use-page-verse-bounds";
import { usePlanVerseIndex } from "@hooks/use-plan-verse-index";
import { fetchChapters } from "@/app/utils/recitation-api";
import { formatVerseRange } from "@/app/lib/plans/ui-helpers";
import { useSession } from "next-auth/react";
import { getLocalDateString } from "@/app/server/actions/plans";
import { isAutoWritten, clearAutoWritten } from "@/app/lib/plans/auto-write-log";
import { useReaderNavigation, handleReaderJump } from "@/app/contexts/ReaderNavigationContext";
import { cn } from "@/lib/utils";

type Props = {
  /** Owning plan — with trackKey, forms this row's playback session identity. */
  planId: number;
  planName?: string | null;
  assignment: TrackAssignment;
  /** Check off when not yet completed, undo the check-off when it is. */
  onToggle: () => void;
  isPending: boolean;
  disabled: boolean;
  /** Optional callback fired when navigating to an assignment's page (e.g. to close a parent sheet). */
  onNavigate?: () => void;
  /** When set, scopes links to the shared student workspace and skips viewer auto-write logs. */
  grantId?: string;
  /** When true, renders a read-only completion status instead of a toggle button. */
  readOnly?: boolean;
  /** When false, renders the row without a link to the mushaf reader. Defaults to true. */
  canOpenMushaf?: boolean;
  /** Disables toggling this specific track (e.g. heart-pulse hifz/motafallit without heartEdit). */
  disableToggle?: boolean;
  /** Suppresses the inline planName label beside track pills when the parent already groups rows under a plan heading. */
  hidePlanName?: boolean;
};

const formatRange = (start: number, end: number, locale: string) =>
  start === end
    ? toLocaleNumeral(start, locale)
    : `${toLocaleNumeral(start, locale)}–${toLocaleNumeral(end, locale)}`;

// One track's today-assignment: icon + label + page range + check-off. Shared
// between the hub's MyPlansList and the reader's PlansWidget sheet so the two
// surfaces never drift apart.
export const PlanAssignmentRow = ({
  planId,
  planName,
  assignment,
  onToggle,
  isPending,
  disabled,
  onNavigate,
  grantId,
  readOnly = false,
  canOpenMushaf = true,
  disableToggle = false,
  hidePlanName = false,
}: Props) => {
  const t = useTranslations();
  const locale = useLocale();
  const { jumpTo } = useReaderNavigation();
  const { activeOverride, status, play, togglePlayPause } = useRecitation();
  const { data: session } = useSession();
  const userId = (session?.user as { id?: number } | undefined)?.id;
  const todayDate = getLocalDateString();
  const isAuto =
    !grantId &&
    assignment.completed &&
    isAutoWritten(userId, planId, assignment.trackKey, todayDate);

  const handleToggle = () => {
    if (!grantId && assignment.completed && isAuto) {
      clearAutoWritten(userId, planId, assignment.trackKey, todayDate);
    }
    onToggle();
  };

  const trackUi = PLAN_TRACK_UI[assignment.trackKey];
  const activityUi = PLAN_ACTIVITY_UI[assignment.activity];
  const Icon =
    assignment.trackKey === "custom"
      ? (activityUi?.icon ?? trackUi?.icon)
      : (trackUi?.icon ?? activityUi?.icon);

  const { rangeStart, rangeEnd } = assignment;
  const isVerseUnit = assignment.unit === "verse";
  const isListen = assignment.activity === "listen";
  const isSinglePage = rangeStart === rangeEnd;
  const sessionId = planPlaybackSessionId(planId, assignment.trackKey);

  // Verse-unit ranges display as surah:verse and deep-link to the page the
  // *start* verse falls on — resolved client-side from the same static
  // assets the engine uses server-side (ADR 0038), not re-derived here.
  // Gated: page-unit rows (the majority) never fetch/build the index.
  const verseIndex = usePlanVerseIndex({ enabled: isVerseUnit });
  const { data: chapters } = useQuery({
    queryKey: ["quran-chapters"],
    queryFn: fetchChapters,
    staleTime: Infinity,
    enabled: isVerseUnit,
  });
  const linkPage = isVerseUnit ? verseIndex.data?.pageOf(rangeStart) : rangeStart;
  // While the verse index is still loading (or failed), a verse-unit row has
  // no reliable page to link to — never guess by treating the raw ordinal as
  // a page number.
  const linkReady = !isVerseUnit || linkPage !== undefined;

  // Page-unit tracks resolve playback bounds via /bounds (page -> verse
  // range); verse-unit tracks already ARE verse ordinals, so bounds come
  // straight from the verse index instead — no /bounds call needed.
  const startBounds = usePageVerseBounds(rangeStart, { enabled: isListen && !isVerseUnit });
  const endBounds = usePageVerseBounds(rangeEnd, {
    enabled: isListen && !isSinglePage && !isVerseUnit,
  });

  // Whichever query supplies the range's END bounds — the same one as the
  // start when the assignment is a single page (no second request fired).
  const endBoundsQuery = isSinglePage ? startBounds : endBounds;

  const verseUnitBounds = (() => {
    if (!isListen || !isVerseUnit) return null;
    const firstVerseKey = verseIndex.data?.verseKeyOf(rangeStart);
    const lastVerseKey = verseIndex.data?.verseKeyOf(rangeEnd);
    if (!firstVerseKey || !lastVerseKey) return null;
    return { firstVerseKey, lastVerseKey, lastChapterId: Number(lastVerseKey.split(":")[0]) };
  })();

  const bounds = isVerseUnit
    ? verseUnitBounds
    : startBounds.data && endBoundsQuery.data
      ? {
          firstVerseKey: startBounds.data.firstVerseKey,
          lastVerseKey: endBoundsQuery.data.lastVerseKey,
          lastChapterId: endBoundsQuery.data.lastChapterId,
        }
      : null;
  // A failed /bounds fetch (or verse-index fetch) must not spin forever —
  // surface it as a retry affordance instead.
  const [playFailed, setPlayFailed] = useState(false);

  useEffect(() => {
    setPlayFailed(false);
  }, [assignment.rangeStart, assignment.rangeEnd, assignment.completed]);

  const boundsError = isListen && (isVerseUnit ? verseIndex.isError : startBounds.isError || endBoundsQuery.isError);
  const hasError = boundsError || playFailed;
  const boundsLoading = isListen && !bounds && !boundsError;

  // Identity, not page overlap: an unrelated session (player bar, MarkModal)
  // drifting into this row's pages is not this row's session, and two
  // overlapping listen rows must never both claim "active".
  const isActiveRow = isListen && status !== "idle" && activeOverride?.id === sessionId;
  const isRowPlaying = isActiveRow && status === "playing";
  const isRowLoading = boundsLoading || (isActiveRow && status === "loading");

  // Verse-unit: "surah ayah–ayah" or "surah:verse–surah:verse" (falls back
  // to localized raw keys while chapters load, or raw ordinal range while
  // the verse index loads). Page-unit: "Page N–M", unchanged.
  const formatRangeText = (start: number, end: number) => {
    if (!isVerseUnit) return `${t("page", "Page")} ${formatRange(start, end, locale)}`;
    const s = verseIndex.data?.verseKeyOf(start);
    const e = verseIndex.data?.verseKeyOf(end);
    return s && e ? formatVerseRange(s, e, locale, chapters) : formatRange(start, end, locale);
  };
  const rangeLabel = formatRangeText(assignment.rangeStart, assignment.rangeEnd);

  const handlePlayTap = async () => {
    if (isRowLoading) return;
    if (boundsError) {
      if (isVerseUnit) verseIndex.refetch();
      else {
        startBounds.refetch();
        if (!isSinglePage) endBounds.refetch();
      }
      return;
    }
    if (!bounds) return;
    if (isActiveRow && (status === "playing" || status === "paused")) {
      togglePlayPause();
      return;
    }
    setPlayFailed(false);
    const trackLabel = planName || (trackUi ? t(trackUi.labelKey, trackUi.defaultLabel) : assignment.trackKey);
    const success = await play(bounds.firstVerseKey, {
      stopVerseKey: bounds.lastVerseKey,
      stopChapterId: bounds.lastChapterId,
      rangeRepeatCount: assignment.repetitions ?? 1,
      id: sessionId,
      label: `${trackLabel} (${rangeLabel})`,
    });
    if (!success) {
      setPlayFailed(true);
    }
  };

  return (
    <div className="flex min-h-[56px] items-center gap-2 px-3.5 py-2.5">

      {(() => {
        const isCustomNamed = assignment.trackKey === "custom" && Boolean(planName);
        const activityUi = PLAN_ACTIVITY_UI[assignment.activity];
        const primaryTitle =
          isCustomNamed && hidePlanName && activityUi
            ? t(activityUi.labelKey, activityUi.defaultLabel)
            : isCustomNamed
              ? planName!
              : (trackUi ? t(trackUi.labelKey, trackUi.defaultLabel) : assignment.trackKey);
        // Same shape as the marks Data row: kind pill (neutral, icon + label)
        // with its details beside it, then the content line — here the range.
        const content = (
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex min-h-7 min-w-0 items-center gap-2">
              <span className="flex h-7 min-w-0 items-center gap-1.5 rounded-full bg-foreground/[0.06] pe-2.5 ps-2 dark:bg-foreground/10">
                {Icon ? (
                  <Icon className="size-3.5 flex-none text-muted-foreground" strokeWidth={2} aria-hidden />
                ) : null}
                <span className="truncate text-[13px] font-medium text-foreground">{primaryTitle}</span>
              </span>
              {planName && !isCustomNamed && !hidePlanName ? (
                <span className="min-w-0 truncate text-xs text-muted-foreground">{planName}</span>
              ) : null}
              {isAuto ? (
                <span
                  data-testid="auto-recorded-badge"
                  title={t(
                    "plans.detection.autoRecordedHint",
                    "This entry was automatically recorded based on your reading or listening.",
                  )}
                  className="flex-none rounded-full bg-foreground/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground dark:bg-foreground/10"
                >
                  {t("plans.detection.autoRecordedBadge", "Auto-recorded")}
                </span>
              ) : null}
            </span>
            <span className="truncate text-[13px] text-foreground">
              {rangeLabel}
              {assignment.repetitions ? (
                <span className="ms-1.5 text-xs text-muted-foreground">
                  (×{toLocaleNumeral(assignment.repetitions, locale)})
                </span>
              ) : null}
              {playFailed ? (
                <span className="ms-1.5 text-xs font-medium text-destructive">
                  {t("plans.playback.failed", "Playback failed")}
                </span>
              ) : null}
            </span>
            {assignment.completed && assignment.next ? (
              <span className="text-[11px] text-muted-foreground">
                {t("plans.nextAssignment", "Next")}:{" "}
                {formatRangeText(assignment.next.rangeStart, assignment.next.rangeEnd)}
                {assignment.next.repetitions
                  ? ` (×${toLocaleNumeral(assignment.next.repetitions, locale)})`
                  : ""}
              </span>
            ) : null}
          </div>
        );
        // Not yet resolvable to a real page (verse index still loading/
        // errored) or reader access disabled — render inert rather than link.
        const pageHref = grantId
          ? `/mushaf/${grantId}/pages/${linkPage}`
          : `/pages/${linkPage}`;
        return linkReady && canOpenMushaf ? (
          <Link
            href={pageHref}
            locale={locale}
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                onNavigate?.();
              }
              if (!grantId) {
                handleReaderJump(e, jumpTo, linkPage!);
              }
            }}
            className="flex min-w-0 flex-1"
          >
            {content}
          </Link>
        ) : (
          content
        );
      })()}

      {isListen ? (
        <button
          type="button"
          onClick={handlePlayTap}
          // Offline blocks STARTING playback (needs /bounds + QDC audio) but
          // must not block pausing a session that's already running on
          // buffered audio.
          disabled={(disabled && !isActiveRow) || isRowLoading}
          aria-label={
            isRowLoading
              ? t("plans.playback.loading", "Loading")
              : hasError
                ? t("plans.playback.retry", "Retry loading")
                : isRowPlaying
                  ? t("plans.playback.pause", "Pause")
                  : t("plans.playback.play", "Play")
          }
          // 44px hit area around a 36px neutral circle; sits beside the check-off.
          className="fq-focus-ring group/play -m-1 grid size-11 flex-none place-items-center rounded-full disabled:cursor-default disabled:opacity-50"
        >
          <span
            className={cn(
              "grid size-9 place-items-center rounded-full transition-colors",
              hasError
                ? "bg-destructive/10 text-destructive group-hover/play:bg-destructive/20"
                : "bg-foreground/[0.06] text-foreground group-hover/play:bg-foreground/[0.1] dark:bg-foreground/10 dark:group-hover/play:bg-foreground/[0.15]"
            )}
          >
            {isRowLoading ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
            ) : hasError ? (
              <RotateCw className="size-4" strokeWidth={1.7} />
            ) : isRowPlaying ? (
              <Pause className="size-4" strokeWidth={1.7} />
            ) : (
              <Play className="size-4" strokeWidth={1.7} />
            )}
          </span>
        </button>
      ) : null}

      {readOnly || disableToggle ? (
        <span
          aria-label={
            assignment.completed
              ? t("plans.status.completed", "Completed")
              : t("plans.dashboard.streaks.pendingToday", "Pending today")
          }
          className={cn(
            "grid flex-none place-items-center size-7 rounded-full",
            assignment.completed
              ? "bg-primary text-primary-foreground"
              : "border-[1.5px] border-foreground/20 bg-transparent",
          )}
        >
          {assignment.completed ? (
            <Check className="size-3.5 text-primary-foreground" strokeWidth={2.8} />
          ) : null}
        </span>
      ) : (
        <button
          type="button"
          data-testid="plan-assignment-toggle"
          onClick={handleToggle}
          disabled={disabled || isPending}
          aria-label={
            assignment.completed
              ? t("plans.undoCheckOff", "Undo check-off")
              : t("plans.checkOff", "Check off")
          }
          aria-pressed={assignment.completed}
          // 44px hit area around a 28px circle (iOS Reminders-style check).
          className="fq-focus-ring group/check -m-2 grid size-11 flex-none place-items-center rounded-full disabled:cursor-default"
        >
          <span
            className={cn(
              "grid size-7 place-items-center rounded-full transition-colors duration-200",
              assignment.completed
                ? "bg-primary"
                : "border-[1.5px] border-foreground/25 group-hover/check:border-primary/60 group-disabled/check:group-hover/check:border-foreground/25",
            )}
          >
            {assignment.completed ? (
              <Check className="size-3.5 text-primary-foreground" strokeWidth={2.8} />
            ) : null}
          </span>
        </button>
      )}
    </div>
  );
};
