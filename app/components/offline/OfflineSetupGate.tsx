"use client";

import { useEffect } from "react";
import useTranslations from "@hooks/use-translations";
import { usePwaPrecache } from "@hooks/use-pwa-precache";
import { OfflineDownloadPanel } from "@components/offline/OfflineDownloadPanel";
import { PRECACHE_MUSHAF_ID } from "@constants/offline";
import { hideNativeSplash } from "@/app/utils/platform";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * First-run blocking gate for the installed PWA (ADR 0014 Addendum 2).
 *
 * Shown on the first standalone launch with nothing cached, so offline
 * readiness is an explicit up-front choice rather than something the user
 * discovers by going offline and finding the reader broken. Skippable — the
 * Settings row is the recovery path.
 *
 * Built on the Radix dialog primitive rather than a hand-rolled fixed overlay:
 * blocking the page needs a real focus trap and scroll lock, which a bare
 * `fixed inset-0` with `aria-modal` only claims to have (a keyboard or
 * screen-reader user could Tab straight into the app behind it). Escape and
 * outside-pointer dismissal are both suppressed — the only ways out are Download
 * and Skip, so there is no route that closes the gate without a decision.
 *
 * Standalone only: it must never render in a browser tab (the `appinstalled`
 * prompt covers that case).
 */
export const OfflineSetupGate = () => {
  const t = useTranslations();
  const {
    isStandalone,
    state,
    cached,
    total,
    failed,
    dismissed,
    start,
    cancel,
    dismiss,
    // Renders nothing while dismissed, yet mounts app-wide on every launch —
    // deferring keeps a long-ago-finished user's cold launch from waking the
    // worker for status nobody displays (ADR 0014 Addendum 9, #440).
  } = usePwaPrecache(PRECACHE_MUSHAF_ID, { deferStatusWhileDismissed: true });

  const isVisible =
    isStandalone && !dismissed && state !== "done" && state !== "unknown";

  useEffect(() => {
    if (isVisible) {
      hideNativeSplash(true);
    }
  }, [isVisible]);

  // `done` has nothing to ask, and `unknown` stays withheld so the splash cover
  // holds cleanly while the SW answers — and dev/no-SW contexts never strand
  // the user behind an unclosable spinner dialog (#858).
  if (!isVisible) return null;

  const title = t("offline.gateTitle", "Read the Quran offline");

  return (
    <Dialog open>
      <DialogContent
        hideDefaultClose
        mobileBottom={false}
        disableDragToDismiss
        className="max-w-sm"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        {/* Promote the panel's visible idle heading to DialogTitle so there
            is a single heading in the accessibility tree; non-idle states keep
            an sr-only DialogTitle to satisfy Radix's labelling contract. */}
        {state !== "idle" && (
          <DialogTitle className="sr-only">{title}</DialogTitle>
        )}
        <DialogDescription className="sr-only">
          {t(
            "offline.gateDescription",
            "Choose whether to download the Quran for offline reading.",
          )}
        </DialogDescription>
        <OfflineDownloadPanel
          state={state}
          cached={cached}
          total={total}
          failed={failed}
          onDownload={start}
          onDismiss={state === "running" ? cancel : dismiss}
          dismissLabel={t("offline.skip", "Skip for now")}
          title={title}
          TitleComponent={DialogTitle}
        />
      </DialogContent>
    </Dialog>
  );
};
