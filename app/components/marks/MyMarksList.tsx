"use client";

import { useEffect, useState, MouseEvent, useSyncExternalStore } from "react";
import { useLocale } from "next-intl";
import { signIn, useSession } from "next-auth/react";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  List,
  LogIn,
  Trash2,
  X,
} from "lucide-react";
import { Link } from "@/i18n/routing";
import useTranslations from "@hooks/use-translations";
import { toLocaleNumeral } from "@utils/i18n";
import { useAllMarks } from "@hooks/use-all-marks";
import { useMarksSync } from "@/app/hooks/use-marks-sync";
import { clearDroppedMarks } from "@/app/lib/marks/sync";
import {
  tombstoneLocalMark,
  getOwnerSnapshot,
  getServerOwnerSnapshot,
  subscribe as subscribeStore,
  type LocalMark,
} from "@/app/lib/marks/store";
import {
  MARK_CATEGORIES,
  COMMENT_PREVIEW_CHAR_LIMIT,
  markKey,
} from "@constants/marks";
import { isStandaloneDisplayMode, isNativePlatform } from "@/app/utils/platform";
import { nativeGoogleSignIn } from "@/app/lib/shell/native-signin";
import { useOnlineStatus } from "@/app/hooks/use-online-status";
import { evaluateMarkModalGates } from "@/app/lib/marks/gates";
import { MarksSignedOutPrompt } from "./MarksSignedOutPrompt";
import { SurahNumberStar } from "@/app/components/SurahListItem";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import { cn } from "@/lib/utils";

const commentPreview = (comment: string) =>
  comment.length > COMMENT_PREVIEW_CHAR_LIMIT
    ? `${comment.slice(0, COMMENT_PREVIEW_CHAR_LIMIT)}…`
    : comment;

const categoryByKey = Object.fromEntries(
  MARK_CATEGORIES.map((c) => [c.key, c])
);

// "All" + one filter per category. Icons stay monochrome: category colour
// belongs to the reader highlight, not to this list.
const FILTERS: Array<{
  key: string;
  labelKey: string;
  defaultLabel: string;
  icon?: LucideIcon;
}> = [
  { key: "all", labelKey: "marks.allLabel", defaultLabel: "All" },
  ...MARK_CATEGORIES.map((c) => ({
    key: c.key,
    labelKey: c.labelKey,
    defaultLabel: c.defaultLabel,
    icon: c.icon,
  })),
];

// "3 days ago" style stamp for the comment footer, in the locale's numerals.
const relativeTime = (ms: number, locale: string) => {
  const rtf = new Intl.RelativeTimeFormat(locale === "ar" ? "ar-u-nu-arab" : locale, { numeric: "auto" });
  const seconds = Math.round((ms - Date.now()) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(0, "minute");
};

// First letter of the name, skipping the Arabic article "ال" so
// "الشيخ أحمد" reads "ش" rather than a bare alef.
const nameInitial = (name: string) => {
  const first = name.trim().split(/\s+/)[0] ?? "";
  const word = first.startsWith("ال") && first.length > 2 ? first.slice(2) : first;
  return word.charAt(0).toUpperCase();
};

// Social-style comment: initial avatar, a bubble with author + text, and a
// time stamp under it. Foreign authors (grant holders, ADR 0012) keep their
// own name; your own marks read as you.
const MarkComment = ({
  comment,
  authorName,
  updatedAt,
  locale,
}: {
  comment: string;
  authorName: string;
  updatedAt: number;
  locale: string;
}) => (
  <span className="flex items-start gap-2">
    {/* The author is secondary here: it lives in a hover tooltip on the avatar
        and in the link's accessible name, avoiding a nested focusable inside <a>. */}
    <span className="group/avatar relative flex-none rounded-full">
      <span
        aria-hidden
        className="grid size-7 place-items-center rounded-full bg-primary text-[11px] font-medium text-primary-foreground"
      >
        {nameInitial(authorName)}
      </span>
      <span className="sr-only">{authorName}</span>
      <span
        aria-hidden
        className="pointer-events-none absolute bottom-full start-0 z-10 mb-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] capitalize text-background opacity-0 shadow-sm transition-opacity duration-150 group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100"
      >
        <bdi>{authorName}</bdi>
      </span>
    </span>
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <span className="w-fit min-w-0 max-w-full rounded-2xl rounded-ss-md bg-foreground/[0.06] px-3 py-1.5 dark:bg-foreground/10">
        <span className="line-clamp-2 text-[13px] leading-relaxed text-foreground">
          <bdi>{commentPreview(comment)}</bdi>
        </span>
      </span>
      {updatedAt ? (
        <time dateTime={new Date(updatedAt).toISOString()} className="px-3 text-[11px] text-muted-foreground">
          {relativeTime(updatedAt, locale)}
        </time>
      ) : null}
    </span>
  </span>
);

type SurahGroup = {
  // Surah number from the mark's location ("s:v[:w]"); null when unparsable.
  chapterId: number | null;
  chapterNameSimple: string;
  chapterNameArabic: string;
  items: Array<LocalMark>;
};

/**
 * Groups already sorted marks by surah. Natural reading order is preserved.
 * Fallbacks are provided if denormalized chapter names are missing.
 */
const groupBySurah = (items: Array<LocalMark>): Array<SurahGroup> => {
  const groups: Array<SurahGroup> = [];

  for (const item of items) {
    const last = groups[groups.length - 1];
    const itemChapter =
      item.chapter_name_simple ||
      item.chapter_name_arabic ||
      `Page ${item.page_number}`;

    if (!last || last.chapterNameSimple !== itemChapter) {
      const chapterId = Number.parseInt(item.marked_id.split(":")[0], 10);
      groups.push({
        chapterId: chapterId >= 1 && chapterId <= 114 ? chapterId : null,
        chapterNameSimple: item.chapter_name_simple || itemChapter,
        chapterNameArabic: item.chapter_name_arabic || itemChapter,
        items: [item],
      });
    } else {
      last.items.push(item);
    }
  }

  return groups;
};

// Skeleton mirrors the real row's shape inside one group surface, so the
// loading state does not restructure the page the moment data lands.
const MarkRowSkeleton = () => (
  <div className="flex animate-pulse flex-col gap-2 px-4 py-3.5">
    <div className="h-5 w-48 rounded bg-muted" />
    <div className="h-3 w-28 rounded bg-muted" />
  </div>
);

// Empty states are designed here rather than left as a bare centred sentence.
const MarksEmptyState = ({
  title,
  hint,
}: {
  title: string;
  hint?: string;
}) => (
  <EmptyStateCard
    variant="group"
    icon={<Bookmark className="size-5" strokeWidth={1.6} />}
    title={title}
    hint={hint}
  />
);

export const MyMarksList = () => {
  const t = useTranslations();
  const locale = useLocale();
  const [active, setActive] = useState("all");

  const { data: session, status } = useSession();
  // No server session seed: the /marks route is a static precached shell (ADR
  // 0014 Addendum 10, #591), so the live session resolves here client-side.
  const sessionUser =
    status === "authenticated" ? session?.user : undefined;

  const ownerStamp = useSyncExternalStore(
    subscribeStore,
    getOwnerSnapshot,
    getServerOwnerSnapshot
  );

  // Same rule as use-marks: no author, or the author is this device's owner.
  const viewerId = Number(ownerStamp);
  const isOwnMark = (mark: LocalMark) =>
    mark.from_user === undefined || mark.from_user === viewerId;

  const [isStandalone, setIsStandalone] = useState(() =>
    typeof window !== "undefined" ? isStandaloneDisplayMode() : false
  );
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    setIsStandalone(isStandaloneDisplayMode());
  }, []);

  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;

  const { canMark } = evaluateMarkModalGates({
    sessionUser,
    ownerStamp,
    isOffline,
    isStandalone,
  });

  const { marks, totalCount, hasMore, loadMore, isLoading } =
    useAllMarks(active);
  const { status: syncStatus, droppedMarks } = useMarksSync();

  // The route is static with no server session seed (ADR 0014 Addendum 10,
  // #591): while the live session is still resolving *online*, hold the
  // loading skeleton — never the signed-out prompt — so the online signed-in
  // path keeps its no-flash behavior. Offline the session fetch never resolves
  // to authenticated, so the sticky owner stamp decides immediately (gates.ts:
  // offline isSignedIn is stamp !== "guest") — otherwise every offline cold
  // launch would sit on skeleton until the ~3s session abort. The prompt below
  // only renders post-load (or immediately offline), which is the state
  // word-marking.spec.ts pins for signed-out visitors.
  const sessionPending = status === "loading" && !isOffline;
  if (isMounted && !sessionPending && !canMark) {
    return <MarksSignedOutPrompt />;
  }

  const handleRemove = (e: MouseEvent<HTMLButtonElement>, mark: LocalMark) => {
    e.preventDefault();
    e.stopPropagation();

    // Local-first removal: write tombstone immediately and sync in background
    tombstoneLocalMark(mark.marked_type, mark.marked_id, {
      page_number: mark.page_number,
      category: mark.category,
      comment: mark.comment,
      snippet: mark.snippet,
      chapter_name_simple: mark.chapter_name_simple,
      chapter_name_arabic: mark.chapter_name_arabic,
      verse_number: mark.verse_number,
      from_user: mark.from_user,
      author_name: mark.author_name,
    });
    void import("@/app/lib/marks/sync").then(({ syncMarks }) => syncMarks());
  };

  const renderFailureAlerts = () => (
    <>
      {/* 401 Session expired warning banner (#547 / #551) */}
      {syncStatus === "session-expired" && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="size-4 flex-none text-warning" strokeWidth={1.9} />
            <p className="text-[13px] font-medium text-foreground">
              {t("marks.sessionExpired", "Session expired — sign in to sync your marks.")}
            </p>
          </div>
          <button
            onClick={() => {
              // Inside the native shell sign-in uses native Google Credential Manager (ADR 0075); elsewhere next-auth signIn runs.
              if (isNativePlatform()) {
                void nativeGoogleSignIn();
              } else {
                signIn("google");
              }
            }}
            className="fq-focus-ring flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-transform duration-150 active:scale-95 flex-none"
          >
            <LogIn className="size-3.5" strokeWidth={1.8} />
            {t("signIn", "Sign in")}
          </button>
        </div>
      )}

      {/* 422 Permanently failed dropped marks warning banner (#547 / #551) */}
      {droppedMarks.length > 0 && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="size-4 flex-none text-destructive" strokeWidth={1.9} />
            <p className="text-[13px] font-medium text-foreground">
              {t(
                "marks.syncFailedPermanently",
                "Some marks couldn't be saved due to invalid data and were removed."
              )}
            </p>
          </div>
          <button
            onClick={() => clearDroppedMarks()}
            aria-label={t("close", "Close")}
            className="fq-focus-ring flex-none rounded-lg p-1 text-destructive transition-transform duration-150 active:scale-95"
          >
            <X className="size-4" strokeWidth={1.8} />
          </button>
        </div>
      )}
    </>
  );

  if (!isMounted || sessionPending || isLoading) {
    return (
      <div className="fq-section-group">
        <MarkRowSkeleton />
        <MarkRowSkeleton />
        <MarkRowSkeleton />
      </div>
    );
  }

  // "all" tab empty means the user has zero marks at all — hide the tab
  // strip entirely, same as before pagination.
  if (active === "all" && totalCount === 0) {
    return (
      <>
        {renderFailureAlerts()}
        <MarksEmptyState
          title={t("marks.empty", "No marks yet.")}
          hint={t(
            "marks.emptyHint",
            "Mark a word or a verse while reading and it will appear here."
          )}
        />
      </>
    );
  }

  return (
    <>
      {renderFailureAlerts()}

      {/* One monochrome chip row: scrolls sideways on phones, wraps from md up. */}
      <div
        role="group"
        aria-label={t("marks.filterLabel", "Filter marks")}
        className="fq-scroll-nice -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0"
      >
        {FILTERS.map((f) => {
          const isActive = f.key === active;
          const Icon = f.icon ?? List;
          return (
            <button
              key={f.key}
              onClick={() => setActive(f.key)}
              aria-pressed={isActive}
              className={cn(
                "fq-focus-ring flex h-9 flex-none items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-transform duration-150 active:scale-[0.97]",
                isActive
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground"
              )}
            >
              <Icon className="size-3.5 flex-none" strokeWidth={2} aria-hidden />
              {t(f.labelKey, f.defaultLabel)}
            </button>
          );
        })}
      </div>

      {marks.length === 0 ? (
        <MarksEmptyState
          title={t("marks.emptyCategory", "No marks in this category yet.")}
        />
      ) : (
        // Inset-grouped list: the surah name titles its own card, rows inside
        // are hairline-separated.
        <div className="flex flex-col gap-4">
          {groupBySurah(marks).map((group) => {
            const surahName =
              locale === "ar"
                ? group.chapterNameArabic || group.chapterNameSimple
                : group.chapterNameSimple || group.chapterNameArabic;

            return (
              <section key={group.chapterNameSimple} className="fq-card overflow-hidden">
                <h2 className="flex items-center gap-2.5 border-b border-border px-3.5 py-2">
                  {group.chapterId ? (
                    <SurahNumberStar compact label={toLocaleNumeral(group.chapterId, locale)} />
                  ) : null}
                  {locale === "ar" && group.chapterId ? (
                    <span dir="rtl" className="min-w-0 flex-1 font-surahnames text-[24px] font-normal leading-none text-foreground">
                      <span className="sr-only">{surahName}</span>
                      <span aria-hidden>{String(group.chapterId).padStart(3, "0")}</span>
                    </span>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                      {surahName}
                    </span>
                  )}
                  <span className="flex-none rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] dark:bg-foreground/10 font-medium tabular-nums text-muted-foreground">
                    {toLocaleNumeral(group.items.length, locale)}
                  </span>
                </h2>

                <div className="divide-y divide-border">
                  {group.items.map((mark) => {
                    const key = markKey(mark);
                    const categoryInfo = categoryByKey[mark.category];
                    const CategoryIcon = categoryInfo?.icon ?? Bookmark;
                    const categoryLabel = categoryInfo
                      ? t(categoryInfo.labelKey, categoryInfo.defaultLabel)
                      : null;

                    return (
                      <div key={key} className="relative">
                        <Link
                          href={`/pages/${mark.page_number}`}
                          locale={locale}
                          className="fq-focus-ring-inset flex flex-col gap-1.5 px-3.5 py-2.5"
                        >
                          {/* Line 1: category (icon in its mark colour + name) and
                              the verse/page details right beside it; end padding clears the
                              absolutely placed remove button. */}
                          <span className="flex min-h-7 min-w-0 items-center gap-2 pe-9">
                            <span className="flex h-7 min-w-0 items-center gap-1.5 rounded-full bg-foreground/[0.06] pe-2.5 ps-2 dark:bg-foreground/10">
                              <CategoryIcon
                                className={cn("size-3.5 flex-none", categoryInfo?.badgeText ?? "text-muted-foreground")}
                                strokeWidth={2}
                                aria-hidden
                              />
                              {categoryLabel ? (
                                <span className="truncate text-[13px] font-medium text-foreground">{categoryLabel}</span>
                              ) : null}
                            </span>
                            <span className="flex-none whitespace-nowrap text-xs text-muted-foreground">
                              {mark.verse_number ? (
                                <>
                                  {t("verse", "Verse")} {toLocaleNumeral(mark.verse_number, locale)}
                                  {locale === "ar" ? "، " : ", "}
                                </>
                              ) : null}
                              {t("page", "Page")} {toLocaleNumeral(mark.page_number, locale)}
                            </span>
                          </span>

                          {/* Line 2: the marked verse or word on its own line. */}
                          {mark.snippet ? (
                            <span
                              dir="rtl"
                              className="truncate font-uthmanic text-base leading-normal text-foreground ltr:text-left md:text-[17px]"
                            >
                              {mark.snippet}
                            </span>
                          ) : null}

                          {mark.comment ? (
                            // Thread line: drops from the category icon's
                            // centre and curves into the comment avatar.
                            <span className="relative ps-8">
                              <span
                                aria-hidden
                                className="pointer-events-none absolute -top-1.5 start-[14px] h-5 w-[18px] rounded-es-[10px] border-b-[1.5px] border-s-[1.5px] border-foreground/20"
                              />
                              <MarkComment
                              comment={mark.comment}
                              authorName={
                                isOwnMark(mark)
                                  ? sessionUser?.name || t("marks.you", "You")
                                  : mark.author_name || t("marks.otherAuthor", "Someone else")
                              }
                              updatedAt={mark.updated_at}
                              locale={locale}
                              />
                            </span>
                          ) : null}
                        </Link>

                        <button
                          onClick={(e) => handleRemove(e, mark)}
                          aria-label={t("markModal.removeMark", "Remove Mark")}
                          className="fq-focus-ring absolute end-1 top-0.5 grid size-11 place-items-center rounded-full text-muted-foreground transition-transform duration-150 active:scale-95"
                        >
                          <Trash2 className="size-4" strokeWidth={1.8} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {/* The scroll listener in useAllMarks grows the window; this is
              the explicit fallback when the page is too short to scroll. */}
          {hasMore && (
            <div className="flex justify-center">
              <button
                onClick={loadMore}
                className="fq-focus-ring min-h-11 rounded-full border border-border bg-card px-5 text-[13px] font-medium text-muted-foreground transition-transform duration-150 active:scale-[0.97]"
              >
                {t("marks.loadMore", "Load more")}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
};
