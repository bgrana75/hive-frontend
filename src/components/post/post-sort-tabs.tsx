"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routes } from "@/config/routes";
import { ALL_POSTS, feedTabsOf, isFeedTab, type FeedTab, type PostScope } from "@/domain/post/post";

/**
 * The tabs above a posts feed: Hot / New on every scope (home, a community, a topic), plus
 * Following and For you on home (`feedTabsOf`). The choice lives in the URL (`?sort=new`), so it can
 * be shared and the back button works. `sort` is null while the page does not know it yet (none
 * selected). Following and For you are shown logged out too; their panels then invite the user to
 * log in. The left navigation's "For you" links to the same tab.
 */
export function PostSortTabs({ sort, scope = ALL_POSTS }: { sort: FeedTab | null; scope?: PostScope }) {
  const t = useTranslations("Feed");
  const router = useRouter();
  return (
    <Tabs
      value={sort}
      onValueChange={(value) => {
        if (isFeedTab(scope, value) && value !== sort) router.push(routes.scopedFeed(scope, value), { scroll: false });
      }}
    >
      <TabsList aria-label={t("sortLabel")}>
        {feedTabsOf(scope).map((value) => (
          <TabsTrigger key={value} value={value}>
            {t(`sorts.${value}`)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
