"use client";

import { useTranslations } from "next-intl";
import { useRef, type ReactNode, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { CONTROL_SIZE } from "@/components/ui/control";
import { DownvoteIcon, UpvoteIcon } from "@/components/ui/icons";
import { PopoverSheet } from "@/components/ui/popover";

export type VoteDirection = "up" | "down";

/**
 * The badge group. A voted arrow is a filled circle (upvote: payout green, downvote: destructive
 * red, icon in the matching foreground; 6.5:1 or more in both themes), so "you voted" reads at a
 * glance next to the green amount; hover does not undo it.
 */
const VOTED_ARROWS =
  "inline-flex items-center rounded-full border border-border bg-card " +
  "[&_[data-direction=up][aria-pressed=true]]:bg-payout [&_[data-direction=up][aria-pressed=true]]:text-payout-foreground " +
  "[&_[data-direction=down][aria-pressed=true]]:bg-destructive [&_[data-direction=down][aria-pressed=true]]:text-destructive-foreground";

export type VoteBadgeProps = {
  /** The payout, already formatted by the domain (e.g. "$14.99"). */
  amount: string;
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
  /** md: posts and snaps. sm: comments. */
  size?: "md" | "sm";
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
   * Who voted (built, not yet approved): when given, the amount is a button that opens this list
   * (a popover; a bottom sheet on phones), before and after payout. Loaded only when opened.
   */
  votersPanel?: ReactNode;
  votersOpen?: boolean;
  onVotersOpenChange?: (open: boolean) => void;
  /** The list's heading ("128 votes · $2.01 pending"). */
  votersTitle?: string;
  /** The amount button's accessible name ("Pending payout $2.01, 128 votes. Show who voted"). */
  votersLabel?: string;
  /** Called when the viewer shows intent (pointer or focus on the badge), to load what a vote needs. */
  onIntent?: () => void;
  /** Rendered after the badge (e.g. the downvote explanation dialog). */
  children?: ReactNode;
};

/**
 * The Hive vote: stake-weighted, financial, separate from the heart. A bordered group with up
 * arrow, payout and down arrow; the action bar pushes it to the far end. An arrow opens the weight
 * control on its direction (a pressed arrow shows the current vote, with Remove); nothing is voted
 * until the control's button is pressed. Focus returns to the arrow when it closes.
 */
export function VoteBadge({
  amount,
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
}: VoteBadgeProps) {
  const t = useTranslations("Vote");
  const control = CONTROL_SIZE[size];
  const groupRef = useRef<HTMLDivElement>(null);
  const paidRef = useRef<HTMLSpanElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const amountRef = useRef<HTMLButtonElement>(null);

  const amountText = (
    <>
      <span className="sr-only">{t(paidOut ? "paidOut" : estimated ? "payoutEstimated" : "payout")}</span>
      {estimated && !paidOut ? <span aria-hidden>≈</span> : null}
      {amount}
    </>
  );
  // The amount: a quiet text button (no icon, no border) when it opens the voters list, else text.
  const amountControl = votersPanel ? (
    <Button
      ref={amountRef}
      variant="payout"
      size={size === "md" ? "tight" : "tight-sm"}
      aria-label={votersLabel}
      aria-haspopup="dialog"
      aria-expanded={votersOpen}
      data-slot="vote-voters-trigger"
      onClick={() => onVotersOpenChange?.(true)}
    >
      {amountText}
    </Button>
  ) : (
    <span className={`px-0.5 font-semibold text-payout tabular-nums ${control.text}`}>{amountText}</span>
  );
  const votersSheet = (anchor: RefObject<Element | null>) =>
    votersPanel ? (
      <PopoverSheet open={votersOpen} onOpenChange={(open) => onVotersOpenChange?.(open)} anchor={anchor} title={votersTitle} finalFocus={amountRef}>
        {votersPanel}
      </PopoverSheet>
    ) : null;

  if (paidOut) {
    return (
      <span
        ref={paidRef}
        data-slot="vote-badge"
        data-paid-out=""
        title={t("paidOutHint")}
        className={`inline-flex items-center rounded-full border border-border bg-card font-semibold text-payout ${votersPanel ? "px-1" : "px-3.5"} ${control.height} ${control.text}`}
      >
        {votersPanel ? amountControl : amountText}
        {votersSheet(paidRef)}
      </span>
    );
  }

  const arrow = size === "md" ? "icon" : "icon-sm";
  const pressedLabel = (direction: VoteDirection) =>
    vote === direction && votePercent !== null ? t(direction === "up" ? "upvoted" : "downvoted", { percent: votePercent }) : undefined;
  const popup = weightPanel ? { "aria-haspopup": "dialog" as const, "aria-expanded": weightOpen } : {};
  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={t("group")}
      aria-busy={pending || undefined}
      data-slot="vote-badge"
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={VOTED_ARROWS}
    >
      <Button
        variant="ghost"
        size={arrow}
        label={t("upvote")}
        aria-pressed={vote === "up"}
        aria-description={pressedLabel("up")}
        data-direction="up"
        disabled={pending}
        focusableWhenDisabled
        onClick={(event) => {
          openerRef.current = event.currentTarget;
          onUpvote?.();
        }}
        {...popup}
      >
        <UpvoteIcon strokeWidth={2.2} />
      </Button>
      {amountControl}
      <Button
        variant="ghost"
        size={arrow}
        label={t("downvote")}
        aria-pressed={vote === "down"}
        aria-description={pressedLabel("down")}
        data-direction="down"
        disabled={pending}
        focusableWhenDisabled
        onClick={(event) => {
          openerRef.current = event.currentTarget;
          onDownvote?.();
        }}
        {...popup}
      >
        <DownvoteIcon strokeWidth={2.2} />
      </Button>
      {votersSheet(groupRef)}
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
    </div>
  );
}
