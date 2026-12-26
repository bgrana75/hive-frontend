"use client";

import { useTranslations } from "next-intl";

import type { NewUsersWindow } from "@/domain/feed/new-users";
import { loadMoreNewUsersPosts } from "@/domain/feed/new-users.actions";
import type { PostFeedPage } from "@/domain/post/post";

import { PostFeed } from "./post-feed";

/** The New users feed: the normal cards (each with its "New" badge), newest first, Load more for the same window, its empty state. */
export function NewUsersPosts({ window, initialPage }: { window: NewUsersWindow; initialPage: PostFeedPage }) {
  const t = useTranslations("Feed.newUsers");
  return (
    <PostFeed
      sort="new-users"
      initialPage={initialPage}
      source={{ key: `new-users:${window}`, load: (cursor) => loadMoreNewUsersPosts(window, cursor) }}
      empty={{ title: t("empty.title"), description: t("empty.description") }}
      fresh={{ kind: "new-users", window }}
    />
  );
}
