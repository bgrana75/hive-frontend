"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routes } from "@/config/routes";
import { isNewUsersWindow, NEW_USERS_WINDOWS, type NewUsersWindow } from "@/domain/feed/new-users";
import { loadMoreNewUsersPosts } from "@/domain/feed/new-users.actions";
import type { PostFeedPage } from "@/domain/post/post";

import { PostFeed } from "./post-feed";

/** The New users tab's account-age choice (month, 3 months, 6 months), in the URL (`routes.newUsersFeed`). */
export function NewUsersWindowTabs({ window }: { window: NewUsersWindow }) {
  const t = useTranslations("Feed.newUsers");
  const router = useRouter();
  return (
    <Tabs
      value={window}
      onValueChange={(value) => {
        if (isNewUsersWindow(value) && value !== window) router.push(routes.newUsersFeed(value), { scroll: false });
      }}
    >
      <TabsList aria-label={t("windowLabel")}>
        {NEW_USERS_WINDOWS.map((value) => (
          <TabsTrigger key={value} value={value}>
            {t(`windows.${value}`)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** The New users feed: the normal cards (each with its "New" badge), newest first, Load more for the same window, its empty state. */
export function NewUsersPosts({ window, initialPage }: { window: NewUsersWindow; initialPage: PostFeedPage }) {
  const t = useTranslations("Feed.newUsers");
  return (
    <PostFeed
      sort="new-users"
      initialPage={initialPage}
      source={{ key: `new-users:${window}`, load: (cursor) => loadMoreNewUsersPosts(window, cursor) }}
      empty={{ title: t("empty.title"), description: t("empty.description") }}
    />
  );
}
