"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { DownvoteIcon, UpvoteIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { VoteWeightPicker } from "./vote-weight-picker";

export type VoteWeightPanelProps = {
  direction: "up" | "down";
  onDirectionChange: (direction: "up" | "down") => void;
  /** 1–100. */
  percent: number;
  onPercentChange: (percent: number) => void;
  /** The estimated value of this vote, formatted ("$0.42"); null while loading or unknown. */
  estimate: string | null;
  /** Mana in percent for the chosen direction; null while loading or unknown. */
  manaPercent: number | null;
  loading?: boolean;
  /** The viewer's current vote in this direction, in percent (null: none): offers Remove. */
  currentPercent: number | null;
  onVote: () => void;
  onRemove: () => void;
  pending?: boolean;
  /** The slider's thumb, focused when the control opens. */
  sliderRef?: Ref<HTMLInputElement>;
};

/**
 * The vote weight control (approved, owner 2026-12-23: it opens for every vote): direction
 * (upvote / downvote, each starting at its remembered weight), a slider with presets, the
 * estimated value of the vote in HBD, and the one button that votes; with a vote in this
 * direction, "Remove vote" too. Presentational; `useVoteBadge` owns the state and `VoteBadge`
 * shows it (`PopoverSheet`). Keyboard: tabs, slider arrows, presets, Enter on the button.
 */
export function VoteWeightPanel({
  direction,
  onDirectionChange,
  percent,
  onPercentChange,
  estimate,
  manaPercent,
  loading = false,
  currentPercent,
  onVote,
  onRemove,
  pending = false,
  sliderRef,
}: VoteWeightPanelProps) {
  const t = useTranslations("Vote.weight");
  const sameAsCurrent = currentPercent === percent;
  return (
    <div className="flex flex-col gap-3" data-slot="vote-weight-panel">
      <Tabs value={direction} onValueChange={(value) => onDirectionChange(value === "down" ? "down" : "up")}>
        <TabsList aria-label={t("direction")}>
          <TabsTrigger value="up" size="sm">
            <UpvoteIcon aria-hidden />
            {t("up")}
          </TabsTrigger>
          <TabsTrigger value="down" size="sm">
            <DownvoteIcon aria-hidden />
            {t("down")}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tabular-nums" aria-hidden>
          {t("percent", { percent })}
        </span>
        <span className="text-sm text-payout tabular-nums" aria-live="polite">
          {loading ? t("estimating") : estimate ? t(direction === "up" ? "estimateUp" : "estimateDown", { amount: estimate }) : t("noEstimate")}
        </span>
      </div>
      <VoteWeightPicker value={percent} onChange={onPercentChange} label={t("slider")} sliderRef={sliderRef} />
      {manaPercent !== null ? (
        <p className="text-xs text-muted-foreground">{t(direction === "up" ? "manaUp" : "manaDown", { percent: manaPercent })}</p>
      ) : null}
      {currentPercent !== null ? (
        <p className="text-sm">{t(direction === "up" ? "currentUp" : "currentDown", { percent: currentPercent })}</p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {currentPercent !== null ? (
          <Button variant="secondary" size="md" className="max-sm:flex-1" onClick={onRemove} disabled={pending}>
            {t("remove")}
          </Button>
        ) : null}
        <Button variant="primary" size="md" className="max-sm:flex-1" onClick={onVote} loading={pending} disabled={sameAsCurrent}>
          {t(direction === "up" ? "submitUp" : "submitDown", { percent })}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("remembered")}</p>
    </div>
  );
}
