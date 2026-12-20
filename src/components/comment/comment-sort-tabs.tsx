"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { COMMENT_SORTS, isCommentSort, type CommentSort } from "@/domain/comment/comment";

/**
 * Top / New / Old above a thread. The order lives in the URL (`?sort=new`, the default has no
 * parameter), so a shared link keeps it and the back button works. `sort` is null while unknown.
 */
export function CommentSortTabs({ sort }: { sort: CommentSort | null }) {
  const t = useTranslations("Comments");
  const router = useRouter();
  const pathname = usePathname();
  return (
    <Tabs
      value={sort}
      onValueChange={(value) => {
        if (!isCommentSort(value) || value === sort) return;
        const query = value === COMMENT_SORTS[0] ? "" : `?sort=${value}`;
        router.push(`${pathname}${query}`, { scroll: false });
      }}
    >
      <TabsList aria-label={t("sortLabel")}>
        {COMMENT_SORTS.map((value) => (
          <TabsTrigger key={value} value={value} size="sm">
            {t(`sorts.${value}`)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
