"use client";

import { useRef, type ReactNode, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { CONTROL_SIZE } from "@/components/ui/control";
import { PopoverSheet } from "@/components/ui/popover";

/**
 * How the group looks. The like and the vote stay visually apart (votes are financial):
 * - like: the heart's tinted pill, filled in the like colour once liked (`active`);
 * - like-quiet: comments' heart, no surface;
 * - vote: the vote badge's card pill; a voted arrow is a filled circle (upvote: payout green,
 *   downvote: destructive red, icon in the matching foreground; 6.5:1 or more in both themes).
 * - quiet: the reblog; the action row's ghost colour, the text colour once done (`active`).
 * - like-plain, vote-plain: the snaps' quiet action row (size `quiet`): no surface, muted until
 *   hovered or done.
 */
const TONES = {
  like:
    "rounded-full border border-like-border bg-like-surface text-like data-active:border-like data-active:bg-like data-active:text-like-foreground " +
    "[&_[aria-pressed=true]_svg]:fill-current",
  "like-quiet": "text-like [&_[aria-pressed=true]_svg]:fill-current",
  vote:
    "rounded-full border border-border bg-card " +
    // The circle is the arrow's icon box (as wide as the narrower arrow button), so it stays round.
    "[&_[data-direction=up][aria-pressed=true]_[data-slot=vote-arrow]]:bg-payout [&_[data-direction=up][aria-pressed=true]]:text-payout-foreground " +
    "[&_[data-direction=down][aria-pressed=true]_[data-slot=vote-arrow]]:bg-destructive [&_[data-direction=down][aria-pressed=true]]:text-destructive-foreground",
  quiet: "rounded-full text-muted-foreground data-active:text-foreground",
  /** The snaps' quiet row: a plain muted heart and count, the like colour on hover and once liked. */
  "like-plain": "text-muted-foreground transition-colors hover:text-like data-active:text-like [&_[aria-pressed=true]_svg]:fill-current",
  /**
   * The snaps' quiet row: plain muted arrows, each in its colour on hover and once voted (upvote:
   * payout green, downvote: destructive red); the payout keeps its colour.
   */
  "vote-plain":
    "text-muted-foreground " +
    "[&_[data-direction=up]:hover]:text-payout [&_[data-direction=up][aria-pressed=true]]:text-payout " +
    "[&_[data-direction=down]:hover]:text-destructive [&_[data-direction=down][aria-pressed=true]]:text-destructive",
} as const;

export type ReactionTone = keyof typeof TONES;

export type ReactionControlProps = {
  tone: ReactionTone;
  size?: "md" | "sm" | "quiet";
  /** The group's accessible name ("Likes", "Hive vote"). */
  label: string;
  /** Liked: the like pill is filled. */
  active?: boolean;
  busy?: boolean;
  /** The action button(s) before the count: the heart, the up arrow. */
  leading?: ReactNode;
  /** After the count: the down arrow. */
  trailing?: ReactNode;
  /** A thin line between the action and the count (the like), so the two targets read apart. */
  divider?: boolean;
  /** What the count button shows (the number; the vote adds its payout) and its own accessible name. */
  count: ReactNode;
  countLabel: string;
  /** The list of who did it (voters, likers), opened by the count button; without it the count is plain text. */
  list?: { open: boolean; onOpenChange: (open: boolean) => void; title: string; panel: ReactNode };
  /** Hover text on the group (the paid-out hint). */
  title?: string;
  onIntent?: () => void;
  /** The group, for popovers anchored to it (the vote weight control). */
  groupRef?: RefObject<HTMLDivElement | null>;
  /** Rendered inside the group, after the rest (the weight control, dialogs). */
  children?: ReactNode;
};

/**
 * The ONE "action + count" control (built, not yet approved), used by the heart and the Hive vote
 * on cards, the post page, snaps and comments, and by the reblog on posts: two separate hit targets in one group. The action
 * (heart: like or unlike; arrows: open the vote weight control) and the count, a button of its own
 * that opens who did it in a `PopoverSheet` (a popover against the group; a bottom sheet on
 * phones). Focus returns to the count when the list closes. Sizes from `CONTROL_SIZE` via Button.
 */
export function ReactionControl({
  tone,
  size = "md",
  label,
  active = false,
  busy = false,
  leading,
  trailing,
  divider = false,
  count,
  countLabel,
  list,
  title,
  onIntent,
  groupRef,
  children,
}: ReactionControlProps) {
  const ownRef = useRef<HTMLDivElement>(null);
  const anchor = groupRef ?? ownRef;
  const countRef = useRef<HTMLButtonElement>(null);
  return (
    <div
      ref={anchor}
      role="group"
      aria-label={label}
      aria-busy={busy || undefined}
      title={title}
      data-slot="reaction-control"
      data-tone={tone}
      data-active={active || undefined}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={`inline-flex items-center ${TONES[tone]}`}
    >
      {leading}
      {divider ? <ReactionDivider /> : null}
      {list ? (
        <Button
          ref={countRef}
          variant="reaction"
          size={size === "md" ? "tight" : size === "sm" ? "tight-sm" : "tight-quiet"}
          aria-label={countLabel}
          aria-haspopup="dialog"
          aria-expanded={list.open}
          data-slot="reaction-count"
          onClick={() => list.onOpenChange(true)}
        >
          {count}
        </Button>
      ) : (
        <span className={`inline-flex items-center gap-1.5 px-2 font-semibold tabular-nums ${CONTROL_SIZE[size].height} ${CONTROL_SIZE[size].text}`}>
          <span className="sr-only">{countLabel}</span>
          <span aria-hidden className="contents">
            {count}
          </span>
        </span>
      )}
      {trailing}
      {list ? (
        <PopoverSheet open={list.open} onOpenChange={list.onOpenChange} anchor={anchor} title={list.title} finalFocus={countRef}>
          {list.panel}
        </PopoverSheet>
      ) : null}
      {children}
    </div>
  );
}

/**
 * The thin line that keeps two parts of a reaction apart: the heart and its count (`divider`), the
 * vote count and its payout (VoteBadge). `spaced`: inside one button whose parts are 6px apart, it
 * takes 2px more on each side (8px), so the two numbers read as two things.
 */
export function ReactionDivider({ spaced = false }: { spaced?: boolean }) {
  return <span aria-hidden data-slot="reaction-divider" className={`h-4 w-px shrink-0 bg-current opacity-30 ${spaced ? "mx-0.5" : ""}`} />;
}
