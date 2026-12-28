"use client";

import useTranslations from "@hooks/use-translations";
import {
  GrantPermissions,
  PermissionAreaKey,
  getPermissionSummaryAreas,
} from "@/app/lib/mushaf/permissions";

type Props = {
  permissions: GrantPermissions;
  className?: string;
};

const AREA_LABELS: Record<PermissionAreaKey, { key: string; fallback: string }> =
  {
    mushafMarks: {
      key: "mushaf.permissions.area.mushafMarks",
      fallback: "Mushaf marks",
    },
    marksList: {
      key: "mushaf.permissions.area.marksList",
      fallback: "Marks list",
    },
    plans: {
      key: "mushaf.permissions.area.plans",
      fallback: "Plans & awrad",
    },
    progress: {
      key: "mushaf.permissions.area.progress",
      fallback: "Progress",
    },
    heart: {
      key: "mushaf.permissions.area.heart",
      fallback: "Heart map",
    },
  };

export const PermissionChips = ({ permissions, className }: Props) => {
  const t = useTranslations();
  const items = getPermissionSummaryAreas(permissions);

  if (items.length === 0) {
    return (
      <div className={className ? `flex flex-wrap gap-1 ${className}` : "flex flex-wrap gap-1"}>
        <span className="inline-flex items-center rounded-full border border-border/70 bg-[hsl(var(--well)/var(--well-alpha))] px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {t("mushaf.permissions.paused", "No sections enabled")}
        </span>
      </div>
    );
  }

  return (
    <div className={className ? `flex flex-wrap gap-1 ${className}` : "flex flex-wrap gap-1"}>
      {items.map(({ area, level }) => {
        const areaLabel = t(AREA_LABELS[area].key, AREA_LABELS[area].fallback);
        const levelLabel =
          level === "edit"
            ? t("mushaf.permissions.level.edit", "Edit")
            : t("mushaf.permissions.level.view", "View");
        const isEdit = level === "edit";

        return (
          <span
            key={area}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight ${
              isEdit
                ? "border-primary/25 bg-accent/60 text-accent-foreground"
                : "border-border bg-[hsl(var(--well)/var(--well-alpha))] text-muted-foreground"
            }`}
          >
            <span>{areaLabel}</span>
            <span className="opacity-70">·</span>
            <span>{levelLabel}</span>
          </span>
        );
      })}
    </div>
  );
};
