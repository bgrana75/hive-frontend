"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routes } from "@/config/routes";
import { SEARCH_SORTS, SEARCH_TYPES, type SearchSort, type SearchType } from "@/domain/search/search";

/**
 * The result tabs above the search results (All, Posts, Snaps, Communities, People, Topics), in the
 * shared pill tabs. The choice lives in the URL (`?type=posts`), so results can be shared and the
 * back button works; changing tab starts at page 1 and keeps the query. `type` is null while the
 * page does not know it yet.
 */
export function SearchTabs({ query, type }: { query: string; type: SearchType | null }) {
  const t = useTranslations("Search.tabs");
  const router = useRouter();
  return (
    <Tabs
      value={type}
      onValueChange={(value) => {
        const next = SEARCH_TYPES.find((candidate) => candidate === value);
        if (next && next !== type) router.push(routes.search(query, { type: next }), { scroll: false });
      }}
    >
      <TabsList aria-label={t("label")} overflow="scroll">
        {SEARCH_TYPES.map((value) => (
          <TabsTrigger key={value} value={value}>
            {t(value)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Relevant / Newest for the Posts and Snaps tabs (`?sort=newest`), in the small pills. */
export function SearchSortTabs({ query, type, sort }: { query: string; type: "posts" | "snaps"; sort: SearchSort }) {
  const t = useTranslations("Search.sorts");
  const router = useRouter();
  return (
    <Tabs
      value={sort}
      onValueChange={(value) => {
        const next = SEARCH_SORTS.find((candidate) => candidate === value);
        if (next && next !== sort) router.push(routes.search(query, { type, sort: next }), { scroll: false });
      }}
    >
      <TabsList aria-label={t("label")}>
        {SEARCH_SORTS.map((value) => (
          <TabsTrigger key={value} value={value} size="sm">
            {t(value)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
