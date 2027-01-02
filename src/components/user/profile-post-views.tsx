"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";

import { PostFeed } from "@/components/post/post-feed";
import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import type { PostFeedPage } from "@/domain/post/post";
import { loadMoreBlogPosts } from "@/domain/post/post.actions";
import { parseProfilePostView, PROFILE_POST_VIEWS, type ProfilePostView } from "@/domain/user/profile-tabs";

/**
 * A profile tab's own choices (the Posts tab's view, …): one compact row of small pills directly
 * above the list, so they read as secondary to the profile's tabs in the card above. Every profile
 * tab with choices of its own puts them here.
 */
export function ProfileTabControls({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 sm:px-0">{children}</div>;
}

/**
 * The Posts tab's view choice (built, not yet approved): the account's own posts, or its blog, posts
 * and reblogs, as Hive front-ends show a profile (`routes.userPosts`, `?view=blog`). Small link tabs
 * in `ProfileTabControls`. The current view is read from the address, so a press moves the selection
 * at once while the list below (a QueryBoundary on `view`) shows its skeleton; in the prerendered
 * shell none is selected yet.
 */
export function ProfilePostViewTabs({ account }: { account: string }) {
  return (
    <Suspense fallback={<PostViewTabs account={account} view={null} />}>
      <PostViewTabsFromUrl account={account} />
    </Suspense>
  );
}

function PostViewTabsFromUrl({ account }: { account: string }) {
  return <PostViewTabs account={account} view={parseProfilePostView(useSearchParams().get("view"))} />;
}

function PostViewTabs({ account, view }: { account: string; view: ProfilePostView | null }) {
  const t = useTranslations("Profile.postViews");
  const tabs = PROFILE_POST_VIEWS.map((value) => ({ value, href: routes.userPosts(account, value), label: t(value) }));
  return <LinkTabs label={t("label")} tabs={tabs} current={view} size="sm" />;
}

/**
 * A profile's Blog view: its posts and the posts it reblogged (each with "Reblogged by @account"),
 * newest first, Load more for the same account, its empty state. Authors are shown on every card:
 * the list mixes the owner's posts with other people's.
 */
export function ProfileBlogPosts({ account, initialPage }: { account: string; initialPage: PostFeedPage }) {
  const t = useTranslations("Profile.blog");
  return (
    <PostFeed
      sort="new"
      initialPage={initialPage}
      source={{ key: `blog:${account}`, load: (cursor) => loadMoreBlogPosts(account, cursor), feed: "profile" }}
      empty={{ title: t("empty.title"), description: t("empty.description", { name: account }) }}
    />
  );
}
