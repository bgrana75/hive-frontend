import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { CONTROL_SIZE } from "@/components/ui/control";
import { SpinnerIcon } from "@/components/ui/icons";

export const buttonVariants = cva(
  [
    "focus-ring inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border font-semibold whitespace-nowrap transition-colors select-none",
    "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        /** The one main action in a view: text colour as background, page colour as label. */
        primary: "border-transparent bg-primary text-primary-foreground hover:bg-primary/85",
        /** Secondary actions and the selected pill: surface with a border. */
        secondary: "border-border bg-secondary text-secondary-foreground hover:bg-accent",
        /** Quiet actions (the action row, toolbars): no surface until hover. */
        ghost:
          "border-transparent bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-pressed:text-foreground",
        /** The like heart (LikeButton only): tinted pill, filled when pressed. */
        like: "border-like-border bg-like-surface text-like hover:border-like aria-pressed:border-like aria-pressed:bg-like aria-pressed:text-like-foreground aria-pressed:[&_svg]:fill-current",
        /** The compact like in comment rows (LikeButton only): no surface, filled heart when pressed. */
        "like-quiet": "border-transparent bg-transparent text-like hover:bg-accent aria-pressed:[&_svg]:fill-current",
        /** The payout amount inside the vote badge (VoteBadge only): opens the vote weight control. */
        payout: "border-transparent bg-transparent text-payout hover:bg-accent aria-expanded:bg-accent [&_svg]:text-muted-foreground",
      },
      size: {
        md: `${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text} px-3.5 [&_svg]:size-[18px]`,
        sm: `${CONTROL_SIZE.sm.height} ${CONTROL_SIZE.sm.text} px-2.5 [&_svg]:size-4`,
        icon: `${CONTROL_SIZE.md.square} [&_svg]:size-[18px]`,
        "icon-sm": `${CONTROL_SIZE.sm.square} [&_svg]:size-4`,
        /** Text with little padding, inside a group that already has its own edge (the vote badge). */
        tight: `${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text} gap-0.5 px-1.5 [&_svg]:size-3.5`,
        "tight-sm": `${CONTROL_SIZE.sm.height} ${CONTROL_SIZE.sm.text} gap-0.5 px-1 [&_svg]:size-3.5`,
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
type TextSize = "md" | "sm" | "tight" | "tight-sm";
type IconSize = "icon" | "icon-sm";

type BaseProps = Omit<ButtonPrimitive.Props, "className"> & {
  variant?: ButtonVariant;
  /** Shows a spinner, keeps the label, and blocks clicks while keeping focus. */
  loading?: boolean;
  /** Placement only (margins, flex, width). Never size, colour or radius. */
  className?: string;
};

/** Icon-only buttons must carry an accessible label; text buttons get their name from children. */
export type ButtonProps = BaseProps &
  ({ size?: TextSize; label?: string } | { size: IconSize; label: string });

export function Button({
  className,
  variant,
  size,
  label,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const iconOnly = size === "icon" || size === "icon-sm";

  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      focusableWhenDisabled={loading}
      {...props}
    >
      {loading ? <SpinnerIcon className="animate-spin" aria-hidden /> : null}
      {loading && iconOnly ? null : children}
    </ButtonPrimitive>
  );
}
