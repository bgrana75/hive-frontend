"use client";

import { useTranslations } from "next-intl";

import { PostFeed } from "@/components/post/post-feed";
import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import type { PostFeedPage } from "@/domain/post/post";
import { loadMoreBlogPosts } from "@/domain/post/post.actions";
import { PROFILE_POST_VIEWS, type ProfilePostView } from "@/domain/user/profile-tabs";

/**
 * The Posts tab's view choice (built, not yet approved): the account's posts, or its blog, posts and
 * reblogs, as Hive front-ends show a profile (`routes.userPosts`, `?view=blog`). The same link tabs
 * as the New users windows.
 */
export function ProfilePostViewTabs({ account, view }: { account: string; view: ProfilePostView }) {
  const t = useTranslations("Profile.postViews");
  const tabs = PROFILE_POST_VIEWS.map((value) => ({ value, href: routes.userPosts(account, value), label: t(value) }));
  return <LinkTabs label={t("label")} tabs={tabs} current={view} />;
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
      source={{ key: `blog:${account}`, load: (cursor) => loadMoreBlogPosts(account, cursor) }}
      empty={{ title: t("empty.title"), description: t("empty.description", { name: account }) }}
    />
  );
}
