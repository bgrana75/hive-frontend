"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { PostFeed } from "@/components/post/post-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { MissingNotice } from "@/components/shell/missing-notice";
import { routeTargetOf } from "@/domain/existence/existence";
import { withoutLocale } from "@/i18n/locales";

import { BrowserProfileHeaderView, useBrowserProfile } from "./browser-profile-header";
import { ProfileCard, ProfileHeaderContentSkeleton } from "./profile-header";
import { ProfileMissingBoundary } from "./profile-missing-boundary";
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
  if (account === null) return <MissingNotice kind="account" setsTitle />;
  if (account === undefined) return <AccountPageSkeleton />;
  return (
    <ProfileMissingBoundary>
      <BrowserAccount account={account} />
    </ProfileMissingBoundary>
  );
}

/** The card and the list while the address is not read yet. */
function AccountPageSkeleton() {
  return (
    <>
      <ProfileCard tabs={<ProfileTabsSkeleton />}>
        <ProfileHeaderContentSkeleton />
      </ProfileCard>
      <PostFeedSkeleton />
    </>
  );
}

/** The account's page once its name is known (no such account: the boundary shows the one not-found notice). */
function BrowserAccount({ account }: { account: string }) {
  const profile = useBrowserProfile(account);
  return (
    <>
      <ProfileCard tabs={<ProfileTabs account={account} />}>
        <BrowserProfileHeaderView profile={profile} setsTitle />
      </ProfileCard>
      {profile.status === "found" ? <BrowserAccountPosts account={account} /> : profile.status === "loading" ? <PostFeedSkeleton /> : null}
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
