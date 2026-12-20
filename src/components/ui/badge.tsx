import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

/**
 * A small pill label: the "via" app on snaps, tags on posts, counts. Pass `render={<a href=… />}`
 * (or a Next.js Link) to make it a link.
 */
export const badgeVariants = cva(
  "focus-ring inline-flex w-fit shrink-0 items-center gap-1 rounded-full border font-medium whitespace-nowrap [&_svg]:size-3",
  {
    variants: {
      variant: {
        muted: "border-transparent bg-muted text-muted-foreground [a]:hover:text-foreground",
        outline: "border-border text-foreground [a]:hover:bg-accent",
        primary: "border-transparent bg-primary text-primary-foreground",
      },
      size: {
        sm: "h-6 px-2.5 text-xs",
        md: "h-7 px-2.5 text-[13px]",
      },
    },
    defaultVariants: { variant: "muted", size: "sm" },
  },
);

export type BadgeProps = Omit<useRender.ComponentProps<"span">, "className"> & VariantProps<typeof badgeVariants>;

export function Badge({ variant, size, render, ...props }: BadgeProps) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">({ className: badgeVariants({ variant, size }) }, props),
    render,
    state: { slot: "badge" },
  });
}
