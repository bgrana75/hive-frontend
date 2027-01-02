"use client";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { accountCommunitiesOf } from "@/domain/community/community";
import { communityDetailsFor } from "@/domain/community/community.actions";

import { AccountCommunities } from "./account-communities";
import { CommunityRowsSkeleton } from "./community-skeletons";

/**
 * A profile's Communities tab for an anonymous reader (docs/HAFSQL_NOTES.md §20): the subscriptions
 * read by the browser from public Hive API nodes (`readSubscriptions`), the titles and counts from
 * our mirror (`communityDetailsFor`, no chain read), joined by the same `accountCommunitiesOf` as the
 * server. Without the mirror's answer the rows show by name.
 */
export function BrowserAccountCommunities({ account }: { account: string }) {
  const read = useChainRead(account, async () => {
    const { readSubscriptions } = await import("@/client-chain/account-reads");
    const subscriptions = await readSubscriptions(account);
    const details = subscriptions.length === 0 ? null : await communityDetailsFor(subscriptions.map(({ community }) => community)).catch(() => null);
    return accountCommunitiesOf(subscriptions, details?.success ? (details.data ?? []) : []);
  });
  if (read.status === "loading" || read.status === "missing") return <CommunityRowsSkeleton />;
  if (read.status === "failed") return <ChainReadFailed retry={read.retry} />;
  return <AccountCommunities account={account} communities={read.value} />;
}
