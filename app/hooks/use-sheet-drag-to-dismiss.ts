"use client";

import * as React from "react";

const DRAG_DEADZONE_PX = 8;
const DISMISS_MIN_PX = 80;
const DISMISS_HEIGHT_RATIO = 0.25;
const DISMISS_VELOCITY_PX_MS = 0.5;
const DISMISS_FLICK_MIN_PX = 24;

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, [contenteditable="true"], [role="slider"], [role="combobox"], [role="listbox"], [data-radix-popover-content]';

function hasScrolledAncestor(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    if (node.scrollTop > 1) {
      return true;
    }
    node = node.parentElement;
  }
  return boundary.scrollTop > 1;
}

function isReducedMotionPreferred(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface UseSheetDragToDismissOptions {
  /** Ref to the sheet/dialog content element receiving `--fq-sheet-drag-y`. */
  contentRef: React.RefObject<HTMLElement | null>;
  /** Called when drag crosses distance or flick-velocity threshold. */
  onDismiss: () => void;
  /** Whether drag-to-dismiss is enabled for this surface. */
  enabled: boolean;
  /** Optional media query checked at pointerdown (e.g. "(max-width: 767px)"). */
  activeMediaQuery?: string;
}

export interface SheetDragHandlers {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
}

/**
 * Zero-dependency pointer-event drag-to-dismiss for bottom sheets.
 *
 * Writes directly to `--fq-sheet-drag-y` on the content DOM element during drag
 * so tracking stays 1:1 with zero React re-renders per pointer move. Never
 * registers `popstate` or `navigate` listeners — back-gesture dismissal remains
 * exclusively owned by `useCloseOnBackGesture` + `overlay-back-guard.ts`.
 */
export function useSheetDragToDismiss({
  contentRef,
  onDismiss,
  enabled,
  activeMediaQuery,
}: UseSheetDragToDismissOptions): SheetDragHandlers {
  const onDismissRef = React.useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const dragStateRef = React.useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    currentY: number;
    fromHandle: boolean;
    dragging: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    currentY: 0,
    fromHandle: false,
    dragging: false,
  });

  const resetVisual = React.useCallback((el: HTMLElement | null) => {
    if (!el) return;
    el.classList.remove("fq-sheet-dragging");
    el.style.removeProperty("--fq-sheet-drag-y");
  }, []);

  React.useEffect(() => {
    const el = contentRef.current;
    return () => {
      resetVisual(el);
    };
  }, [contentRef, resetVisual]);

  const isDragActiveNow = React.useCallback((): boolean => {
    if (!enabled) return false;
    if (!activeMediaQuery) return true;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(activeMediaQuery).matches;
  }, [enabled, activeMediaQuery]);

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (!isDragActiveNow()) return;

      const contentEl = contentRef.current;
      if (!contentEl) return;

      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const fromHandle = Boolean(targetEl?.closest("[data-sheet-drag-handle]"));
      const fromHeader = Boolean(targetEl?.closest("[data-sheet-drag-header]"));

      // Never hijack interactive elements (buttons, inputs, popovers, etc.),
      // even if they sit inside the header.
      if (!fromHandle && targetEl?.closest(INTERACTIVE_SELECTOR)) {
        return;
      }

      // Outside the handle/header, only allow starting a drag when inner scroll
      // is already at the very top.
      if (!fromHandle && !fromHeader && hasScrolledAncestor(e.target, contentEl)) {
        return;
      }

      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        currentY: 0,
        fromHandle,
        dragging: fromHandle,
      };

      if (fromHandle) {
        contentEl.classList.add("fq-sheet-dragging");
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Pointer capture can throw on synthetic events in tests.
        }
      }
    },
    [contentRef, isDragActiveNow],
  );

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const state = dragStateRef.current;
      if (state.pointerId === null || state.pointerId !== e.pointerId) return;

      const contentEl = contentRef.current;
      if (!contentEl) return;

      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;

      if (!state.dragging) {
        if (Math.abs(dy) < DRAG_DEADZONE_PX && Math.abs(dx) < DRAG_DEADZONE_PX) {
          return;
        }
        // Only engage drag on clearly downward vertical intent; horizontal
        // swipes or upward scrolling release tracking immediately.
        if (dy <= 0 || Math.abs(dy) <= Math.abs(dx) * 1.2) {
          state.pointerId = null;
          return;
        }
        if (hasScrolledAncestor(e.target, contentEl)) {
          state.pointerId = null;
          return;
        }
        state.dragging = true;
        state.startY = e.clientY;
        state.startTime = performance.now();
        contentEl.classList.add("fq-sheet-dragging");
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic events may not support pointer capture.
        }
        return;
      }

      const deltaY = e.clientY - state.startY;
      let visualY: number;
      if (deltaY < 0) {
        // Subtle upward rubber-band resistance only when dragging the handle.
        visualY = state.fromHandle ? -Math.pow(Math.abs(deltaY), 0.55) : 0;
      } else {
        visualY = deltaY;
      }

      state.currentY = visualY;
      if (!isReducedMotionPreferred()) {
        contentEl.style.setProperty("--fq-sheet-drag-y", `${visualY}px`);
      }
    },
    [contentRef],
  );

  const finishDrag = React.useCallback(
    (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
      const state = dragStateRef.current;
      if (state.pointerId === null || state.pointerId !== e.pointerId) return;

      const contentEl = contentRef.current;
      const wasDragging = state.dragging;
      const currentY = state.currentY;
      const elapsedMs = Math.max(1, performance.now() - state.startTime);

      state.pointerId = null;
      state.dragging = false;
      state.currentY = 0;

      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors on detached elements.
      }

      if (!contentEl) return;
      contentEl.classList.remove("fq-sheet-dragging");

      if (!wasDragging || cancelled) {
        contentEl.style.removeProperty("--fq-sheet-drag-y");
        return;
      }

      const sheetHeight = contentEl.getBoundingClientRect().height || 400;
      const distanceThreshold = Math.max(DISMISS_MIN_PX, sheetHeight * DISMISS_HEIGHT_RATIO);
      const velocity = currentY / elapsedMs;

      const shouldDismiss =
        currentY >= distanceThreshold ||
        (currentY >= DISMISS_FLICK_MIN_PX && velocity >= DISMISS_VELOCITY_PX_MS);

      contentEl.style.removeProperty("--fq-sheet-drag-y");

      if (shouldDismiss) {
        onDismissRef.current();
      }
    },
    [contentRef],
  );

  const onPointerUp = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => finishDrag(e, false),
    [finishDrag],
  );

  const onPointerCancel = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => finishDrag(e, true),
    [finishDrag],
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}
