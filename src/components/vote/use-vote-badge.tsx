"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { useVote, useVoteContext } from "@/components/content/posting-provider";
import { SITE } from "@/config/site";
import { formatPayout, type PayoutDisplay } from "@/domain/content/content";
import type { Session } from "@/domain/session/session";
import { DEFAULT_VOTE_PREFERENCES, estimateVoteMilliHbd, FULL_WEIGHT, manaPercent, percentToWeight } from "@/domain/vote/vote";

import { DownvoteExplainer, downvoteExplained } from "./downvote-explainer";
import type { VoteBadgeProps, VoteDirection } from "./vote-badge";
import { useVoters } from "./use-voters";
import { VotersPanel } from "./voters-panel";
import { VoteWeightPanel } from "./vote-weight-panel";

const weightToPercent = (weight: number) => Math.round((Math.abs(weight) / FULL_WEIGHT) * 100);
const formatHbd = (milliHbd: number) => formatPayout(BigInt(Math.round(Math.abs(milliHbd))), SITE.defaultLocale);

/** The first-downvote explanation, before the control opens or before a downvote chosen in it is sent. */
type Explaining = { then: "open" } | { then: "vote"; weight: number; session: Session };

/**
 * The live vote badge for one Hive comment, wired once. Every vote goes through the weight control
 * (owner, 2026-12-23): an arrow opens it on its direction, starting at the viewer's remembered weight
 * (or their current vote, with Remove); only its button votes. The weight used is remembered as the
 * next starting weight. The first downvote is explained before anything else. Logged out, the arrows
 * open login. Returns VoteBadge props; ActionBar renders them.
 */
export function useVoteBadge(target: { author: string; permlink: string }, payout: PayoutDisplay): Omit<VoteBadgeProps, "size"> {
  const requireLogin = useRequireLogin();
  const vote = useVote(target, payout.milliHbd);
  const { context, ensure, setPreferences } = useVoteContext();
  const preferences = context?.preferences ?? DEFAULT_VOTE_PREFERENCES;
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<VoteDirection>("up");
  const [draft, setDraft] = useState<{ up: number | null; down: number | null }>({ up: null, down: null });
  const [explain, setExplain] = useState<Explaining | null>(null);
  const [loading, setLoading] = useState(false);
  const sliderRef = useRef<HTMLInputElement>(null);
  const [votersOpen, setVotersOpen] = useState(false);
  const voters = useVoters(target, votersOpen);
  const session = useSession();
  const tv = useTranslations("Vote.voters");

  const show = (dir: VoteDirection) => {
    const current = vote.direction === dir ? weightToPercent(vote.weight) : null;
    setDirection(dir);
    setDraft({ up: null, down: null, [dir]: current });
    setOpen(true);
    if (!context) {
      setLoading(true);
      void ensure()
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }
  };
  const arrow = (dir: VoteDirection) =>
    requireLogin("vote", () => (dir === "down" && !downvoteExplained() ? setExplain({ then: "open" }) : show(dir)));

  const send = (weight: number, session: Session) => {
    setOpen(false);
    if (weight < 0 && !downvoteExplained()) return setExplain({ then: "vote", weight, session });
    void vote.vote(weight, session);
  };

  const percent = draft[direction] ?? (direction === "up" ? preferences.upPercent : preferences.downPercent);
  const weight = percentToWeight(percent, direction);
  const power = context?.power ?? null;
  const estimate = power ? formatHbd(estimateVoteMilliHbd(power, weight)) : null;
  const mana = power ? (direction === "up" ? manaPercent(power.upMana, power.upMax) : manaPercent(power.downMana, power.downMax)) : null;

  // The count in the list's title and the button's name: the list's own count once loaded, else the live one.
  const count = voters.summary?.total ?? vote.count;
  return {
    amount: vote.amount,
    count: vote.count,
    paidOut: payout.paidOut,
    vote: vote.direction,
    votePercent: vote.direction ? weightToPercent(vote.weight) : null,
    estimated: vote.estimated,
    pending: vote.pending,
    onUpvote: arrow("up"),
    onDownvote: arrow("down"),
    onIntent: context ? undefined : () => void ensure().catch(() => undefined),
    votersOpen,
    onVotersOpenChange: setVotersOpen,
    votersTitle:
      count !== null
        ? tv(payout.paidOut ? "titlePaidCount" : "titleCount", { count, amount: vote.amount })
        : tv(payout.paidOut ? "titlePaid" : "title", { amount: vote.amount }),
    votersLabel:
      vote.count !== null
        ? tv(payout.paidOut ? "openPaidCount" : "openCount", { count: vote.count, amount: vote.amount })
        : tv(payout.paidOut ? "openPaid" : "open", { amount: vote.amount }),
    votersPanel: (
      <VotersPanel
        voters={voters.voters}
        viewer={session?.account ?? null}
        netRshares={voters.summary?.netRshares ?? null}
        payoutMilliHbd={payout.milliHbd}
        sort={voters.sort}
        onSortChange={voters.setSort}
        status={voters.status}
        hasMore={voters.hasMore}
        loadingMore={voters.loadingMore}
        onMore={voters.more}
        onRetry={voters.retry}
        reference={voters.reference}
      />
    ),
    weightOpen: open,
    onWeightOpenChange: setOpen,
    weightFocus: sliderRef,
    weightPanel: (
      <VoteWeightPanel
        direction={direction}
        onDirectionChange={setDirection}
        percent={percent}
        onPercentChange={(value) => setDraft((current) => ({ ...current, [direction]: value }))}
        estimate={estimate}
        manaPercent={mana}
        loading={loading}
        currentPercent={vote.direction === direction ? weightToPercent(vote.weight) : null}
        pending={vote.pending}
        sliderRef={sliderRef}
        onVote={requireLogin("vote", (session) => {
          setPreferences(direction === "up" ? { ...preferences, upPercent: percent } : { ...preferences, downPercent: percent });
          send(weight, session);
        })}
        onRemove={requireLogin("vote", (session) => send(0, session))}
      />
    ),
    children: (
      <DownvoteExplainer
        open={explain !== null}
        action={explain?.then === "vote" ? "downvote" : "continue"}
        onOpenChange={(next) => (next ? undefined : setExplain(null))}
        onConfirm={() => {
          if (explain?.then === "vote") void vote.vote(explain.weight, explain.session);
          else show("down");
          setExplain(null);
        }}
      />
    ),
  };
}
