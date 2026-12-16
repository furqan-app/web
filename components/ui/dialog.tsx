"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useSheetDragToDismiss } from "@/app/hooks/use-sheet-drag-to-dismiss"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 fq-overlay-scrim backdrop-blur-[2px] opacity-0 transition-opacity duration-[220ms] ease-out data-[state=open]:opacity-100 data-[state=closed]:duration-[200ms] motion-reduce:transition-none",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  hideDefaultClose?: boolean
  closeLabel?: string
  /**
   * When true (default), renders as a full-width rounded bottom sheet with
   * interactive drag-to-dismiss on mobile (<640px, CSS-gated per ADR 0043) and
   * a centered Material tonal dialog on sm+. Set false for blocking gates.
   */
  mobileBottom?: boolean
  /** Disables interactive pointer drag-to-dismiss on mobile bottom sheets. */
  disableDragToDismiss?: boolean
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(
  (
    {
      className,
      children,
      hideDefaultClose = false,
      closeLabel = "Close",
      mobileBottom = true,
      disableDragToDismiss = false,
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

    const dragEnabled = mobileBottom && !disableDragToDismiss

    const handleDragDismiss = React.useCallback(() => {
      dismissCloseRef.current?.click()
    }, [])

    const dragHandlers = useSheetDragToDismiss({
      contentRef: localContentRef,
      onDismiss: handleDragDismiss,
      enabled: dragEnabled,
      activeMediaQuery: "(max-width: 639px)",
    })

    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={setRefs}
          className={cn(
            "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border fq-dialog-surface origin-center scale-95 opacity-0 transition-[transform,opacity] duration-[220ms] ease-out data-[state=open]:scale-100 data-[state=open]:opacity-100 data-[state=closed]:duration-150 motion-reduce:transition-opacity motion-reduce:scale-100 rounded-[24px]",
            mobileBottom
              ? "fq-dialog-mobile-bottom px-5 pt-0 pb-[max(1.25rem,calc(0.75rem+env(safe-area-inset-bottom,0px)))] sm:p-6"
              : "w-[calc(100%-2rem)] p-6",
            className
          )}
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
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {dragEnabled ? (
            <DialogPrimitive.Close
              ref={dismissCloseRef}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
          ) : null}
          {mobileBottom ? (
            <div
              data-sheet-drag-handle="true"
              className="fq-sheet-drag-handle-zone fq-dialog-mobile-bottom-handle"
              aria-hidden="true"
            >
              <div className="fq-sheet-drag-handle" />
            </div>
          ) : null}
          {children}
          {!hideDefaultClose && (
            <DialogPrimitive.Close className="fq-chrome-btn fq-focus-ring fq-dialog-close-btn absolute end-3 top-3.5 size-9 disabled:pointer-events-none">
              <X className="size-[18px]" strokeWidth={1.8} />
              <span className="sr-only">{closeLabel}</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    )
  }
)
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-sheet-drag-header="true"
    className={cn(
      "flex flex-col space-y-1.5 text-center",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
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
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-[15px] font-semibold leading-snug tracking-tight text-foreground",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-xs text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
