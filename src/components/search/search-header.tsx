import Form from "next/form";
import { useTranslations } from "next-intl";

import { SearchBox } from "@/components/ui/search-box";
import { routes } from "@/config/routes";
import { SEARCH_QUERY_MAX_LENGTH, type SearchType } from "@/domain/search/search";

import { SearchTabs } from "./search-tabs";

/**
 * The top of the search page: "Results for “…”" (the query as text) or "Search" as the h1, the
 * page's own search box pre-filled with the query (on phones the top bar has only a button), and
 * the result tabs once there is a query. `type` null: the tab is not known yet (none selected).
 */
export function SearchHeader({ query, type }: { query: string; type: SearchType | null }) {
  const t = useTranslations("Search");
  return (
    <div className="flex flex-col gap-3 px-3 pt-3 sm:px-0 sm:pt-0">
      <h1 className="text-[22px] leading-tight font-bold [overflow-wrap:anywhere] sm:text-[26px]">
        {query ? t("resultsFor", { query }) : t("title")}
      </h1>
      <Form action={routes.search()} role="search">
        <SearchBox name="q" defaultValue={query} maxLength={SEARCH_QUERY_MAX_LENGTH} label={t("box.label")} placeholder={t("box.placeholder")} />
      </Form>
      {query ? <SearchTabs query={query} type={type} /> : null}
    </div>
  );
}
