"use client";

import { useState } from "react";
import { Users, Loader2, Trash2, SlidersHorizontal } from "lucide-react";
import useTranslations from "@hooks/use-translations";
import {
  GrantSummary,
  revokeGrant,
  updateGrantPermissions,
} from "@/app/server/actions/mushaf/accessGrants";
import { GrantPermissions } from "@/app/lib/mushaf/permissions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SectionCard } from "./SectionCard";
import { PersonAvatar } from "./PersonAvatar";
import { PermissionChips } from "./PermissionChips";
import { PermissionsMatrix } from "./PermissionsMatrix";

type Props = {
  grants: GrantSummary[];
  onRevoked: () => void;
  onUpdated: () => void;
};

export const GrantedViewersList = ({ grants, onRevoked, onUpdated }: Props) => {
  const t = useTranslations();
  // grantId currently pending confirm, and grantId currently being revoked.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Permissions editor dialog state.
  const [editingGrant, setEditingGrant] = useState<GrantSummary | null>(null);
  const [draftPermissions, setDraftPermissions] =
    useState<GrantPermissions | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const revoke = async (grantId: string) => {
    setBusyId(grantId);
    const ok = await revokeGrant(grantId);
    setBusyId(null);
    setConfirmId(null);
    if (ok) onRevoked();
  };

  const openPermissions = (grant: GrantSummary) => {
    setEditingGrant(grant);
    setDraftPermissions({ ...grant.permissions });
    setSaveError(null);
  };

  const closePermissions = () => {
    if (saving) return;
    setEditingGrant(null);
    setDraftPermissions(null);
    setSaveError(null);
  };

  const savePermissions = async () => {
    if (!editingGrant || !draftPermissions) return;
    setSaving(true);
    setSaveError(null);
    const result = await updateGrantPermissions(
      editingGrant.grantId,
      draftPermissions
    );
    setSaving(false);

    if (result.ok) {
      setEditingGrant(null);
      setDraftPermissions(null);
      onUpdated();
    } else {
      setSaveError(
        t(
          "mushaf.viewers.permissionsError",
          "Couldn't update permissions. Try again."
        )
      );
    }
  };

  return (
    <SectionCard
      icon={Users}
      title={t("mushaf.viewers.title", "People who can access my mushaf")}
      description={t(
        "mushaf.viewers.description",
        "Adjust permissions or remove anyone to instantly cut off their access.",
      )}
    >
      {grants.length === 0 ? (
        <p className="rounded-xl border border-border/60 bg-[hsl(var(--well)/var(--well-alpha))] px-4 py-6 text-center text-xs text-muted-foreground">
          {t("mushaf.viewers.empty", "No one has access to your mushaf.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {grants.map((grant) => {
            const isConfirming = confirmId === grant.grantId;
            const isBusy = busyId === grant.grantId;
            return (
              <li
                key={grant.grantId}
                className="flex flex-col gap-2 rounded-xl border border-border bg-background px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <PersonAvatar name={grant.user?.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">
                      {grant.user?.name ??
                        t("mushaf.unknownUser", "Unknown user")}
                    </p>
                  </div>
                  {isConfirming ? (
                    <div className="flex-none flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => revoke(grant.grantId)}
                        disabled={isBusy}
                        className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium bg-destructive/10 text-destructive hover:bg-destructive/20 active:scale-95 transition-[background-color,transform] duration-150 disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : null}
                        {t("mushaf.viewers.confirmRemove", "Remove")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(null)}
                        disabled={isBusy}
                        className="fq-focus-ring rounded-lg px-2.5 py-1.5 text-xs font-medium text-[hsl(var(--control-inert))] transition-[background-color,color,transform] duration-150 hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:text-destructive active:scale-95"
                      >
                        {t("mushaf.viewers.cancel", "Cancel")}
                      </button>
                    </div>
                  ) : (
                    <div className="flex-none flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openPermissions(grant)}
                        aria-label={t(
                          "mushaf.viewers.permissions",
                          "Permissions"
                        )}
                        className="fq-focus-ring flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:text-foreground active:scale-95 transition-[background-color,color,transform] duration-150"
                      >
                        <SlidersHorizontal
                          className="size-3.5"
                          strokeWidth={1.8}
                        />
                        {t("mushaf.viewers.permissions", "Permissions")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(grant.grantId)}
                        aria-label={t("mushaf.viewers.remove", "Remove access")}
                        className="fq-focus-ring flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive active:scale-95 transition-[background-color,transform] duration-150"
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.8} />
                        {t("mushaf.viewers.remove", "Remove")}
                      </button>
                    </div>
                  )}
                </div>
                <PermissionChips
                  permissions={grant.permissions}
                  className="ps-[38px]"
                />
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={Boolean(editingGrant)}
        onOpenChange={(open) => {
          if (!open) closePermissions();
        }}
      >
        <DialogContent closeLabel={t("mushaf.viewers.cancel", "Cancel")}>
          <DialogHeader className="text-start">
            <DialogTitle>
              {t("mushaf.viewers.permissionsTitle", "Manage permissions")}
            </DialogTitle>
            <DialogDescription>
              {editingGrant?.user?.name ??
                t("mushaf.unknownUser", "Unknown user")}
            </DialogDescription>
          </DialogHeader>

          {draftPermissions ? (
            <PermissionsMatrix
              value={draftPermissions}
              onChange={setDraftPermissions}
              disabled={saving}
            />
          ) : null}

          {saveError ? (
            <p className="text-xs text-destructive">{saveError}</p>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2 sm:space-x-0">
            <button
              type="button"
              onClick={closePermissions}
              disabled={saving}
              className="fq-focus-ring min-h-[40px] rounded-xl border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-[hsl(var(--well)/var(--well-alpha))] hover:text-foreground disabled:opacity-50"
            >
              {t("mushaf.viewers.cancel", "Cancel")}
            </button>
            <button
              type="button"
              onClick={savePermissions}
              disabled={saving || !draftPermissions}
              className="fq-focus-ring min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-medium text-primary-foreground active:scale-[0.98] transition-transform duration-150 disabled:opacity-60"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t("mushaf.viewers.savePermissions", "Save")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
};
