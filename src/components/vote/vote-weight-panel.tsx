"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { DownvoteIcon, UpvoteIcon } from "@/components/ui/icons";
import { PopoverTitle } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VOTE_PRESETS } from "@/domain/vote/vote";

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
};

/**
 * The vote weight control (approved, owner 2026-12-23): direction (upvote / downvote, each with
 * its own remembered weight), a slider with presets, and the estimated value of the vote in HBD.
 * Presentational; `useVoteBadge` owns the state. Keyboard: tabs, slider arrows, preset buttons.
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
}: VoteWeightPanelProps) {
  const t = useTranslations("Vote.weight");
  const sameAsCurrent = currentPercent === percent;
  return (
    <div className="flex flex-col gap-3" data-slot="vote-weight-panel">
      <PopoverTitle>{t("title")}</PopoverTitle>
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
      <Slider
        value={percent}
        onValueChange={onPercentChange}
        min={1}
        max={100}
        label={t("slider")}
        valueText={(value) => t("percent", { percent: value })}
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("presets")}>
        {VOTE_PRESETS.map((preset) => (
          <Button key={preset} variant="secondary" size="sm" aria-pressed={percent === preset} onClick={() => onPercentChange(preset)}>
            {t("percent", { percent: preset })}
          </Button>
        ))}
      </div>
      {manaPercent !== null ? (
        <p className="text-xs text-muted-foreground">{t(direction === "up" ? "manaUp" : "manaDown", { percent: manaPercent })}</p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {currentPercent !== null ? (
          <Button variant="ghost" size="sm" onClick={onRemove} disabled={pending}>
            {t("remove")}
          </Button>
        ) : null}
        <Button variant="primary" size="sm" onClick={onVote} loading={pending} disabled={sameAsCurrent}>
          {t(direction === "up" ? "submitUp" : "submitDown", { percent })}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("remembered")}</p>
    </div>
  );
}
