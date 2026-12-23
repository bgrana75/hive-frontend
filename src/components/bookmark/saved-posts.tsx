"use client";

import { useTranslations } from "next-intl";

import { PostFeed } from "@/components/post/post-feed";
import { loadMoreSavedPosts } from "@/domain/bookmark/bookmark.actions";
import type { PostFeedPage } from "@/domain/post/post";

/**
 * The Saved page's list: the viewer's saved posts, newest save first, in the normal cards (their
 * Save button already pressed, so a post can be unsaved in place), with Load more and an empty state.
 */
export function SavedPosts({ initialPage }: { initialPage: PostFeedPage }) {
  const t = useTranslations("Saved");
  return (
    <PostFeed
      // Saves are listed newest first; the tab only names the order, Load more is the Saved action.
      sort="new"
      initialPage={initialPage}
      source={{ key: "saved", load: loadMoreSavedPosts, personal: true }}
      empty={{ title: t("empty.title"), description: t("empty.description") }}
    />
  );
}
