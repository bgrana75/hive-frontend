"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routes } from "@/config/routes";
import { isNotificationFilter, NOTIFICATION_FILTERS, type NotificationFilter } from "@/domain/notification/notification";

/**
 * The filter tabs above the notifications list (All, Replies, Mentions, Likes, Follows, Votes,
 * Wallet), in the URL (`?filter=votes`) so the back button and links work, as the feed tabs are.
 * `filter` is null (none selected) while the page does not know it yet; `onChange` replaces
 * navigation (the /dev/ui demo).
 */
export function NotificationFilterTabs({ filter, onChange }: { filter: NotificationFilter | null; onChange?: (filter: NotificationFilter) => void }) {
  const t = useTranslations("Notifications.filters");
  const router = useRouter();
  return (
    <Tabs
      value={filter}
      onValueChange={(value) => {
        if (!isNotificationFilter(value) || value === filter) return;
        if (onChange) onChange(value);
        else router.push(routes.alerts(value), { scroll: false });
      }}
    >
      <TabsList aria-label={t("label")}>
        {NOTIFICATION_FILTERS.map((value) => (
          <TabsTrigger key={value} value={value} size="sm">
            {t(value)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
