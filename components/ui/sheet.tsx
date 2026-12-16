"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { cva, type VariantProps } from "class-variance-authority"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useSheetDragToDismiss } from "@/app/hooks/use-sheet-drag-to-dismiss"

const Sheet = SheetPrimitive.Root

const SheetTrigger = SheetPrimitive.Trigger

const SheetClose = SheetPrimitive.Close

const SheetPortal = SheetPrimitive.Portal

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={cn(
      // `animate-in`/`fade-in-0` are inert here — tailwindcss-animate is not
      // installed, so those classes have never resolved to anything. Real
      // opacity transition instead, matching dialog.tsx.
      "fixed inset-0 z-50 fq-overlay-scrim backdrop-blur-[2px] opacity-0 transition-opacity duration-[220ms] ease-out data-[state=open]:opacity-100 motion-reduce:transition-none",
      className
    )}
    {...props}
    ref={ref}
  />
))
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName

const sheetVariants = cva(
  // Same no-op problem as the overlay: `slide-in-from-*` never resolved, so
  // the sheet has been appearing in place. Each side now declares a real
  // transform. Physical (`-x-`/`-y-`) deliberately, to match the physical
  // `left-0`/`right-0` insets in the side variants below.
  "fixed z-50 gap-4 overflow-y-auto fq-scroll-nice fq-sheet-surface transition-transform ease-out duration-[260ms] data-[state=closed]:duration-[220ms] motion-reduce:transition-none",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b p-6 data-[state=closed]:-translate-y-full data-[state=open]:translate-y-0",
        bottom:
          "inset-x-0 bottom-0 border-t rounded-t-[24px] fq-sheet-bottom-surface fq-sheet-bottom-draggable px-5 pt-0 pb-[max(1.25rem,calc(0.75rem+env(safe-area-inset-bottom,0px)))] data-[state=closed]:translate-y-full",
        left: "inset-y-0 left-0 h-full w-3/4 border-r fq-sheet-side-surface p-6 data-[state=closed]:-translate-x-full data-[state=open]:translate-x-0 sm:max-w-sm",
        right:
          "inset-y-0 right-0 h-full w-3/4 border-l fq-sheet-side-surface p-6 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  }
)

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {
  hideDefaultClose?: boolean
  closeLabel?: string
  overlayClassName?: string
  overlayStyle?: React.CSSProperties
  /**
   * When true on a left/right sheet, renders as a full-width rounded bottom
   * sheet with interactive drag-to-dismiss on mobile (<768px, CSS-gated per
   * ADR 0043) and reverts to a side drawer on md+.
   */
  mobileBottom?: boolean
  /** Suppresses the top drag handle pill on bottom sheets. */
  hideDragHandle?: boolean
  /** Disables interactive pointer drag-to-dismiss on bottom sheets. */
  disableDragToDismiss?: boolean
}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(
  (
    {
      side = "right",
      className,
      children,
      hideDefaultClose = false,
      closeLabel = "Close",
      overlayClassName,
      overlayStyle,
      mobileBottom = false,
      hideDragHandle = false,
      disableDragToDismiss = false,
      onEscapeKeyDown,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      ...props
    },
    ref
  ) => {
    const localContentRef = React.useRef<HTMLDivElement | null>(null)
    const dismissCloseRef = React.useRef<HTMLButtonElement | null>(null)

    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        localContentRef.current = node
        if (typeof ref === "function") {
          ref(node)
        } else if (ref) {
          ;(ref as React.MutableRefObject<HTMLDivElement | null>).current = node
        }
      },
      [ref]
    )

    const isBottomSide = side === "bottom"
    const isResponsiveBottom = !isBottomSide && mobileBottom && (side === "left" || side === "right")
    const dragEnabled = !disableDragToDismiss && (isBottomSide || isResponsiveBottom)

    const handleDragDismiss = React.useCallback(() => {
      dismissCloseRef.current?.click()
    }, [])

    const dragHandlers = useSheetDragToDismiss({
      contentRef: localContentRef,
      onDismiss: handleDragDismiss,
      enabled: dragEnabled,
      activeMediaQuery: isResponsiveBottom ? "(max-width: 767px)" : undefined,
    })

    const showHandle = !hideDragHandle && (isBottomSide || isResponsiveBottom)

    return (
      <SheetPortal>
        <SheetOverlay className={overlayClassName} style={overlayStyle} />
        <SheetPrimitive.Content
          ref={setRefs}
          className={cn(
            sheetVariants({ side }),
            isResponsiveBottom && "fq-sheet-mobile-bottom",
            className
          )}
          onEscapeKeyDown={(e) => {
            // If an open nested Popover exists (e.g. ReciterCombobox, TafsirEditionSelect),
            // let the popover handle Escape first rather than closing the entire sheet.
            const hasOpenPopover = document.querySelector("[data-radix-popover-content]")
            if (hasOpenPopover) {
              e.preventDefault()
              hasOpenPopover.dispatchEvent(new CustomEvent("fq:dismiss-popover"))
              return
            }
            onEscapeKeyDown?.(e)
          }}
          onPointerDown={(e) => {
            if (dragEnabled) dragHandlers.onPointerDown(e)
            onPointerDown?.(e)
          }}
          onPointerMove={(e) => {
            if (dragEnabled) dragHandlers.onPointerMove(e)
            onPointerMove?.(e)
          }}
          onPointerUp={(e) => {
            if (dragEnabled) dragHandlers.onPointerUp(e)
            onPointerUp?.(e)
          }}
          onPointerCancel={(e) => {
            if (dragEnabled) dragHandlers.onPointerCancel(e)
            onPointerCancel?.(e)
          }}
          {...props}
        >
          {dragEnabled ? (
            <SheetPrimitive.Close
              ref={dismissCloseRef}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
          ) : null}
          {showHandle ? (
            <div
              data-sheet-drag-handle="true"
              className={cn(
                "fq-sheet-drag-handle-zone",
                isResponsiveBottom && "fq-sheet-mobile-bottom-handle"
              )}
              aria-hidden="true"
            >
              <div className="fq-sheet-drag-handle" />
            </div>
          ) : null}
          {children}
          {!hideDefaultClose && (
            <SheetPrimitive.Close
              className={cn(
                "fq-chrome-btn fq-focus-ring fq-sheet-close-btn absolute end-3 size-9 disabled:pointer-events-none",
                isBottomSide
                  ? "top-4"
                  : "top-[max(0.75rem,calc(0.5rem+env(safe-area-inset-top,0px)))]"
              )}
            >
              <X className="size-[18px]" strokeWidth={1.8} />
              <span className="sr-only">{closeLabel}</span>
            </SheetPrimitive.Close>
          )}
        </SheetPrimitive.Content>
      </SheetPortal>
    )
  }
)
SheetContent.displayName = SheetPrimitive.Content.displayName

const SheetHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-sheet-drag-header="true"
    className={cn(
      "flex flex-col space-y-1 text-center",
      className
    )}
    {...props}
  />
)
SheetHeader.displayName = "SheetHeader"

const SheetFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
SheetFooter.displayName = "SheetFooter"

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-[15px] font-semibold text-foreground", className)}
    {...props}
  />
))
SheetTitle.displayName = SheetPrimitive.Title.displayName

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-xs text-muted-foreground", className)}
    {...props}
  />
))
SheetDescription.displayName = SheetPrimitive.Description.displayName

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
