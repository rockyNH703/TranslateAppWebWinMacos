import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

// OllaConnect controls: 6px corners, bold labels. Filled and outlined buttons are tactile (1.5px outline, hard shadow that
// lifts on hover and presses on click, see index.css); ghost, link and on-ink buttons stay borderless and just press.
// Borderless buttons keep a transparent border (same size as the tactile ones) and the slight press they always had.
const PRESS =
  "border-2 border-transparent transition-[background-color,color,scale] duration-150 active:not-aria-[haspopup]:scale-[0.97]"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-control bg-clip-padding text-sm font-bold whitespace-nowrap outline-none select-none focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px] [&_svg]:stroke-[1.75]",
  {
    variants: {
      variant: {
        default: "tactile bg-primary text-primary-foreground hover:bg-primary/85",
        brand: "tactile bg-brand text-brand-foreground hover:bg-brand-hover",
        outline:
          "tactile bg-card text-foreground hover:bg-foreground hover:text-background aria-expanded:bg-foreground aria-expanded:text-background",
        secondary: "tactile bg-secondary text-secondary-foreground hover:bg-secondary/70 aria-expanded:bg-secondary",
        ghost: `${PRESS} text-foreground hover:bg-muted aria-expanded:bg-muted`,
        onInk: `${PRESS} text-ink-foreground hover:bg-ink-raised focus-visible:ring-ink-foreground/40`,
        // Text in --brand-strong, the red derived for contrast on red tints (#da291c on the tint is only ~4.3:1). No darker
        // hover tint: on a grey footer it drops below 4.5:1; the tactile lift is the hover cue.
        destructive: "tactile bg-destructive/10 text-brand-strong focus-visible:ring-destructive/25",
        link: `${PRESS} text-select-text underline-offset-4 hover:underline`,
      },
      size: {
        default: "h-10 gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-7 gap-1 px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-8 gap-1.5 px-3 text-[0.8125rem] [&_svg:not([class*='size-'])]:size-4",
        lg: "h-12 gap-2 px-6 text-[0.9375rem] font-bold",
        icon: "size-10",
        "icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-8 [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-12 [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
