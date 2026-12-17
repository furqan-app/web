import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";
import { create, act } from "react-test-renderer";
import {
  useSheetDragToDismiss,
  type SheetDragHandlers,
  type UseSheetDragToDismissOptions,
} from "./use-sheet-drag-to-dismiss";

function createFakeElement(opts?: {
  height?: number;
  scrollTop?: number;
  matchesSelector?: Record<string, boolean>;
  parent?: HTMLElement | null;
}) {
  const styles = new Map<string, string>();
  const classes = new Set<string>();
  const el = {
    scrollTop: opts?.scrollTop ?? 0,
    parentElement: opts?.parent ?? null,
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    style: {
      setProperty: (k: string, v: string) => styles.set(k, v),
      removeProperty: (k: string) => styles.delete(k),
      getPropertyValue: (k: string) => styles.get(k) ?? "",
    },
    getBoundingClientRect: () => ({ height: opts?.height ?? 400 }),
    closest: (sel: string) => (opts?.matchesSelector?.[sel] ? el : null),
    setPointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => true),
    releasePointerCapture: vi.fn(),
  };
  // Make `instanceof HTMLElement` pass in node test env if HTMLElement is defined
  if (typeof HTMLElement !== "undefined") {
    Object.setPrototypeOf(el, HTMLElement.prototype);
  }
  return { el: el as unknown as HTMLElement, styles, classes };
}

function mountHook(options: UseSheetDragToDismissOptions) {
  let handlers!: SheetDragHandlers;
  function Harness() {
    handlers = useSheetDragToDismiss(options);
    return null;
  }
  let renderer: ReturnType<typeof create>;
  act(() => {
    renderer = create(React.createElement(Harness));
  });
  return {
    getHandlers: () => handlers,
    unmount: () => act(() => renderer.unmount()),
  };
}

function makePointerEvent(overrides: {
  pointerId?: number;
  clientX?: number;
  clientY?: number;
  button?: number;
  pointerType?: string;
  target: unknown;
  currentTarget: unknown;
}) {
  return {
    pointerId: overrides.pointerId ?? 1,
    clientX: overrides.clientX ?? 100,
    clientY: overrides.clientY ?? 100,
    button: overrides.button ?? 0,
    pointerType: overrides.pointerType ?? "touch",
    target: overrides.target,
    currentTarget: overrides.currentTarget,
  } as unknown as React.PointerEvent<HTMLElement>;
}

describe("useSheetDragToDismiss", () => {
  let nowMs = 1000;

  beforeEach(() => {
    nowMs = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);
    vi.stubGlobal("HTMLElement", class MockHTMLElement {});
    vi.stubGlobal("window", {
      matchMedia: vi.fn(() => ({ matches: false })),
    });
  });

  it("dismisses when dragged downward past 25% of sheet height", () => {
    const { el, styles, classes } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    expect(classes.has("fq-sheet-dragging")).toBe(true);

    nowMs = 1400; // slow drag (400ms), so distance threshold governs
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 220, target: el, currentTarget: el }),
    );
    expect(styles.get("--fq-sheet-drag-y")).toBe("120px");

    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 220, target: el, currentTarget: el }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    expect(styles.has("--fq-sheet-drag-y")).toBe(false);
  });

  it("dismisses on a fast downward flick above velocity threshold", () => {
    const { el } = createFakeElement({
      height: 600,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    nowMs = 1040; // 40ms -> 40px / 40ms = 1.0 px/ms > 0.5
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 140, target: el, currentTarget: el }),
    );
    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 140, target: el, currentTarget: el }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("snaps back without dismissing when released below threshold", () => {
    const { el, styles, classes } = createFakeElement({
      height: 500,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    nowMs = 1500;
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 150, target: el, currentTarget: el }),
    );
    expect(styles.get("--fq-sheet-drag-y")).toBe("50px");

    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 150, target: el, currentTarget: el }),
    );
    expect(onDismiss).not.toHaveBeenCalled();
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    expect(styles.has("--fq-sheet-drag-y")).toBe(false);
  });

  it("applies upward rubber-band resistance on the handle and does not dismiss", () => {
    const { el, styles } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 200, target: el, currentTarget: el }),
    );
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    const visualY = parseFloat(styles.get("--fq-sheet-drag-y") ?? "0");
    expect(visualY).toBeLessThan(0);
    expect(Math.abs(visualY)).toBeLessThan(20);

    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("ignores drag when activeMediaQuery does not match (desktop)", () => {
    const { el, classes } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({
      contentRef,
      onDismiss,
      enabled: true,
      activeMediaQuery: "(max-width: 767px)",
    });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 300, target: el, currentTarget: el }),
    );
    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 300, target: el, currentTarget: el }),
    );
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("does not engage body drag when a scrollable container is scrolled down", () => {
    const { el, classes } = createFakeElement({ height: 400, scrollTop: 32 });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 260, target: el, currentTarget: el }),
    );
    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 260, target: el, currentTarget: el }),
    );
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("resets without dismissing on pointercancel", () => {
    const { el, styles, classes } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const contentRef = { current: el };
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 320, target: el, currentTarget: el }),
    );
    getHandlers().onPointerCancel(
      makePointerEvent({ clientY: 320, target: el, currentTarget: el }),
    );
    expect(onDismiss).not.toHaveBeenCalled();
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    expect(styles.has("--fq-sheet-drag-y")).toBe(false);
  });

  it("does nothing when enabled is false", () => {
    const { el, classes } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef: { current: el }, onDismiss, enabled: false });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 320, target: el, currentTarget: el }),
    );
    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 320, target: el, currentTarget: el }),
    );
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("ignores pointer starts on interactive controls inside the header", () => {
    const { el, classes } = createFakeElement({
      height: 400,
      matchesSelector: {
        "[data-sheet-drag-header]": true,
        'button, a, input, textarea, select, [contenteditable="true"], [role="slider"], [role="combobox"], [role="listbox"], [data-radix-popover-content]': true,
      },
    });
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef: { current: el }, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 300, target: el, currentTarget: el }),
    );
    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 300, target: el, currentTarget: el }),
    );
    expect(classes.has("fq-sheet-dragging")).toBe(false);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("supports dragging from the non-interactive header after the deadzone", () => {
    const { el, styles } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-header]": true },
    });
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef: { current: el }, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    // Cross deadzone (dy = 16 > 8)
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 116, target: el, currentTarget: el }),
    );
    // Drag past 25% of 400px
    nowMs = 1500;
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 250, target: el, currentTarget: el }),
    );
    expect(styles.get("--fq-sheet-drag-y")).toBe("134px");

    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 250, target: el, currentTarget: el }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("honors prefers-reduced-motion by skipping live transform updates while still dismissing past threshold", () => {
    vi.stubGlobal("window", {
      matchMedia: vi.fn((q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" })),
    });
    const { el, styles } = createFakeElement({
      height: 400,
      matchesSelector: { "[data-sheet-drag-handle]": true },
    });
    const onDismiss = vi.fn();
    const { getHandlers } = mountHook({ contentRef: { current: el }, onDismiss, enabled: true });

    getHandlers().onPointerDown(
      makePointerEvent({ clientY: 100, target: el, currentTarget: el }),
    );
    nowMs = 1500;
    getHandlers().onPointerMove(
      makePointerEvent({ clientY: 260, target: el, currentTarget: el }),
    );
    expect(styles.has("--fq-sheet-drag-y")).toBe(false);

    getHandlers().onPointerUp(
      makePointerEvent({ clientY: 260, target: el, currentTarget: el }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
