"use client";

import { useTranslations } from "next-intl";

import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import { NOTIFICATION_FILTERS, type NotificationFilter } from "@/domain/notification/notification";

/**
 * The filter tabs above the notifications list (All, Replies, Mentions, Likes, Follows, Votes,
 * Wallet), in the URL (`?filter=votes`) so the back button and links work, as the feed tabs are.
 * `filter` is null (none selected) while the page does not know it yet; `onChange` replaces
 * navigation (the /dev/ui demo).
 */
export function NotificationFilterTabs({ filter, onChange }: { filter: NotificationFilter | null; onChange?: (filter: NotificationFilter) => void }) {
  const t = useTranslations("Notifications.filters");
  const tabs = NOTIFICATION_FILTERS.map((value) => ({ value, href: routes.alerts(value), label: t(value) }));
  return <LinkTabs label={t("label")} tabs={tabs} current={filter} size="sm" onSelect={onChange} />;
}
