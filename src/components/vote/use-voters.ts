"use client";

import { useReactionPages } from "@/components/content/use-reaction-pages";
import { pinVoter, type Voter, type VoterSort, type VotersSummary } from "@/domain/vote/vote";
import { loadVoters } from "@/domain/vote/vote.actions";

/**
 * The voters list of one item, loaded only while it is open: the first page with the count and the
 * viewer's own vote (pinned first), then "Show more" pages; switching the sort starts over.
 */
export function useVoters(target: { author: string; permlink: string }, open: boolean) {
  const { author, permlink } = target;
  const pages = useReactionPages<Voter, VoterSort, { summary: VotersSummary | null; mine: Voter | null }>(open, "value", async (sort, cursor) => {
    const result = await loadVoters({ author, permlink, sort, cursor });
    if (!result.success) return null;
    const { voters, next, summary, mine, asOf } = result.data;
    return { items: voters, next, asOf, extra: cursor === null ? { summary, mine } : null };
  });
  return { ...pages, voters: pinVoter(pages.items, pages.extra?.mine ?? null), summary: pages.extra?.summary ?? null };
}
