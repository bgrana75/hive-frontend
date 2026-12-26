import { cn } from "cn";
import type { ComponentProps, ElementType } from "react";

/**
 * The surface every feed item, sidebar box and form panel sits on: the xl radius (15px), a hairline
 * border and the soft `shadow-card` (a token per theme, docs/UI_DESIGN.md "Identity"). `padding="lg"` is the post page and comment section.
 */
export type CardProps = Omit<ComponentProps<"div">, "className"> & {
  as?: Extract<ElementType, "div" | "article" | "section" | "aside">;
  padding?: "md" | "lg" | "none";
  /**
   * Phones only (below `sm`): edge to edge, no radius or side borders, 12px padding, as the
   * approved mobile feed shows cards. Wider screens keep the normal card. With `padding="none"`
   * only the radius and side borders go (the rows keep their own padding).
   */
  flushOnPhone?: boolean;
  /**
   * A posts feed's card, which the reader can switch to the compact row (`compact:` variant,
   * src/components/post/post-view.ts): 12px top and bottom padding in that view.
   */
  compactable?: boolean;
  /** A card that opens something (a feed's post): it sinks a little while one of its links is pressed (`press-sink-card`). */
  pressable?: boolean;
  /** Placement only (margins, flex, width). */
  className?: string;
};

const PADDING = { md: "px-4.5 py-4", lg: "px-6 py-5.5", none: "" } as const;
const FLUSH_EDGES = "max-sm:rounded-none max-sm:border-x-0 max-sm:shadow-none";
/** With `padding="none"` (a list of rows with their own padding) only the edges change. */
const FLUSH_ON_PHONE = `max-sm:gap-2 ${FLUSH_EDGES} max-sm:p-3`;

export function Card({ as: Tag = "div", padding = "md", flushOnPhone = false, compactable = false, pressable = false, className, ...props }: CardProps) {
  return (
    <Tag
      data-slot="card"
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card text-card-foreground shadow-card",
        PADDING[padding],
        flushOnPhone && (padding === "none" ? FLUSH_EDGES : FLUSH_ON_PHONE),
        compactable && "compact:py-3 max-sm:compact:py-2.5",
        pressable && "press-sink-card",
        className,
      )}
      {...props}
    />
  );
}

/** A card's heading: 14px semibold, as on the sidebar boxes. */
export function CardTitle({ as: Tag = "h2", ...props }: Omit<ComponentProps<"h2">, "className"> & { as?: "h2" | "h3" }) {
  return <Tag data-slot="card-title" className="font-display text-[15px] font-semibold" {...props} />;
}

export function CardDescription(props: Omit<ComponentProps<"p">, "className">) {
  return <p data-slot="card-description" className="text-[13px] leading-relaxed text-muted-foreground" {...props} />;
}
