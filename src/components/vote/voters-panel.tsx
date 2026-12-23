"use client";

import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { DownvoteIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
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
 * The list scrolls inside a fixed height; "Show more" loads the next page. Presentational; the
 * badge's `useVoters` loads it, `VoteBadge` shows it in a `PopoverSheet`. Votes are financial and
 * public; likes are a separate list.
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
    <div className="flex min-w-0 flex-col gap-3" data-slot="voters-panel">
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
      {status === "error" ? (
        <ErrorState
          title={t("error")}
          action={
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {t("retry")}
            </Button>
          }
        />
      ) : status === "loading" ? (
        <div className="flex flex-col gap-2" aria-busy aria-label={t("loading")}>
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-8 w-full" />
          ))}
        </div>
      ) : voters.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div key={sort} className="-mx-1 max-h-80 overflow-y-auto px-1 max-sm:max-h-[50dvh]">
          <ul aria-label={t("list")} className="flex flex-col">
            {voters.map((vote) => {
              const down = vote.weight < 0;
              const share = netRshares === null ? null : voteShareMilliHbd(vote.rshares, netRshares, payoutMilliHbd);
              // A share that rounds to nothing (a tiny vote) reads "< $0.001", never "$0.00".
              const tiny = share === 0 && vote.rshares !== 0;
              const amount = share === null ? null : formatPayout(BigInt(tiny ? 1 : Math.abs(share)), locale);
              return (
                <li key={vote.voter.name} className="flex items-center gap-2.5 border-b border-border py-2 last:border-b-0" data-voter={vote.voter.name}>
                  <UserAvatar user={vote.voter} size="xs" decorative />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">
                      <UserLink user={vote.voter} />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {vote.voter.name === viewer ? <span className="font-semibold text-foreground">{t("you")} </span> : null}
                      <RelativeTime date={vote.votedAt} reference={reference} />
                    </span>
                  </div>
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
                </li>
              );
            })}
          </ul>
          {hasMore ? (
            <div className="flex justify-center pt-2">
              <Button variant="secondary" size="sm" onClick={onMore} loading={loadingMore}>
                {t("more")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t("shareHint")}</p>
    </div>
  );
}
