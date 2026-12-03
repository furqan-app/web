"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { cva, type VariantProps } from "class-variance-authority"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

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
      "fixed inset-0 z-50 bg-overlay/80 backdrop-blur-sm opacity-0 transition-opacity duration-[220ms] ease-out data-[state=open]:opacity-100 motion-reduce:transition-none",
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
  "fixed z-50 gap-4 overflow-y-auto fq-scroll-nice bg-background p-6 fq-panel-cast transition-transform ease-out duration-[260ms] data-[state=closed]:duration-[220ms] motion-reduce:transition-none",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:-translate-y-full data-[state=open]:translate-y-0",
        bottom:
          "inset-x-0 bottom-0 border-t data-[state=closed]:translate-y-full data-[state=open]:translate-y-0",
        left: "inset-y-0 left-0 h-full w-3/4 border-r data-[state=closed]:-translate-x-full data-[state=open]:translate-x-0 sm:max-w-sm",
        right:
          "inset-y-0 right-0 h-full w-3/4 border-l data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 sm:max-w-sm",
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
}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, hideDefaultClose = false, closeLabel = "Close", overlayClassName, overlayStyle, onEscapeKeyDown, ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay className={overlayClassName} style={overlayStyle} />
    <SheetPrimitive.Content
      ref={ref}
      className={cn(sheetVariants({ side }), className)}
      onEscapeKeyDown={(e) => {
        // If an open nested Popover exists (e.g. ReciterCombobox, TafsirEditionSelect),
        // let the popover handle Escape first rather than closing the entire sheet.
        const hasOpenPopover = document.querySelector("[data-radix-popover-content]");
        if (hasOpenPopover) {
          e.preventDefault();
          hasOpenPopover.dispatchEvent(new CustomEvent("fq:dismiss-popover"));
          return;
        }
        onEscapeKeyDown?.(e);
      }}
      {...props}
    >
      {children}
      {!hideDefaultClose && (
        <SheetPrimitive.Close className="fq-focus-ring fq-control-live absolute end-4 top-[max(1rem,calc(0.5rem+env(safe-area-inset-top,0px)))] rounded-sm opacity-70 transition-opacity hover:opacity-100 disabled:pointer-events-none">
          <X className="h-4 w-4" />
          <span className="sr-only">{closeLabel}</span>
        </SheetPrimitive.Close>
      )}
    </SheetPrimitive.Content>
  </SheetPortal>
))
SheetContent.displayName = SheetPrimitive.Content.displayName

const SheetHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-2 text-center sm:text-start",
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
    className={cn("text-sm text-muted-foreground", className)}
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
