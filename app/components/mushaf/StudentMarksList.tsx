"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  List,
  MessageSquare,
  ShieldAlert,
  Trash2,
  User,
  WifiOff,
  X,
} from "lucide-react";

import { Link } from "@/i18n/routing";
import useTranslations from "@hooks/use-translations";
import { useOnlineStatus } from "@/app/hooks/use-online-status";
import { useStudentWorkspace } from "@/app/contexts/StudentWorkspaceContext";
import { handleGrantApiError } from "@/app/server/actions/mushaf/accessGrants";
import type { MarkListItem } from "@/app/lib/marks/enrich";
import {
  COMMENT_PREVIEW_CHAR_LIMIT,
  MARK_CATEGORIES,
  markKey,
} from "@/app/constants/marks";
import { toLocaleNumeral } from "@utils/i18n";
import { EmptyStateCard } from "@/app/components/ui/EmptyStateCard";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type StudentMarksListProps = {
  grantId: string;
  canEdit: boolean;
  canOpenMushaf: boolean;
};

type FetchMarksResult =
  | { ok: true; items: MarkListItem[] }
  | { ok: false; error: "revoked" | "permission_denied" | "failed" };

const commentPreview = (comment: string) =>
  comment.length > COMMENT_PREVIEW_CHAR_LIMIT
    ? `${comment.slice(0, COMMENT_PREVIEW_CHAR_LIMIT)}…`
    : comment;

const categoryByKey = Object.fromEntries(
  MARK_CATEGORIES.map((c) => [c.key, c]),
);

const FILTERS: Array<{
  key: string;
  labelKey: string;
  defaultLabel: string;
  icon?: LucideIcon;
  badgeBg?: string;
  badgeText?: string;
}> = [
  { key: "all", labelKey: "marks.allLabel", defaultLabel: "All" },
  ...MARK_CATEGORIES.map((c) => ({
    key: c.key,
    labelKey: c.labelKey,
    defaultLabel: c.defaultLabel,
    icon: c.icon,
    badgeBg: c.badgeBg,
    badgeText: c.badgeText,
  })),
];

const FilterIcon = ({
  icon: Icon,
  badgeBg,
  badgeText,
}: {
  icon?: LucideIcon;
  badgeBg?: string;
  badgeText?: string;
}) =>
  Icon ? (
    <span
      className={cn(
        "size-5 rounded-md flex items-center justify-center flex-none",
        badgeBg,
        badgeText,
      )}
    >
      <Icon className="size-3" strokeWidth={2} />
    </span>
  ) : (
    <List className="size-3.5 flex-none" strokeWidth={1.8} />
  );

type SurahGroup = {
  chapterNameSimple: string;
  chapterNameArabic: string;
  items: MarkListItem[];
};

const groupBySurah = (items: MarkListItem[]): SurahGroup[] => {
  const groups: SurahGroup[] = [];

  for (const item of items) {
    const last = groups[groups.length - 1];
    const itemChapter =
      item.chapter_name_simple ||
      item.chapter_name_arabic ||
      `Page ${item.page_number}`;

    if (!last || last.chapterNameSimple !== itemChapter) {
      groups.push({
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

const MarkRowSkeleton = () => (
  <div className="fq-section-row animate-pulse">
    <span className="size-7 rounded-lg bg-muted flex-none" />
    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
      <div className="h-3 w-24 rounded bg-muted" />
      <div className="h-4 w-40 rounded bg-muted" />
    </div>
  </div>
);

/**
 * Online-only marks list for a teacher inspecting a student's marks inside
 * `/mushaf/[grant]/marks`. Deliberately NEVER reads or writes the local marks
 * store (ADR 0061).
 */
export const StudentMarksList = ({
  grantId,
  canEdit,
  canOpenMushaf,
}: StudentMarksListProps) => {
  const t = useTranslations();
  const locale = useLocale();
  const isOnline = useOnlineStatus();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const workspace = useStudentWorkspace();
  const queryClient = useQueryClient();

  const [active, setActive] = useState("all");
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<
    "permission_denied" | "delete_failed" | null
  >(null);

  const effectiveCanEdit =
    workspace ? canEdit && workspace.permissions.marksListEdit : canEdit;
  const effectiveCanOpenMushaf =
    workspace ? canOpenMushaf && workspace.permissions.mushafMarksView : canOpenMushaf;

  const queryKey = ["mushaf", grantId, "marks"] as const;

  const marksQuery = useQuery<FetchMarksResult>({
    queryKey,
    enabled: isOnline && (!workspace || workspace.permissions.marksListView),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      try {
        const res = await fetch(`/api/mushaf/${grantId}/marks`, {
          headers: { "Content-Type": "application/json" },
        });
        const json = await res.json();
        const code = json.code ?? res.status;

        const grantError = handleGrantApiError({ code, error: json.error });
        if (grantError === "revoked") {
          return { ok: false, error: "revoked" };
        }
        if (grantError === "permission_denied") {
          void workspace?.refreshPermissions();
          return { ok: false, error: "permission_denied" };
        }
        if (!json.success || !Array.isArray(json.data)) {
          return { ok: false, error: "failed" };
        }
        return { ok: true, items: json.data as MarkListItem[] };
      } catch {
        return { ok: false, error: "failed" };
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (mark: MarkListItem) => {
      const res = await fetch(`/api/mushaf/${grantId}/marks`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marked_type: mark.marked_type,
          marked_id: mark.marked_id,
        }),
      });
      const json = await res.json();
      const code = json.code ?? res.status;

      const grantError = handleGrantApiError({ code, error: json.error });
      if (grantError === "revoked") {
        return { ok: false as const, reason: "revoked" as const };
      }
      if (grantError === "permission_denied") {
        return { ok: false as const, reason: "permission_denied" as const };
      }
      if (!json.success) {
        return { ok: false as const, reason: "failed" as const };
      }
      return { ok: true as const };
    },
    onSuccess: (result, mark) => {
      setConfirmingKey(null);
      if (result.ok) {
        setActionNotice(null);
        const removedKey = markKey(mark);
        queryClient.setQueryData<FetchMarksResult>(queryKey, (prev) => {
          if (!prev || !prev.ok) return prev;
          return {
            ok: true,
            items: prev.items.filter((m) => markKey(m) !== removedKey),
          };
        });
        void queryClient.invalidateQueries({ queryKey: ["/marks"] });
      } else if (result.reason === "permission_denied") {
        setActionNotice("permission_denied");
        void workspace?.refreshPermissions();
      } else if (result.reason === "failed") {
        setActionNotice("delete_failed");
      }
    },
    onError: () => {
      setConfirmingKey(null);
      setActionNotice("delete_failed");
    },
  });

  const allItems = useMemo(
    () => (marksQuery.data?.ok ? marksQuery.data.items : []),
    [marksQuery.data],
  );

  const filteredItems = useMemo(() => {
    if (active === "all") return allItems;
    return allItems.filter((item) => item.category === active);
  }, [allItems, active]);

  if (workspace && !workspace.permissions.marksListView) {
    return (
      <EmptyStateCard
        variant="card"
        icon={<ShieldAlert className="size-5" strokeWidth={1.6} />}
        title={t(
          "mushaf.workspace.marks.permissionDeniedTitle",
          "Access unavailable",
        )}
        hint={t(
          "mushaf.workspace.marks.permissionDeniedHint",
          "You no longer have permission to view this student's marks list.",
        )}
      />
    );
  }

  if (mounted && !isOnline) {
    return (
      <EmptyStateCard
        variant="card"
        icon={<WifiOff className="size-5" strokeWidth={1.6} />}
        title={t("mushaf.workspace.marks.offlineTitle", "You're offline")}
        hint={t(
          "mushaf.workspace.marks.offlineHint",
          "Connect to the internet to view this student's marks.",
        )}
      />
    );
  }

  if (marksQuery.isPending) {
    return (
      <div className="fq-section-group">
        <MarkRowSkeleton />
        <MarkRowSkeleton />
        <MarkRowSkeleton />
      </div>
    );
  }

  if (marksQuery.data && !marksQuery.data.ok) {
    if (marksQuery.data.error === "permission_denied") {
      return (
        <EmptyStateCard
          variant="card"
          icon={<ShieldAlert className="size-5" strokeWidth={1.6} />}
          title={t(
            "mushaf.workspace.marks.permissionDeniedTitle",
            "Access unavailable",
          )}
          hint={t(
            "mushaf.workspace.marks.permissionDeniedHint",
            "You no longer have permission to view this student's marks list.",
          )}
        />
      );
    }

    return (
      <EmptyStateCard
        variant="card"
        icon={<AlertCircle className="size-5" strokeWidth={1.6} />}
        title={t("mushaf.workspace.marks.loadError", "Couldn't load marks")}
        hint={t(
          "mushaf.workspace.marks.loadErrorHint",
          "Please try again in a moment.",
        )}
        action={
          <button
            type="button"
            onClick={() => void marksQuery.refetch()}
            className="fq-focus-ring min-h-[44px] rounded-xl bg-[hsl(var(--well)/var(--well-alpha))] px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t("retry", "Retry")}
          </button>
        }
      />
    );
  }

  if (allItems.length === 0) {
    return (
      <EmptyStateCard
        variant="group"
        icon={<Bookmark className="size-5" strokeWidth={1.6} />}
        title={t("marks.empty", "No marks yet.")}
        hint={t(
          "mushaf.workspace.marks.emptyHint",
          "Marks added on this student's mushaf will appear here.",
        )}
      />
    );
  }

  const activeFilter = FILTERS.find((f) => f.key === active) ?? FILTERS[0];

  const renderMarkContent = (mark: MarkListItem) => {
    const categoryInfo = categoryByKey[mark.category];
    const CategoryIcon = categoryInfo?.icon ?? Bookmark;
    const chapterName =
      locale === "ar"
        ? mark.chapter_name_arabic || mark.chapter_name_simple
        : mark.chapter_name_simple || mark.chapter_name_arabic;

    return (
      <>
        <span
          className={cn(
            "grid place-items-center size-7 rounded-lg flex-none",
            categoryInfo
              ? cn(categoryInfo.badgeBg, categoryInfo.badgeText)
              : "bg-muted text-muted-foreground",
          )}
        >
          <CategoryIcon className="size-3.5" strokeWidth={2} />
        </span>

        <div className="flex-1 min-w-0">
          {chapterName && mark.verse_number ? (
            <div className="text-xs text-muted-foreground">
              {chapterName} - {toLocaleNumeral(mark.verse_number, locale)}
            </div>
          ) : null}
          {mark.snippet ? (
            <div
              className="text-right font-uthmanic text-lg truncate"
              dir="rtl"
            >
              {mark.snippet}
            </div>
          ) : null}
          {mark.comment ? (
            <div
              dir="auto"
              className="mt-1 flex items-center gap-1.5 rounded-md border border-border bg-[hsl(var(--well)/var(--well-alpha))] px-2.5 py-1.5"
            >
              <MessageSquare
                className="size-3 flex-none text-[hsl(var(--control-inert))]"
                strokeWidth={1.8}
              />
              <span className="text-sm text-foreground/80 truncate">
                {commentPreview(mark.comment)}
              </span>
            </div>
          ) : null}
          {mark.author_name ? (
            <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              <User className="size-3 shrink-0" strokeWidth={1.8} />
              <span>
                {t("markModal.markedBy", "Marked by")} {mark.author_name}
              </span>
            </div>
          ) : null}
        </div>

        <span className="text-xs text-muted-foreground flex-none whitespace-nowrap">
          {t("page", "Page")} {toLocaleNumeral(mark.page_number, locale)}
        </span>
      </>
    );
  };

  return (
    <>
      {actionNotice ? (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle
              className="size-4 flex-none text-destructive"
              strokeWidth={1.9}
            />
            <p className="text-xs font-medium text-foreground">
              {actionNotice === "permission_denied"
                ? t(
                    "markModal.permissionDenied",
                    "You no longer have permission to edit marks here.",
                  )
                : t(
                    "mushaf.workspace.marks.deleteError",
                    "Couldn't remove mark. Try again.",
                  )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            aria-label={t("close", "Close")}
            className="fq-focus-ring grid size-9 flex-none place-items-center rounded-lg text-destructive transition-colors hover:bg-destructive/15"
          >
            <X className="size-4" strokeWidth={1.8} />
          </button>
        </div>
      ) : null}

      {/* Mobile: compact dropdown filter */}
      <div className="md:hidden mb-4">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("marks.filterLabel", "Filter marks")}
            className="fq-focus-ring flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground"
          >
            <span className="flex items-center gap-2">
              <FilterIcon
                icon={activeFilter.icon}
                badgeBg={activeFilter.badgeBg}
                badgeText={activeFilter.badgeText}
              />
              {t(activeFilter.labelKey, activeFilter.defaultLabel)}
            </span>
            <ChevronDown
              className="size-4 text-muted-foreground flex-none"
              strokeWidth={1.8}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-[--radix-dropdown-menu-trigger-width] max-h-72 overflow-y-auto fq-scroll-nice"
          >
            {FILTERS.map((f) => (
              <DropdownMenuItem
                key={f.key}
                onSelect={() => setActive(f.key)}
                className="min-h-[44px] gap-2"
              >
                <FilterIcon
                  icon={f.icon}
                  badgeBg={f.badgeBg}
                  badgeText={f.badgeText}
                />
                <span className="text-sm">{t(f.labelKey, f.defaultLabel)}</span>
                {f.key === active ? (
                  <Check
                    className="size-4 ms-auto text-accent-foreground flex-none"
                    strokeWidth={2}
                  />
                ) : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Desktop: wrapping pill chips */}
      <div className="hidden md:flex flex-wrap items-center gap-1.5 mb-4">
        {FILTERS.map((f) => {
          const isActive = f.key === active;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setActive(f.key)}
              className={cn(
                "fq-focus-ring flex min-h-[36px] flex-none items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all duration-150 active:scale-[0.98]",
                isActive
                  ? "bg-accent/60 text-accent-foreground border-primary/30 ring-1 ring-primary/20"
                  : "border-transparent bg-[hsl(var(--well)/var(--well-alpha))] text-[hsl(var(--control-inert))] hover:text-[hsl(var(--control-live))]",
              )}
            >
              <FilterIcon
                icon={f.icon}
                badgeBg={f.badgeBg}
                badgeText={f.badgeText}
              />
              {t(f.labelKey, f.defaultLabel)}
            </button>
          );
        })}
      </div>

      {filteredItems.length === 0 ? (
        <EmptyStateCard
          variant="group"
          icon={<Bookmark className="size-5" strokeWidth={1.6} />}
          title={t("marks.emptyCategory", "No marks in this category yet.")}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {groupBySurah(filteredItems).map((group) => (
            <div
              key={group.chapterNameSimple}
              className="fq-section-group fq-section-group-open"
            >
              <div
                dir={locale === "ar" ? "rtl" : "ltr"}
                className="fq-section-heading px-4 py-2"
              >
                <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-accent-foreground">
                  {locale === "ar"
                    ? group.chapterNameArabic || group.chapterNameSimple
                    : group.chapterNameSimple || group.chapterNameArabic}
                </span>
              </div>

              {group.items.map((mark) => {
                const key = markKey(mark);
                const isConfirming = confirmingKey === key;
                const isDeletingThis =
                  deleteMutation.isPending &&
                  deleteMutation.variables &&
                  markKey(deleteMutation.variables) === key;

                return (
                  <div
                    key={key}
                    className="fq-section-row items-start transition-colors hover:bg-[hsl(var(--well)/var(--well-alpha))]"
                  >
                    {effectiveCanOpenMushaf ? (
                      <Link
                        href={`/mushaf/${grantId}/pages/${mark.page_number}`}
                        className="fq-focus-ring-inset flex flex-1 min-w-0 items-start gap-3 rounded-md"
                      >
                        {renderMarkContent(mark)}
                      </Link>
                    ) : (
                      <div className="flex flex-1 min-w-0 items-start gap-3">
                        {renderMarkContent(mark)}
                      </div>
                    )}

                    {effectiveCanEdit ? (
                      isConfirming ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={Boolean(isDeletingThis)}
                            onClick={() => deleteMutation.mutate(mark)}
                            className="fq-focus-ring inline-flex min-h-[44px] items-center rounded-lg bg-destructive/15 px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/25 disabled:opacity-50"
                          >
                            {t("mushaf.workspace.marks.confirmRemove", "Remove")}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(isDeletingThis)}
                            onClick={() => setConfirmingKey(null)}
                            aria-label={t("cancel", "Cancel")}
                            className="fq-chrome-btn fq-focus-ring size-11"
                          >
                            <X className="size-4" strokeWidth={1.8} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingKey(key)}
                          aria-label={t("markModal.removeMark", "Remove Mark")}
                          className="fq-chrome-btn fq-focus-ring size-11 shrink-0 hover:text-destructive"
                        >
                          <Trash2 className="size-4" strokeWidth={1.8} />
                        </button>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </>
  );
};
