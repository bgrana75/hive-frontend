"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { CONTROL_SIZE } from "@/components/ui/control";
import { ChevronDownIcon, DownvoteIcon, UpvoteIcon } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type VoteDirection = "up" | "down";

export type VoteBadgeProps = {
  /** The payout, already formatted by the domain (e.g. "$14.99"). */
  amount: string;
  /** After the 7-day payout window: the arrows go and only the final amount stays. */
  paidOut?: boolean;
  /** The current user's vote, if any (shown as a pressed arrow). */
  vote?: VoteDirection | null;
  /** The viewer's vote weight in percent, shown under the pressed arrow's label ("Upvoted 50 %"). */
  votePercent?: number | null;
  /** The amount includes an estimate of the viewer's own vote (the real payout arrives with the next refresh). */
  estimated?: boolean;
  onUpvote?: () => void;
  onDownvote?: () => void;
  /** True while a vote is being broadcast. */
  pending?: boolean;
  /** md: posts and snaps. sm: comments. */
  size?: "md" | "sm";
  /**
   * The vote weight control (approved, owner 2026-12-23): when given, the amount is a button with a
   * chevron that opens this panel (slider, presets, estimated value).
   */
  weightPanel?: ReactNode;
  weightOpen?: boolean;
  onWeightOpenChange?: (open: boolean) => void;
  /** Called when the viewer shows intent (pointer or focus on the badge), to load what a vote needs. */
  onIntent?: () => void;
  /** Rendered after the badge (e.g. the downvote explanation dialog). */
  children?: ReactNode;
};

/**
 * The Hive vote: stake-weighted, financial, separate from the heart. A bordered group with up
 * arrow, payout and down arrow; the action bar pushes it to the far end. One click on an arrow
 * votes with the viewer's remembered weight (again removes the vote); the amount opens the weight
 * control.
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
  weightOpen,
  onWeightOpenChange,
  onIntent,
  children,
}: VoteBadgeProps) {
  const t = useTranslations("Vote");
  const control = CONTROL_SIZE[size];

  if (paidOut) {
    return (
      <span
        data-slot="vote-badge"
        data-paid-out=""
        title={t("paidOutHint")}
        className={`inline-flex items-center rounded-full border border-border bg-card px-3.5 font-semibold text-payout ${control.height} ${control.text}`}
      >
        <span className="sr-only">{t("paidOut")}</span>
        {amount}
      </span>
    );
  }

  const arrow = size === "md" ? "icon" : "icon-sm";
  const amountText = (
    <>
      <span className="sr-only">{t(estimated ? "payoutEstimated" : "payout")}</span>
      {estimated ? <span aria-hidden>≈</span> : null}
      {amount}
    </>
  );
  const pressedLabel = (direction: VoteDirection) =>
    vote === direction && votePercent !== null ? t(direction === "up" ? "upvoted" : "downvoted", { percent: votePercent }) : undefined;
  return (
    <div
      role="group"
      aria-label={t("group")}
      aria-busy={pending || undefined}
      data-slot="vote-badge"
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className="inline-flex items-center rounded-full border border-border bg-card [&_[data-direction=down][aria-pressed=true]]:text-destructive [&_[data-direction=up][aria-pressed=true]]:text-payout"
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
        onClick={onUpvote}
      >
        <UpvoteIcon strokeWidth={2.2} />
      </Button>
      {weightPanel ? (
        <Popover open={weightOpen} onOpenChange={(open) => onWeightOpenChange?.(open)}>
          <PopoverTrigger
            render={<Button variant="payout" size={size === "md" ? "tight" : "tight-sm"} label={t("weightOpen", { amount })} data-slot="vote-weight-trigger" />}
          >
            {amountText}
            <ChevronDownIcon aria-hidden />
          </PopoverTrigger>
          <PopoverContent>{weightPanel}</PopoverContent>
        </Popover>
      ) : (
        <span className={`px-0.5 font-semibold text-payout ${control.text}`}>{amountText}</span>
      )}
      <Button
        variant="ghost"
        size={arrow}
        label={t("downvote")}
        aria-pressed={vote === "down"}
        aria-description={pressedLabel("down")}
        data-direction="down"
        disabled={pending}
        focusableWhenDisabled
        onClick={onDownvote}
      >
        <DownvoteIcon strokeWidth={2.2} />
      </Button>
      {children}
    </div>
  );
}
