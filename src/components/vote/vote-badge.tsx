import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { CONTROL_SIZE } from "@/components/ui/control";
import { DownvoteIcon, UpvoteIcon } from "@/components/ui/icons";

export type VoteDirection = "up" | "down";

export type VoteBadgeProps = {
  /** The payout, already formatted by the domain (e.g. "$14.99"). */
  amount: string;
  /** After the 7-day payout window: the arrows go and only the final amount stays. */
  paidOut?: boolean;
  /** The current user's vote, if any (shown as a pressed arrow). */
  vote?: VoteDirection | null;
  onUpvote?: () => void;
  onDownvote?: () => void;
  /** True while a vote is being broadcast. */
  pending?: boolean;
  /** md: posts and snaps. sm: comments. */
  size?: "md" | "sm";
};

/**
 * The Hive vote: stake-weighted, financial, separate from the heart. A bordered group with up
 * arrow, payout and down arrow; the action bar pushes it to the far end.
 */
export function VoteBadge({
  amount,
  paidOut = false,
  vote = null,
  onUpvote,
  onDownvote,
  pending = false,
  size = "md",
}: VoteBadgeProps) {
  const t = useTranslations("Vote");
  const control = CONTROL_SIZE[size];

  if (paidOut) {
    return (
      <span
        data-slot="vote-badge"
        data-paid-out=""
        className={`inline-flex items-center rounded-full border border-border bg-card px-3.5 font-semibold text-payout ${control.height} ${control.text}`}
      >
        <span className="sr-only">{t("paidOut")}</span>
        {amount}
      </span>
    );
  }

  const arrow = size === "md" ? "icon" : "icon-sm";
  return (
    <div
      role="group"
      aria-label={t("group")}
      aria-busy={pending || undefined}
      data-slot="vote-badge"
      className="inline-flex items-center rounded-full border border-border bg-card [&_[data-direction=down][aria-pressed=true]]:text-destructive [&_[data-direction=up][aria-pressed=true]]:text-payout"
    >
      <Button
        variant="ghost"
        size={arrow}
        label={t("upvote")}
        aria-pressed={vote === "up"}
        data-direction="up"
        disabled={pending}
        focusableWhenDisabled
        onClick={onUpvote}
      >
        <UpvoteIcon strokeWidth={2.2} />
      </Button>
      <span className={`px-0.5 font-semibold text-payout ${control.text}`}>
        <span className="sr-only">{t("payout")}</span>
        {amount}
      </span>
      <Button
        variant="ghost"
        size={arrow}
        label={t("downvote")}
        aria-pressed={vote === "down"}
        data-direction="down"
        disabled={pending}
        focusableWhenDisabled
        onClick={onDownvote}
      >
        <DownvoteIcon strokeWidth={2.2} />
      </Button>
    </div>
  );
}
