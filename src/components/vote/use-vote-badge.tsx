"use client";

import { useState } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { useVote, useVoteContext } from "@/components/content/posting-provider";
import { SITE } from "@/config/site";
import { formatPayout, type PayoutDisplay } from "@/domain/content/content";
import type { Session } from "@/domain/session/session";
import { DEFAULT_VOTE_PREFERENCES, estimateVoteMilliHbd, FULL_WEIGHT, manaPercent, percentToWeight } from "@/domain/vote/vote";

import { DownvoteExplainer, downvoteExplained } from "./downvote-explainer";
import type { VoteBadgeProps } from "./vote-badge";
import { VoteWeightPanel } from "./vote-weight-panel";

const weightToPercent = (weight: number) => Math.round((Math.abs(weight) / FULL_WEIGHT) * 100);
const formatHbd = (milliHbd: number) => formatPayout(BigInt(Math.round(Math.abs(milliHbd))), SITE.defaultLocale);

/**
 * The live vote badge for one Hive comment, wired once: the viewer's vote, the payout with the
 * estimate of their own vote, one-click votes with their remembered weight (again removes it), the
 * weight control (approved, owner 2026-12-23) and the first-downvote explanation. Logged out, the
 * arrows and the weight control open login. Returns VoteBadge props; ActionBar renders them.
 */
export function useVoteBadge(target: { author: string; permlink: string }, payout: PayoutDisplay): Omit<VoteBadgeProps, "size"> {
  const requireLogin = useRequireLogin();
  const vote = useVote(target, payout.milliHbd);
  const { context, ensure, setPreferences } = useVoteContext();
  const preferences = context?.preferences ?? DEFAULT_VOTE_PREFERENCES;
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<"up" | "down">("up");
  const [draft, setDraft] = useState<{ up: number | null; down: number | null }>({ up: null, down: null });
  const [explain, setExplain] = useState<{ weight: number; session: Session } | null>(null);
  const [loading, setLoading] = useState(false);

  const send = (weight: number, session: Session) => {
    if (weight < 0 && !downvoteExplained()) {
      setExplain({ weight, session });
      return;
    }
    void vote.vote(weight, session);
  };

  const preferredPercent = (dir: "up" | "down") => (dir === "up" ? preferences.upPercent : preferences.downPercent);
  const click = (dir: "up" | "down") => (session: Session) => {
    if (vote.direction === dir) return send(0, session);
    void ensure().then((loaded) => send(percentToWeight(dir === "up" ? loaded.preferences.upPercent : loaded.preferences.downPercent, dir), session));
  };

  const percent = draft[direction] ?? preferredPercent(direction);
  const weight = percentToWeight(percent, direction);
  const power = context?.power ?? null;
  const estimate = power ? formatHbd(estimateVoteMilliHbd(power, weight)) : null;
  const mana = power ? (direction === "up" ? manaPercent(power.upMana, power.upMax) : manaPercent(power.downMana, power.downMax)) : null;
  const currentPercent = vote.direction === direction ? weightToPercent(vote.weight) : null;

  const openWeight = requireLogin("vote", () => {
    setDirection(vote.direction ?? "up");
    setDraft({ up: null, down: null });
    setOpen(true);
    if (!context) {
      setLoading(true);
      void ensure().finally(() => setLoading(false));
    }
  });

  return {
    amount: vote.amount,
    paidOut: payout.paidOut,
    vote: vote.direction,
    votePercent: vote.direction ? weightToPercent(vote.weight) : null,
    estimated: vote.estimated,
    pending: vote.pending,
    onUpvote: requireLogin("vote", click("up")),
    onDownvote: requireLogin("vote", click("down")),
    onIntent: context ? undefined : () => void ensure().catch(() => undefined),
    weightOpen: open,
    onWeightOpenChange: (next) => (next ? openWeight() : setOpen(false)),
    weightPanel: (
      <VoteWeightPanel
        direction={direction}
        onDirectionChange={setDirection}
        percent={percent}
        onPercentChange={(value) => setDraft((current) => ({ ...current, [direction]: value }))}
        estimate={estimate}
        manaPercent={mana}
        loading={loading}
        currentPercent={currentPercent}
        pending={vote.pending}
        onVote={requireLogin("vote", (session) => {
          setPreferences(direction === "up" ? { ...preferences, upPercent: percent } : { ...preferences, downPercent: percent });
          setOpen(false);
          send(weight, session);
        })}
        onRemove={requireLogin("vote", (session) => {
          setOpen(false);
          send(0, session);
        })}
      />
    ),
    children: (
      <DownvoteExplainer
        open={explain !== null}
        onOpenChange={(next) => (next ? undefined : setExplain(null))}
        onConfirm={() => {
          if (explain) void vote.vote(explain.weight, explain.session);
          setExplain(null);
        }}
      />
    ),
  };
}
