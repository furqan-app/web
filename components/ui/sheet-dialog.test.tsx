import { describe, it, expect, vi, afterEach } from "vitest";
import * as React from "react";
import { create, act } from "react-test-renderer";

vi.mock("@radix-ui/react-dialog", () => {
  const mk = (tag: string, name: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Comp = React.forwardRef(({ children, ...props }: any, ref: any) =>
      React.createElement(tag, { ...props, ref, "data-radix": name }, children),
    );
    Comp.displayName = name;
    return Comp;
  };
  return {
    Root: mk("div", "Root"),
    Trigger: mk("button", "Trigger"),
    Close: mk("button", "Close"),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Portal: ({ children }: any) => React.createElement(React.Fragment, null, children),
    Overlay: mk("div", "Overlay"),
    Content: mk("div", "Content"),
    Title: mk("h2", "Title"),
    Description: mk("p", "Description"),
  };
});

import { Sheet, SheetContent, SheetTitle, SheetDescription } from "./sheet";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./dialog";

describe("SheetContent & DialogContent tonal primitives (#742)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders bottom SheetContent with tonal surface, drag handle, and Radix Title/Description", () => {
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <Sheet open>
          <SheetContent side="bottom">
            <SheetTitle>Tafsir</SheetTitle>
            <SheetDescription>Verse commentary</SheetDescription>
          </SheetContent>
        </Sheet>,
      );
    });

    const content = renderer.root.find((n) => n.props["data-radix"] === "Content");
    expect(content.props.className).toContain("fq-sheet-surface");
    expect(content.props.className).toContain("fq-sheet-bottom-surface");
    expect(content.props.className).toContain("fq-sheet-bottom-draggable");
    expect(content.props.className).toContain("rounded-t-[24px]");
    expect(content.props.className).not.toContain("data-[state=open]:translate-y-0");

    const handle = renderer.root.find((n) => n.props["data-sheet-drag-handle"] === "true");
    expect(handle.props.className).toContain("fq-sheet-drag-handle-zone");

    expect(renderer.root.find((n) => n.props["data-radix"] === "Title").children).toEqual(["Tafsir"]);
    expect(renderer.root.find((n) => n.props["data-radix"] === "Description").children).toEqual([
      "Verse commentary",
    ]);
  });

  it("renders side SheetContent without drag handle by default, and adds CSS-gated mobileBottom when opted in", () => {
    let sideOnly!: ReturnType<typeof create>;
    act(() => {
      sideOnly = create(
        <Sheet open>
          <SheetContent side="right">
            <SheetTitle>Settings</SheetTitle>
            <SheetDescription>App settings</SheetDescription>
          </SheetContent>
        </Sheet>,
      );
    });
    expect(
      sideOnly.root.findAll((n) => n.props["data-sheet-drag-handle"] === "true"),
    ).toHaveLength(0);
    // Visible default close button present when hideDefaultClose is false
    expect(
      sideOnly.root.findAll((n) => n.props["data-radix"] === "Close" && !n.props["aria-hidden"]),
    ).toHaveLength(1);

    let responsive!: ReturnType<typeof create>;
    act(() => {
      responsive = create(
        <Sheet open>
          <SheetContent side="left" mobileBottom hideDefaultClose>
            <SheetTitle>Recitation</SheetTitle>
            <SheetDescription>Recitation settings</SheetDescription>
          </SheetContent>
        </Sheet>,
      );
    });
    const content = responsive.root.find((n) => n.props["data-radix"] === "Content");
    expect(content.props.className).toContain("fq-sheet-mobile-bottom");
    const handle = responsive.root.find((n) => n.props["data-sheet-drag-handle"] === "true");
    expect(handle.props.className).toContain("fq-sheet-mobile-bottom-handle");
    // Visible close button suppressed when hideDefaultClose is true
    expect(
      responsive.root.findAll((n) => n.props["data-radix"] === "Close" && !n.props["aria-hidden"]),
    ).toHaveLength(0);
  });

  it("forwards callback ref cleanly and intercepts Escape when a nested Radix popover is open", () => {
    const receivedRef = vi.fn();
    const fakePopover = { dispatchEvent: vi.fn() };
    vi.stubGlobal("document", {
      querySelector: vi.fn((sel: string) =>
        sel === "[data-radix-popover-content]" ? fakePopover : null,
      ),
    });

    const onEscapeKeyDown = vi.fn();
    let renderer!: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <Sheet open>
          <SheetContent ref={receivedRef} side="right" onEscapeKeyDown={onEscapeKeyDown}>
            <SheetTitle>Recitation</SheetTitle>
            <SheetDescription>Desc</SheetDescription>
          </SheetContent>
        </Sheet>,
        { createNodeMock: () => ({ nodeType: 1 }) },
      );
    });

    expect(receivedRef).toHaveBeenCalledWith({ nodeType: 1 });

    const content = renderer.root.find((n) => n.props["data-radix"] === "Content");
    const preventDefault = vi.fn();
    content.props.onEscapeKeyDown({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(fakePopover.dispatchEvent).toHaveBeenCalledTimes(1);
    expect(onEscapeKeyDown).not.toHaveBeenCalled();
  });

  it("renders DialogContent as mobile bottom sheet by default, respects mobileBottom={false} and hideDefaultClose, and forwards callback ref", () => {
    const receivedRef = vi.fn();
    let defaultDialog!: ReturnType<typeof create>;
    act(() => {
      defaultDialog = create(
        <Dialog open>
          <DialogContent ref={receivedRef}>
            <DialogTitle>Mark</DialogTitle>
            <DialogDescription>Mark a verse</DialogDescription>
          </DialogContent>
        </Dialog>,
        { createNodeMock: () => ({ nodeType: 1 }) },
      );
    });
    expect(receivedRef).toHaveBeenCalledWith({ nodeType: 1 });
    const content = defaultDialog.root.find((n) => n.props["data-radix"] === "Content");
    expect(content.props.className).toContain("fq-dialog-surface");
    expect(content.props.className).toContain("fq-dialog-mobile-bottom");
    expect(
      defaultDialog.root.findAll((n) => n.props["data-sheet-drag-handle"] === "true"),
    ).toHaveLength(1);
    expect(
      defaultDialog.root.findAll((n) => n.props["data-radix"] === "Close" && !n.props["aria-hidden"]),
    ).toHaveLength(1);

    let blockingGate!: ReturnType<typeof create>;
    act(() => {
      blockingGate = create(
        <Dialog open>
          <DialogContent mobileBottom={false} hideDefaultClose>
            <DialogTitle>Offline</DialogTitle>
            <DialogDescription>Offline setup</DialogDescription>
          </DialogContent>
        </Dialog>,
      );
    });
    const gateContent = blockingGate.root.find((n) => n.props["data-radix"] === "Content");
    expect(gateContent.props.className).not.toContain("fq-dialog-mobile-bottom");
    expect(
      blockingGate.root.findAll((n) => n.props["data-sheet-drag-handle"] === "true"),
    ).toHaveLength(0);
    expect(
      blockingGate.root.findAll((n) => n.props["data-radix"] === "Close" && !n.props["aria-hidden"]),
    ).toHaveLength(0);
  });
});
