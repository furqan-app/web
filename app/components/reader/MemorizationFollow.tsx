"use client";

import { useEffect, useRef } from "react";
import { useMemorization } from "@/app/contexts/MemorizationContext";
import { getPagePair } from "@/app/utils/quran-pages";
import { decideRecitationFollow } from "@/app/utils/recitation";

type Props = {
  anchor: number;
  isDouble: boolean;
  onFollow: (target: number) => void;
};

/**
 * Isolated memorization auto-advance leaf (mirrors `RecitationFollow`, ADR 0028).
 * Keeps `ReaderPager` free of `MemorizationContext` subscriptions while turning
 * pages via `commitTo` (`onFollow`) only when sequential recitation reaches
 * `maxVisiblePage + 1` (never jumping to non-adjacent pages).
 */
export function MemorizationFollow({ anchor, isDouble, onFollow }: Props) {
  const { status, trackedPage } = useMemorization();
  const prevTrackedPageRef = useRef<number | null>(null);
  const prevAnchorRef = useRef(anchor);

  useEffect(() => {
    const activePage = status === "listening" ? trackedPage : null;
    if (activePage == null) {
      prevTrackedPageRef.current = null;
      prevAnchorRef.current = anchor;
      return;
    }

    const decision = decideRecitationFollow({
      recitedPage: activePage,
      anchor,
      isDouble,
      prevRecitedPage: prevTrackedPageRef.current,
      prevAnchor: prevAnchorRef.current,
      isFollowing: true,
    });

    const { rightPage, leftPage } = getPagePair(anchor);
    const maxVisiblePage = isDouble ? Math.max(rightPage, leftPage) : anchor;
    const isInitialLock = prevTrackedPageRef.current === null;
    const canFollow =
      decision.action === "follow" &&
      (isInitialLock || activePage === maxVisiblePage + 1);

    // Always advance prevAnchor; keep prevTrackedPageRef stale only when a valid
    // initial/sequential follow fires so dropped turns mid drag/commit still retry.
    prevAnchorRef.current = anchor;
    if (!canFollow) {
      prevTrackedPageRef.current = activePage;
    }

    if (canFollow) {
      onFollow(decision.target);
    }
  }, [status, trackedPage, anchor, isDouble, onFollow]);

  return null;
}
