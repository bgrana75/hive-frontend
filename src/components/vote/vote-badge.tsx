"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ReactNode, type RefObject } from "react";

import { ReactionControl, ReactionDivider } from "@/components/content/reaction-control";
import { Button } from "@/components/ui/button";
import { CONTROL_SIZE } from "@/components/ui/control";
import { DownvoteIcon, UpvoteIcon } from "@/components/ui/icons";
import { PopoverSheet } from "@/components/ui/popover";
import { usePop } from "@/components/ui/use-pop";
import { formatCount } from "@/lib/format-count";

export type VoteDirection = "up" | "down";

export type VoteBadgeProps = {
  /** The payout, already formatted by the domain (e.g. "$14.99"). */
  amount: string;
  /** Current votes (live, plus the viewer's own change); null while unknown: no number is shown. */
  count?: number | null;
  /** After the 7-day payout window: the arrows go and only the final amount stays. */
  paidOut?: boolean;
  /** The current user's vote, if any (shown as a pressed arrow). */
  vote?: VoteDirection | null;
  /** The viewer's vote weight in percent, read out with the pressed arrow ("You upvoted at 50 %"). */
  votePercent?: number | null;
  /** The amount includes an estimate of the viewer's own vote (the real payout arrives with the next refresh). */
  estimated?: boolean;
  /** An arrow was pressed: open the weight control on that direction. Never votes by itself. */
  onUpvote?: () => void;
  onDownvote?: () => void;
  /** True while a vote is being broadcast. */
  pending?: boolean;
  /** md: posts. sm: comments. quiet: the snaps' quiet row (plain arrows, no pill). */
  size?: "md" | "sm" | "quiet";
  /**
   * The vote weight control (approved, owner 2026-12-23: it opens for every vote). Shown next to
   * the badge (a bottom sheet on phones) while `weightOpen`; the arrows open it.
   */
  weightPanel?: ReactNode;
  weightOpen?: boolean;
  /** Called with false when the control closes (Escape, outside click, after voting). */
  onWeightOpenChange?: (open: boolean) => void;
  /** Focused when the control opens (the weight slider). */
  weightFocus?: RefObject<HTMLElement | null>;
  /**
   * Who voted (built, not yet approved): when given, the count and amount are one button that opens
   * this list (a popover; a bottom sheet on phones), before and after payout. Loaded only when opened.
   */
  votersPanel?: ReactNode;
  votersOpen?: boolean;
  onVotersOpenChange?: (open: boolean) => void;
  /** The list's heading ("128 votes · $2.01 pending"). */
  votersTitle?: string;
  /** The count button's accessible name ("Pending payout $2.01, 128 votes. Show who voted"). */
  votersLabel?: string;
  /** Called when the viewer shows intent (pointer or focus on the badge), to load what a vote needs. */
  onIntent?: () => void;
  /** Rendered after the badge (e.g. the downvote explanation dialog). */
  children?: ReactNode;
  /**
   * Set by the action bar only: the container-query class from which the badge's extras show (e.g.
   * `@min-[23rem]:contents`). Below it the down arrow gives way to the bar's More menu (Downvote,
   * the same weight control) and the vote count is left to the voters button's name, so a narrow
   * row never wraps; the up arrow and the amount always stay.
   */
  narrowFrom?: string;
};

/**
 * The Hive vote: stake-weighted, financial, separate from the heart. A `ReactionControl` (tone
 * vote) with the up arrow, the vote count with the payout (one button: who voted), and the down
 * arrow; the action bar pushes it to the far end. An arrow opens the weight control on its
 * direction (a pressed arrow shows the current vote, with Remove); nothing is voted until the
 * control's button is pressed. Focus returns to the arrow when it closes. After payout the arrows
 * go and the count with the final amount stays.
 */
export function VoteBadge({
  amount,
  count = null,
  paidOut = false,
  vote = null,
  votePercent = null,
  estimated = false,
  onUpvote,
  onDownvote,
  pending = false,
  size = "md",
  weightPanel,
  weightOpen = false,
  onWeightOpenChange,
  weightFocus,
  votersPanel,
  votersOpen = false,
  onVotersOpenChange,
  votersTitle = "",
  votersLabel,
  onIntent,
  children,
  narrowFrom,
}: VoteBadgeProps) {
  const t = useTranslations("Vote");
  const locale = useLocale();
  const groupRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const upIcon = useRef<HTMLSpanElement>(null);
  const downIcon = useRef<HTMLSpanElement>(null);
  // The small pop on the arrow the reader just voted with: only when a vote starts broadcasting
  // (`pending` turns on with a direction), never when the viewer's vote arrives with the page's state.
  const [sending, setSending] = useState({ pending, pops: { up: 0, down: 0 } });
  if (sending.pending !== pending) {
    const cast = pending && vote !== null ? vote : null;
    setSending({ pending, pops: cast ? { ...sending.pops, [cast]: sending.pops[cast] + 1 } : sending.pops });
  }
  usePop(upIcon, sending.pops.up);
  usePop(downIcon, sending.pops.down);

  const content = (
    <>
      {count !== null ? (
        // The count and the line after it come and go together (a narrow row keeps the payout alone).
        <span className={narrowFrom ? `hidden ${narrowFrom}` : "contents"}>
          <span className="font-medium text-muted-foreground" data-slot="vote-count">
            {formatCount(count, locale)}
          </span>
          <ReactionDivider spaced />
        </span>
      ) : null}
      <span className="font-semibold text-payout">
        {estimated && !paidOut ? <span aria-hidden>≈</span> : null}
        {amount}
      </span>
    </>
  );
  const shared = {
    tone: size === "quiet" ? ("vote-plain" as const) : ("vote" as const),
    size,
    label: t("group"),
    count: content,
    countLabel: votersLabel ?? `${t(paidOut ? "paidOut" : estimated ? "payoutEstimated" : "payout")} ${amount}`,
    list: votersPanel ? { open: votersOpen, onOpenChange: (open: boolean) => onVotersOpenChange?.(open), title: votersTitle, panel: votersPanel } : undefined,
  };

  if (paidOut) return <ReactionControl {...shared} title={t("paidOutHint")} />;

  const arrow = size === "md" ? "icon-narrow" : size === "sm" ? "icon-narrow-sm" : "icon-quiet";
  const pressedLabel = (direction: VoteDirection) =>
    vote === direction && votePercent !== null ? t(direction === "up" ? "upvoted" : "downvoted", { percent: votePercent }) : undefined;
  const popup = weightPanel ? { "aria-haspopup": "dialog" as const, "aria-expanded": weightOpen } : {};
  const arrowButton = (direction: VoteDirection) => (
    <Button
      variant="ghost"
      size={arrow}
      label={t(direction === "up" ? "upvote" : "downvote")}
      aria-pressed={vote === direction}
      aria-description={pressedLabel(direction)}
      data-direction={direction}
      disabled={pending}
      focusableWhenDisabled
      onClick={(event) => {
        openerRef.current = event.currentTarget;
        (direction === "up" ? onUpvote : onDownvote)?.();
      }}
      {...popup}
    >
      {/* The icon box: a circle as wide as the narrow button, so a vote's filled circle stays round. */}
      <span
        ref={direction === "up" ? upIcon : downIcon}
        data-slot="vote-arrow"
        className={`inline-flex shrink-0 items-center justify-center rounded-full ${CONTROL_SIZE[size].dot}`}
      >
        {direction === "up" ? <UpvoteIcon strokeWidth={2.2} /> : <DownvoteIcon strokeWidth={2.2} />}
      </span>
    </Button>
  );
  return (
    <ReactionControl {...shared} busy={pending} groupRef={groupRef} onIntent={onIntent} leading={arrowButton("up")}
      trailing={narrowFrom ? <span className={`hidden ${narrowFrom}`}>{arrowButton("down")}</span> : arrowButton("down")}
    >
      {weightPanel ? (
        <PopoverSheet
          open={weightOpen}
          onOpenChange={(open) => onWeightOpenChange?.(open)}
          anchor={groupRef}
          title={t("weight.title")}
          initialFocus={weightFocus}
          finalFocus={openerRef}
        >
          {weightPanel}
        </PopoverSheet>
      ) : null}
      {children}
    </ReactionControl>
  );
}
