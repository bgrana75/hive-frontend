"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useUnreadNotifications } from "@/components/content/posting-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { AlertsIcon, MarkReadIcon, WarningIcon } from "@/components/ui/icons";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { SITE } from "@/config/site";
import { formatPayout } from "@/domain/content/content";
import { isUnread, VOTE_MIN_USD, type NotificationFilter, type NotificationPage } from "@/domain/notification/notification";
import { loadMoreNotifications, markNotificationsRead } from "@/domain/notification/notification.actions";

import { NotificationRow, NotificationRowSkeleton } from "./notification-row";

export interface NotificationListActions {
  loadMore: typeof loadMoreNotifications;
  markRead: typeof markNotificationsRead;
}

const SERVER_ACTIONS: NotificationListActions = { loadMore: loadMoreNotifications, markRead: markNotificationsRead };

/**
 * The notifications list for one filter: rows newest first, Load more through the cursor, the
 * unread marks of the moment the page opened. Opening "All" marks everything shown as read (the
 * marks stay until the page is left, so the user still sees what is new) and clears the badge;
 * "Mark all as read" does it for every filter at once. When a Hive source could not be read the
 * list shows what it has (our likes) and a notice. `actions` replaces the Server Actions on /dev/ui.
 */
export function NotificationList({
  filter,
  initialPage,
  actions = SERVER_ACTIONS,
}: {
  filter: NotificationFilter;
  initialPage: NotificationPage;
  actions?: NotificationListActions;
}) {
  const t = useTranslations("Notifications");
  const unreadBadge = useUnreadNotifications();
  const [pages, setPages] = useState([initialPage]);
  const [loading, setLoading] = useState(false);
  const [allRead, setAllRead] = useState(false);
  const marked = useRef(false);
  const { lastReadAt, asOf } = initialPage;
  const items = pages.flatMap((page, index) => page.items.map((item) => ({ item, key: `${index}:${item.key}` })));
  const nextCursor = pages[pages.length - 1].nextCursor;
  const anyUnread = !allRead && items.some(({ item }) => isUnread(item.createdAt, lastReadAt));

  const { markRead } = actions;
  const { clear } = unreadBadge;
  const newest = initialPage.items[0]?.createdAt;
  useEffect(() => {
    // Opening "All" reads everything up to the newest row shown (never further: a newer one stays unread).
    if (marked.current || filter !== "all" || !newest || !isUnread(newest, lastReadAt)) return;
    marked.current = true;
    void markRead(newest).then((result) => {
      if (result.success) clear();
    });
  }, [filter, newest, lastReadAt, markRead, clear]);

  const markAll = async () => {
    setAllRead(true);
    const result = await actions.markRead();
    if (result.success) clear();
    else setAllRead(false);
  };

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoading(true);
    const result = await actions.loadMore(filter, nextCursor);
    setLoading(false);
    if (result.success) setPages((current) => [...current, result.data]);
    else toast.error(t("loadMoreFailed"));
  };

  return (
    <div className="flex flex-col gap-3" data-slot="notification-list">
      {anyUnread ? (
        <Button variant="ghost" size="sm" className="self-end" onClick={() => void markAll()}>
          <MarkReadIcon aria-hidden />
          {t("markAllRead")}
        </Button>
      ) : null}
      {filter === "votes" ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground max-sm:px-3">
          {t("votesNote", { amount: formatPayout(BigInt(Math.round(VOTE_MIN_USD * 1000)), SITE.defaultLocale) })}
        </p>
      ) : null}
      {initialPage.unavailable.length > 0 ? (
        <p role="status" className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground max-sm:px-3 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
          <WarningIcon aria-hidden />
          {t("unavailable")}
        </p>
      ) : null}
      {items.length === 0 ? (
        <EmptyState icon={AlertsIcon} title={t(`empty.${filter}.title`)} description={t(`empty.${filter}.description`)} />
      ) : (
        <>
          <Card padding="none" flushOnPhone className="overflow-hidden">
            <ul className="divide-y divide-border">
              {items.map(({ item, key }) => (
                <NotificationRow key={key} item={item} unread={!allRead && isUnread(item.createdAt, lastReadAt)} reference={asOf} />
              ))}
            </ul>
          </Card>
          <LoadMore onLoadMore={() => void loadMore()} loading={loading} done={!nextCursor} />
        </>
      )}
    </div>
  );
}

/** The list while its first page loads. */
export function NotificationListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Card padding="none" flushOnPhone className="overflow-hidden">
      <ul className="divide-y divide-border" aria-busy>
        {Array.from({ length: rows }, (_, index) => (
          <NotificationRowSkeleton key={index} />
        ))}
      </ul>
    </Card>
  );
}
