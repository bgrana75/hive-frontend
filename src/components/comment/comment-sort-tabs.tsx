"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { LinkTabs } from "@/components/ui/nav";
import { COMMENT_SORTS, type CommentSort } from "@/domain/comment/comment";

/**
 * Top / New / Old above a thread. The order lives in the URL (`?sort=new`, the default has no
 * parameter), so a shared link keeps it and the back button works; the tabs are links. `sort` is
 * null while unknown.
 */
export function CommentSortTabs({ sort }: { sort: CommentSort | null }) {
  const t = useTranslations("Comments");
  const pathname = usePathname();
  const tabs = COMMENT_SORTS.map((value) => ({ value, href: value === COMMENT_SORTS[0] ? pathname : `${pathname}?sort=${value}`, label: t(`sorts.${value}`) }));
  return <LinkTabs label={t("sortLabel")} tabs={tabs} current={sort} size="sm" />;
}
