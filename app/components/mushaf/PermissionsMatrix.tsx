"use client";

import useTranslations from "@hooks/use-translations";
import { Switch } from "@/components/ui/switch";
import {
  GrantPermissions,
  PERMISSION_AREAS,
  PermissionAreaKey,
  normalizePermissions,
} from "@/app/lib/mushaf/permissions";

type Props = {
  value: GrantPermissions;
  onChange: (next: GrantPermissions) => void;
  disabled?: boolean;
};

const AREA_COPY: Record<
  PermissionAreaKey,
  { titleKey: string; titleFallback: string }
> = {
  mushafMarks: {
    titleKey: "mushaf.permissions.area.mushafMarks",
    titleFallback: "Mushaf marks",
  },
  marksList: {
    titleKey: "mushaf.permissions.area.marksList",
    titleFallback: "Marks list",
  },
  plans: {
    titleKey: "mushaf.permissions.area.plans",
    titleFallback: "Plans & awrad",
  },
  progress: {
    titleKey: "mushaf.permissions.area.progressDashboard",
    titleFallback: "Progress dashboard",
  },
  heart: {
    titleKey: "mushaf.permissions.area.heartFull",
    titleFallback: "Quran Heart Map",
  },
};

export const PermissionsMatrix = ({
  value,
  onChange,
  disabled = false,
}: Props) => {
  const t = useTranslations();

  const handleViewToggle = (
    viewKey: keyof GrantPermissions,
    editKey: keyof GrantPermissions | undefined,
    checked: boolean
  ) => {
    const next: GrantPermissions = { ...value, [viewKey]: checked };
    if (!checked && editKey) {
      next[editKey] = false;
    }
    onChange(normalizePermissions(next));
  };

  const handleEditToggle = (
    viewKey: keyof GrantPermissions,
    editKey: keyof GrantPermissions,
    checked: boolean
  ) => {
    const next: GrantPermissions = { ...value, [editKey]: checked };
    if (checked) {
      next[viewKey] = true;
    }
    onChange(normalizePermissions(next));
  };

  const viewLabel = t("mushaf.permissions.level.view", "View");
  const editLabel = t("mushaf.permissions.level.edit", "Edit");
  const sectionLabel = t("mushaf.permissions.sectionColumn", "Section");

  const gridCols =
    "grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem] sm:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center";

  return (
    <div className="fq-section-group">
      <div
        className={`${gridCols} bg-muted/40 px-3.5 py-2 text-[11px] font-medium text-muted-foreground`}
      >
        <span>{sectionLabel}</span>
        <span className="text-center">{viewLabel}</span>
        <span className="text-center">{editLabel}</span>
      </div>

      {PERMISSION_AREAS.map(({ area, view, edit }) => {
        const copy = AREA_COPY[area];
        const areaTitle = t(copy.titleKey, copy.titleFallback);

        return (
          <div key={area} className={`${gridCols} px-3.5 py-1`}>
            <span className="pe-2 text-[13px] font-medium text-foreground">
              {areaTitle}
            </span>

            <div className="flex min-h-[44px] items-center justify-center">
              <Switch
                checked={value[view]}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  handleViewToggle(view, edit, checked)
                }
                aria-label={`${areaTitle} — ${viewLabel}`}
              />
            </div>

            <div className="flex min-h-[44px] items-center justify-center">
              {edit ? (
                <Switch
                  checked={value[edit]}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    handleEditToggle(view, edit, checked)
                  }
                  aria-label={`${areaTitle} — ${editLabel}`}
                />
              ) : (
                <span className="text-center text-[11px] text-muted-foreground/75">
                  {t("mushaf.permissions.viewOnly", "View only")}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
