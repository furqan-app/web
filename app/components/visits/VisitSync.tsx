"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import {
  claimVisits,
  recordVisit,
  signOutVisits,
  syncVisits,
  visitsStorageChanged,
} from "@/app/lib/visits/store";

const READER_PATH_RE = /\/pages(\/|$)/;

const isReaderLocation = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.location?.pathname === "string" &&
  READER_PATH_RE.test(window.location.pathname);

/** Records a visible app visit on any route, including a session spanning midnight. */
export function VisitSync() {
  const { data: session, status } = useSession();
  const id = (session?.user as { id?: number } | undefined)?.id;

  useEffect(() => {
    const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    // Wait for NextAuth session resolution while online so an expired-session
    // visitor never records today's visit into a previous account's partition.
    // Offline launches proceed immediately to preserve local-first durability (ADR 0087).
    if (status === "loading" && isOnline) return;

    if (status === "authenticated" && id != null) {
      claimVisits(String(id));
    } else if (status === "unauthenticated" && isOnline) {
      signOutVisits();
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;

    const scheduleIdleSync = () => {
      if (idle != null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle);
        idle = undefined;
      }
      if (fallback) {
        clearTimeout(fallback);
        fallback = undefined;
      }
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(
          () => {
            idle = undefined;
            void syncVisits();
          },
          { timeout: 5000 },
        );
      } else {
        fallback = setTimeout(() => {
          fallback = undefined;
          void syncVisits();
        }, 2000);
      }
    };

    const triggerSync = () => {
      if (isReaderLocation()) {
        scheduleIdleSync();
      } else {
        void syncVisits();
      }
    };

    const schedule = () => {
      if (timer) clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      recordVisit();
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(() => {
        schedule();
        triggerSync();
      }, Math.max(1, next.getTime() - now.getTime() + 100));
    };

    const visible = () => {
      schedule();
      if (document.visibilityState === "visible") triggerSync();
    };
    const online = () => {
      if (document.visibilityState === "visible") triggerSync();
    };

    schedule();
    if (status === "authenticated" && id != null) {
      scheduleIdleSync();
    }

    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);
    window.addEventListener("storage", visitsStorageChanged);
    return () => {
      if (timer) clearTimeout(timer);
      if (idle != null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle);
      }
      if (fallback) clearTimeout(fallback);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
      window.removeEventListener("storage", visitsStorageChanged);
    };
  }, [id, status]);

  return null;
}
