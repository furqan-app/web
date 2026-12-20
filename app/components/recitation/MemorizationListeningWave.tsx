"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type MemorizationListeningWaveProps = {
  active: boolean;
  blocked?: boolean;
  compact?: boolean;
  subscribeLevel?: (listener: (level: number) => void) => () => void;
  label?: string;
};

/**
 * Circular emerald audio-wave indicator for active memorization listening.
 * Driven purely from the tracker's `subscribeLevel` stream (never opens a
 * second `getUserMedia` capture), mutates only `transform` and `opacity` on
 * DOM refs inside `requestAnimationFrame` (ADR 0021), pauses hidden breakpoint
 * instances, and collapses cleanly under `prefers-reduced-motion: reduce`.
 */
export function MemorizationListeningWave({
  active,
  blocked = false,
  compact = false,
  subscribeLevel,
  label,
}: MemorizationListeningWaveProps) {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const outerRingRef = useRef<HTMLSpanElement | null>(null);
  const innerRingRef = useRef<HTMLSpanElement | null>(null);
  const barLeftRef = useRef<HTMLSpanElement | null>(null);
  const barMidRef = useRef<HTMLSpanElement | null>(null);
  const barRightRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!active || typeof window === "undefined") return;

    const resetStaticVisuals = () => {
      if (outerRingRef.current) {
        outerRingRef.current.style.transform = "scale(1)";
        outerRingRef.current.style.opacity = "0.2";
      }
      if (innerRingRef.current) {
        innerRingRef.current.style.transform = "scale(1)";
        innerRingRef.current.style.opacity = "0.3";
      }
      if (barLeftRef.current) {
        barLeftRef.current.style.transform = "scaleY(0.4)";
      }
      if (barMidRef.current) {
        barMidRef.current.style.transform = "scaleY(0.65)";
      }
      if (barRightRef.current) {
        barRightRef.current.style.transform = "scaleY(0.4)";
      }
    };

    const mql =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    let reducedMotion = mql?.matches ?? false;
    let rafId = 0;
    let unsubLevel: (() => void) | undefined;
    let targetLevel = 0.08;
    let smoothLevel = 0.08;
    let delayedLevel = 0.08;
    let lastLevelAt = 0;

    const isVisible = (): boolean => {
      const el = rootRef.current;
      if (!el || typeof el.getClientRects !== "function") return true;
      return el.getClientRects().length > 0;
    };

    const applyVisuals = (lvl: number, lag: number, t: number) => {
      const idleBreath = 0.06 + Math.sin(t * 2.2) * 0.03;
      const speechPulse =
        lvl > 0.14 ? 0.08 * Math.sin(t * 8.4) + 0.05 * Math.cos(t * 11.2) : 0;
      const energy = Math.max(idleBreath, Math.min(1, lvl + speechPulse));
      const outerScale = 1 + energy * 0.42;
      const outerOpacity = 0.14 + energy * 0.28;
      const innerScale = 1 + Math.max(idleBreath, lag) * 0.24;
      const innerOpacity = 0.22 + Math.max(idleBreath, lag) * 0.26;

      if (outerRingRef.current) {
        outerRingRef.current.style.transform = `scale(${outerScale.toFixed(3)})`;
        outerRingRef.current.style.opacity = outerOpacity.toFixed(3);
      }
      if (innerRingRef.current) {
        innerRingRef.current.style.transform = `scale(${innerScale.toFixed(3)})`;
        innerRingRef.current.style.opacity = innerOpacity.toFixed(3);
      }

      const bMid = 0.34 + energy * 0.66;
      const bLeft = 0.26 + energy * (0.48 + 0.16 * Math.sin(t * 6.5));
      const bRight = 0.26 + energy * (0.48 + 0.16 * Math.cos(t * 5.8 + 0.9));

      if (barLeftRef.current) {
        barLeftRef.current.style.transform = `scaleY(${Math.min(1, bLeft).toFixed(3)})`;
      }
      if (barMidRef.current) {
        barMidRef.current.style.transform = `scaleY(${Math.min(1, bMid).toFixed(3)})`;
      }
      if (barRightRef.current) {
        barRightRef.current.style.transform = `scaleY(${Math.min(1, bRight).toFixed(3)})`;
      }
    };

    const tick = (now: number) => {
      if (reducedMotion || !isVisible()) {
        rafId = 0;
        return;
      }
      if (now - lastLevelAt > 900) {
        targetLevel = Math.max(0.06, targetLevel * 0.92);
      }
      smoothLevel += (targetLevel - smoothLevel) * 0.26;
      delayedLevel += (smoothLevel - delayedLevel) * 0.14;
      applyVisuals(smoothLevel, delayedLevel, now * 0.001);
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (unsubLevel) {
        unsubLevel();
        unsubLevel = undefined;
      }
    };

    const syncRunningState = () => {
      if (reducedMotion || !isVisible()) {
        stopLoop();
        if (reducedMotion) {
          resetStaticVisuals();
        }
        return;
      }
      if (!unsubLevel && subscribeLevel) {
        unsubLevel = subscribeLevel((lvl) => {
          const clamped = Math.max(0, Math.min(1, lvl));
          lastLevelAt =
            typeof performance !== "undefined" ? performance.now() : Date.now();
          targetLevel = Math.max(0.06, clamped);
        });
      }
      if (!rafId && typeof window.requestAnimationFrame === "function") {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      syncRunningState();
    };

    if (mql) {
      if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", onReducedMotionChange);
      } else if (typeof mql.addListener === "function") {
        mql.addListener(onReducedMotionChange);
      }
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && rootRef.current) {
      resizeObserver = new ResizeObserver(syncRunningState);
      resizeObserver.observe(rootRef.current);
    }
    window.addEventListener("resize", syncRunningState);

    syncRunningState();

    return () => {
      stopLoop();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", syncRunningState);
      if (mql) {
        if (typeof mql.removeEventListener === "function") {
          mql.removeEventListener("change", onReducedMotionChange);
        } else if (typeof mql.removeListener === "function") {
          mql.removeListener(onReducedMotionChange);
        }
      }
    };
  }, [active, subscribeLevel]);

  const toneBg = blocked ? "bg-destructive" : "bg-primary";
  const ringBg = blocked ? "bg-destructive" : "bg-primary";
  const barBg = blocked ? "bg-destructive-foreground" : "bg-primary-foreground";
  const coreSize = compact ? "size-7" : "size-8";
  const outerSize = compact ? "size-7" : "size-8";
  const barHeight = compact ? "h-3" : "h-3.5";

  return (
    <span
      ref={rootRef}
      data-testid="memorization-listening-wave"
      data-blocked={blocked ? "true" : "false"}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        compact ? "size-8" : "size-9",
      )}
    >
      <span
        ref={outerRingRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute rounded-full opacity-20 will-change-transform motion-reduce:hidden",
          outerSize,
          ringBg,
        )}
      />
      <span
        ref={innerRingRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute rounded-full opacity-30 will-change-transform motion-reduce:hidden",
          outerSize,
          ringBg,
        )}
      />
      <span
        className={cn(
          "relative inline-flex items-center justify-center gap-[2.5px] rounded-full",
          coreSize,
          toneBg,
        )}
      >
        <span
          ref={barLeftRef}
          aria-hidden="true"
          className={cn(
            "w-[2.5px] rounded-full will-change-transform motion-reduce:scale-y-50",
            barHeight,
            barBg,
          )}
          style={{ transform: "scaleY(0.4)" }}
        />
        <span
          ref={barMidRef}
          aria-hidden="true"
          className={cn(
            "w-[2.5px] rounded-full will-change-transform motion-reduce:scale-y-75",
            barHeight,
            barBg,
          )}
          style={{ transform: "scaleY(0.65)" }}
        />
        <span
          ref={barRightRef}
          aria-hidden="true"
          className={cn(
            "w-[2.5px] rounded-full will-change-transform motion-reduce:scale-y-50",
            barHeight,
            barBg,
          )}
          style={{ transform: "scaleY(0.4)" }}
        />
      </span>
    </span>
  );
}
