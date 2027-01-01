"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { PostFeed } from "@/components/post/post-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { NotBuiltNotice } from "@/components/shell/not-built-notice";
import { routeTargetOf } from "@/domain/existence/existence";
import { withoutLocale } from "@/i18n/locales";

import { BrowserProfileHeader } from "./browser-profile-header";
import { ProfileCard, ProfileHeaderContentSkeleton } from "./profile-header";
import { ProfileTabs, ProfileTabsSkeleton } from "./profile-tabs";

/**
 * The profile shell route's page (docs/HAFSQL_NOTES.md §20): the account in the address bar, its
 * header and its posts read by the reader's browser from public Hive API nodes, in the profile's
 * own card, tabs and feed. The prerendered shell shows the same card and list skeletons.
 */
export function BrowserAccountPage() {
  const [account, setAccount] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const target = routeTargetOf(withoutLocale(window.location.pathname));
    // Read once, after hydration: the prerendered shell knows no address.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAccount(target?.kind === "account" ? target.name : null);
  }, []);
  if (account === null) return <NotBuiltNotice feature="userNotFound" />;
  return (
    <>
      <ProfileCard tabs={account ? <ProfileTabs account={account} /> : <ProfileTabsSkeleton />}>
        {account ? <BrowserProfileHeader account={account} setsTitle /> : <ProfileHeaderContentSkeleton />}
      </ProfileCard>
      {account ? <BrowserAccountPosts account={account} /> : <PostFeedSkeleton />}
    </>
  );
}

/** The account's posts, newest first, read in the browser; Load more reads on from the last one. */
function BrowserAccountPosts({ account }: { account: string }) {
  const t = useTranslations("Feed");
  const first = useChainRead(account, async () => {
    const { readAccountPosts } = await import("@/client-chain/reads");
    return readAccountPosts(account, null);
  });
  if (first.status === "loading") return <PostFeedSkeleton />;
  if (first.status === "failed") return <ChainReadFailed retry={first.retry} />;
  if (first.status === "missing") return null;
  return (
    <PostFeed
      sort="new"
      scope={{ kind: "author", name: account }}
      initialPage={first.value}
      source={{
        key: `browser-posts:${account}`,
        load: async (cursor) => {
          const { readAccountPosts } = await import("@/client-chain/reads");
          return readAccountPosts(account, cursor).then(
            (data) => ({ success: true, data }),
            () => ({ success: false, error: t("loadMoreError") }),
          );
        },
      }}
    />
  );
}
