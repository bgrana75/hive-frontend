import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { CONTROL_SIZE, OVERLAY_TOUCH_TARGET, TOUCH_TARGET } from "@/components/ui/control";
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
        /**
         * The app's one call to create (Create post in the top bar, New snap): the brand pink with its
         * label colour. Once per screen at most, so the page never turns pink.
         */
        brand: "border-transparent bg-brand text-brand-foreground hover:bg-brand/88",
        /** Secondary actions and the selected pill: surface with a border. */
        secondary: "border-border bg-secondary text-secondary-foreground hover:bg-accent",
        /** Quiet actions (the action row, toolbars): no surface until hover. */
        ghost:
          "border-transparent bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-pressed:text-foreground",
        /**
         * A half of the "action + count" control (ReactionControl: the heart, the like count, the
         * vote count and payout): the group's colour, a tint of it on hover and while its list is open.
         */
        reaction: "border-transparent bg-transparent text-current tabular-nums hover:bg-current/10 aria-expanded:bg-current/10",
      },
      size: {
        md: `${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text} px-3.5 [&_svg]:size-[18px]`,
        sm: `${CONTROL_SIZE.sm.height} ${CONTROL_SIZE.sm.text} px-2.5 [&_svg]:size-4`,
        /** md with less side padding: an icon and a count in a row that must stay on one line (the action row's comments). */
        "md-snug": `${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text} px-2.5 [&_svg]:size-[18px]`,
        icon: `${CONTROL_SIZE.md.square} [&_svg]:size-[18px]`,
        "icon-sm": `${CONTROL_SIZE.sm.square} [&_svg]:size-4`,
        /** An icon beside a count in one pill (the vote arrows): full height, a little narrower. */
        "icon-narrow": `${CONTROL_SIZE.md.narrow} [&_svg]:size-[18px]`,
        "icon-narrow-sm": `${CONTROL_SIZE.sm.narrow} [&_svg]:size-4`,
        /** The round floating action button on phones (the "New snap" button of the approved mobile layout): 56px. */
        "icon-lg": "size-14 [&_svg]:size-6",
        /** Text with little padding, inside a group that already has its own edge (a reaction's count). */
        tight: `${CONTROL_SIZE.md.height} ${CONTROL_SIZE.md.text} px-2`,
        "tight-sm": `${CONTROL_SIZE.sm.height} ${CONTROL_SIZE.sm.text} px-1.5`,
        /** The quiet action row (snaps): 32px, small counts, a 44px touch target on phones. */
        quiet: `${CONTROL_SIZE.quiet.height} ${CONTROL_SIZE.quiet.text} ${TOUCH_TARGET} px-2 [&_svg]:size-[18px]`,
        "icon-quiet": `${CONTROL_SIZE.quiet.square} ${TOUCH_TARGET} [&_svg]:size-[18px]`,
        "tight-quiet": `${CONTROL_SIZE.quiet.height} ${CONTROL_SIZE.quiet.text} ${TOUCH_TARGET} px-1`,
        /** Over a picture (ImageCarousel's arrows): 36px round with a 44px touch target all round; pair with `secondary`. */
        "icon-overlay": `${CONTROL_SIZE.sm.square} ${OVERLAY_TOUCH_TARGET} shadow-card [&_svg]:size-5`,
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
type TextSize = "md" | "md-snug" | "sm" | "tight" | "tight-sm" | "quiet" | "tight-quiet";
type IconSize = "icon" | "icon-sm" | "icon-narrow" | "icon-narrow-sm" | "icon-lg" | "icon-quiet" | "icon-overlay";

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
  const iconOnly = size !== undefined && size.startsWith("icon");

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
