"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routes } from "@/config/routes";
import { ALL_POSTS, isPostSort, POST_SORTS, type PostScope, type PostSort } from "@/domain/post/post";

/**
 * Hot / New above a posts feed (home, a community, a topic). The order lives in the URL
 * (`?sort=new`), so it can be shared and the back button works. `sort` is null while the page does
 * not know it yet (none selected).
 *
 * "Best / For you" is not offered: it needs login and the recommender. A tab that opens an empty
 * "coming soon" panel on the home page would look broken; "For you" lives in the left navigation
 * instead, where its coming-soon page says what it needs.
 */
export function PostSortTabs({ sort, scope = ALL_POSTS }: { sort: PostSort | null; scope?: PostScope }) {
  const t = useTranslations("Feed");
  const router = useRouter();
  return (
    <Tabs
      value={sort}
      onValueChange={(value) => {
        if (isPostSort(value) && value !== sort) router.push(routes.scopedFeed(scope, value), { scroll: false });
      }}
    >
      <TabsList aria-label={t("sortLabel")}>
        {POST_SORTS.map((value) => (
          <TabsTrigger key={value} value={value}>
            {t(`sorts.${value}`)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
