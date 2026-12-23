"use client";

import { useLocale, useTranslations } from "next-intl";

import { ReactionList, ReactionRow } from "@/components/content/reaction-list";
import { DownvoteIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatPayout } from "@/domain/content/content";
import { FULL_WEIGHT, voteShareMilliHbd, type Voter, type VoterSort } from "@/domain/vote/vote";

export type VotersPanelProps = {
  /** The rows in order, the viewer's own vote first when present (`pinVoter`). */
  voters: readonly Voter[];
  /** The viewer's account, to mark their row; null when logged out. */
  viewer: string | null;
  /** Net rshares of all votes (the base of each share); null while unknown. */
  netRshares: number | null;
  /** The payout the badge shows (pending, or the total paid out), milli-HBD. */
  payoutMilliHbd: number;
  sort: VoterSort;
  onSortChange: (sort: VoterSort) => void;
  status: "loading" | "ready" | "error";
  /** More pages exist. */
  hasMore: boolean;
  loadingMore?: boolean;
  onMore: () => void;
  onRetry: () => void;
  /** "Now" for the relative times (the server's answer time). */
  reference: string;
};

const percentOf = (weight: number) => Math.round((Math.abs(weight) / FULL_WEIGHT) * 100);

/**
 * Who voted on an item (built, not yet approved): biggest or newest first, each row the voter, the
 * vote's weight (a downvote in red with its arrow), its share of the payout and when it was cast.
 * Over the shared `ReactionList` (states, scroll area, "Show more") and `ReactionRow`. The
 * badge's `useVoters` loads it, `VoteBadge` shows it in a `PopoverSheet`. Votes are financial and
 * public; likes are a separate list (`LikersPanel`).
 */
export function VotersPanel({
  voters,
  viewer,
  netRshares,
  payoutMilliHbd,
  sort,
  onSortChange,
  status,
  hasMore,
  loadingMore = false,
  onMore,
  onRetry,
  reference,
}: VotersPanelProps) {
  const t = useTranslations("Vote.voters");
  const locale = useLocale();
  return (
    <ReactionList
      header={
        <Tabs value={sort} onValueChange={(value) => onSortChange(value === "newest" ? "newest" : "value")}>
          <TabsList aria-label={t("sort")}>
            <TabsTrigger value="value" size="sm">
              {t("sortValue")}
            </TabsTrigger>
            <TabsTrigger value="newest" size="sm">
              {t("sortNewest")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      }
      status={status}
      empty={voters.length === 0}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onMore={onMore}
      onRetry={onRetry}
      listLabel={t("list")}
      emptyText={t("empty")}
      errorText={t("error")}
      scrollKey={sort}
      footer={<p className="text-xs text-muted-foreground">{t("shareHint")}</p>}
    >
      {voters.map((vote) => {
        const down = vote.weight < 0;
        const share = netRshares === null ? null : voteShareMilliHbd(vote.rshares, netRshares, payoutMilliHbd);
        // A share that rounds to nothing (a tiny vote) reads "< $0.001", never "$0.00".
        const tiny = share === 0 && vote.rshares !== 0;
        const amount = share === null ? null : formatPayout(BigInt(tiny ? 1 : Math.abs(share)), locale);
        return (
          <ReactionRow key={vote.voter.name} user={vote.voter} mine={vote.voter.name === viewer} date={vote.votedAt} reference={reference}>
            <span className={`flex items-center gap-0.5 text-sm tabular-nums ${down ? "text-destructive" : "text-muted-foreground"}`}>
              {down ? (
                <>
                  <DownvoteIcon aria-hidden className="size-3.5" />
                  <span className="sr-only">{t("downvote")}</span>
                </>
              ) : null}
              {t(down ? "weightDown" : "weightUp", { percent: percentOf(vote.weight) })}
            </span>
            {amount !== null ? (
              <span className={`w-16 text-right text-sm font-semibold tabular-nums ${down ? "text-destructive" : "text-payout"}`}>
                {t(tiny ? "shareTiny" : down && share !== 0 ? "shareDown" : "shareUp", { amount })}
              </span>
            ) : null}
          </ReactionRow>
        );
      })}
    </ReactionList>
  );
}
