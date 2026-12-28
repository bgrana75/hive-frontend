"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useUnreadNotifications } from "@/components/content/posting-provider";
import { usePagedList } from "@/components/list/use-paged-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { AlertsIcon, MarkReadIcon } from "@/components/ui/icons";
import { LoadMore } from "@/components/ui/load-more";
import { StatusNote } from "@/components/ui/status-note";
import { formatPayout } from "@/domain/content/content";
import { autoReadUpTo, isUnread, offersMarkAllRead, VOTE_MIN_USD, type NotificationFilter, type NotificationPage } from "@/domain/notification/notification";
import { loadMoreNotifications, markNotificationsRead } from "@/domain/notification/notification.actions";

import { NotificationRow, NotificationRowSkeleton } from "./notification-row";

export interface NotificationListActions {
  loadMore: typeof loadMoreNotifications;
  markRead: typeof markNotificationsRead;
}

const SERVER_ACTIONS: NotificationListActions = { loadMore: loadMoreNotifications, markRead: markNotificationsRead };

/**
 * The notifications list for one filter: rows newest first, Load more through the cursor, the
 * unread marks of the moment the page opened. With the user's "mark read when I open them" choice on
 * (the default), opening "All" marks everything shown as read (the marks stay until the page is left,
 * so the user still sees what is new) and clears the badge, and "Mark all as read" shows only where it
 * still does something (a filter tab). With it off nothing moves until "Mark all as read". When a Hive source could not be read the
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
  const locale = useLocale();
  const unreadBadge = useUnreadNotifications();
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: `notifications:${filter}`,
    initialPage,
    nextCursor: (page) => page.nextCursor,
    load: (cursor) => actions.loadMore(filter, cursor),
    errorMessage: t("loadMoreFailed"),
    personal: true,
  });
  const [allRead, setAllRead] = useState(false);
  const marked = useRef(false);
  const { lastReadAt, asOf, autoRead } = initialPage;
  const items = pages.flatMap((page, index) => page.items.map((item) => ({ item, key: `${index}:${item.key}` })));
  const anyUnread = !allRead && items.some(({ item }) => isUnread(item.createdAt, lastReadAt));

  const { markRead } = actions;
  const { clear } = unreadBadge;
  const newest = initialPage.items[0]?.createdAt;
  useEffect(() => {
    const upTo = marked.current ? null : autoReadUpTo(filter, autoRead, newest, lastReadAt);
    if (!upTo) return;
    marked.current = true;
    void markRead(upTo).then((result) => {
      if (result.success) clear();
    });
  }, [filter, autoRead, newest, lastReadAt, markRead, clear]);

  const markAll = async () => {
    setAllRead(true);
    const result = await actions.markRead();
    if (result.success) clear();
    else setAllRead(false);
  };

  return (
    <div className="flex flex-col gap-3" data-slot="notification-list">
      {offersMarkAllRead(filter, autoRead, anyUnread) ? (
        <Button variant="ghost" size="sm" className="self-end" onClick={() => void markAll()}>
          <MarkReadIcon aria-hidden />
          {t("markAllRead")}
        </Button>
      ) : null}
      {filter === "votes" ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground max-sm:px-3">
          {t("votesNote", { amount: formatPayout(BigInt(Math.round(VOTE_MIN_USD * 1000)), locale) })}
        </p>
      ) : null}
      {initialPage.unavailable.length > 0 ? (
        <StatusNote>{t("unavailable")}</StatusNote>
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
          <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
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
