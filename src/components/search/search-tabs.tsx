"use client";

import { useTranslations } from "next-intl";

import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import { SEARCH_SORTS, SEARCH_TYPES, type SearchSort, type SearchType } from "@/domain/search/search";

/**
 * The result tabs above the search results (All, Posts, Snaps, Communities, People, Topics), in the
 * shared link tabs. The choice lives in the URL (`?type=posts`), so results can be shared and the
 * back button works; changing tab starts at page 1 and keeps the query. `type` is null while the
 * page does not know it yet.
 */
export function SearchTabs({ query, type }: { query: string; type: SearchType | null }) {
  const t = useTranslations("Search.tabs");
  const tabs = SEARCH_TYPES.map((value) => ({ value, href: routes.search(query, { type: value }), label: t(value) }));
  return <LinkTabs label={t("label")} tabs={tabs} current={type} overflow="scroll" />;
}

/** Relevant / Newest for the Posts and Snaps tabs (`?sort=newest`), in the small pills. */
export function SearchSortTabs({ query, type, sort }: { query: string; type: "posts" | "snaps"; sort: SearchSort }) {
  const t = useTranslations("Search.sorts");
  const tabs = SEARCH_SORTS.map((value) => ({ value, href: routes.search(query, { type, sort: value }), label: t(value) }));
  return <LinkTabs label={t("label")} tabs={tabs} current={sort} size="sm" />;
}
