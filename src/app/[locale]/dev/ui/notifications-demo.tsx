"use client";

/**
 * /dev/ui: notifications on the real components with sample data (no session, no database): every
 * kind and grouping through the domain's own `groupNotifications`, the filter tabs, the empty,
 * unavailable, loading and error states, the Alerts badges and the settings toggles. The Server
 * Actions are replaced by no-ops.
 */
import { useTranslations } from "next-intl";
import { useState } from "react";

import { AlertsButtonView, AlertsCount } from "@/components/notification/alerts-badge";
import { NotificationList, NotificationListSkeleton, type NotificationListActions } from "@/components/notification/notification-list";
import { NotificationSettings } from "@/components/notification/notification-settings";
import { NotificationsHeader } from "@/components/notification/notifications-header";
import { ErrorState } from "@/components/ui/error-state";
import { AlertsIcon, CommunitiesIcon, HomeIcon, PlusIcon, ProfileIcon } from "@/components/ui/icons";
import { TabBar, TabBarItem } from "@/components/ui/nav";
import {
  groupNotifications,
  kindsOf,
  NOTIFICATION_DEFAULTS,
  notificationGrouping,
  type NotificationEvent,
  type NotificationFilter,
  type NotificationPage,
} from "@/domain/notification/notification";

const NOW = "2026-12-19T12:00:00.000Z";
/** The read marker: the first rows are newer, so they show as unread. */
const LAST_READ = "2026-12-19T09:00:00.000Z";
const at = (minutesAgo: number) => new Date(Date.parse(NOW) - minutesAgo * 60_000).toISOString();

const NO_ACTIONS: NotificationListActions = {
  loadMore: async () => ({ success: false, error: "demo" }),
  markRead: async () => ({ success: true, data: undefined }),
};

const GROUPING = notificationGrouping("alice");

function sampleEvents(s: ReturnType<typeof useTranslations<"DevUi.sample">>): NotificationEvent[] {
  const me = s("postAuthor");
  const post = { author: me, permlink: "almost-winter", kind: "post" as const, excerpt: s("postTitle") };
  const snap = { author: me, permlink: "snap-1", kind: "snap" as const, excerpt: s("snapText") };
  const comment = { author: me, permlink: "re-c1", kind: "comment" as const, excerpt: s("commentB") };
  const event = (id: string, kind: NotificationEvent["kind"], actor: string, minutesAgo: number, extra: Partial<NotificationEvent> = {}): NotificationEvent => ({
    id,
    kind,
    actor,
    createdAt: at(minutesAgo),
    target: null,
    source: null,
    ...extra,
  });
  const likers = ["fairymist", "ellenrose", "sacra97", "aafeng", "mengao", "dilshadi4", "cryptocoinkb"];
  return [
    event("r1", "reply", s("commentAuthor"), 4, { target: post, source: { author: s("commentAuthor"), permlink: "re-1", kind: "comment", excerpt: s("notificationReply") } }),
    ...likers.map((actor, index) => event(`l${index}`, "like", actor, 12 + index * 9, { target: post })),
    event("m1", "mention", s("snapAuthor"), 35, { source: { author: s("snapAuthor"), permlink: "snap-2", kind: "snap", excerpt: s("notificationMention") } }),
    event("f1", "follow", "ellenrose", 70),
    event("v1", "vote", "meno", 150, { target: post, milliHbd: 190 }),
    event("v2", "vote", "ace108", 165, { target: post, milliHbd: 50 }),
    event("v3", "vote", "gtg", 190, { target: post, milliHbd: 210 }),
    event("t1", "transfer", "aafeng", 240, { amount: { units: "5000", symbol: "HBD" }, memo: s("notificationMemo"), memoEncrypted: false }),
    event("b1", "reblog", "sacra97", 300, { target: post }),
    event("b2", "reblog", "fairymist", 320, { target: post }),
    event("l7", "like", "ellenrose", 400, { target: snap }),
    event("l8", "like", "aafeng", 460, { target: comment }),
    event("l9", "like", "sacra97", 470, { target: comment }),
    event("t2", "transfer", "mengao", 600, { amount: { units: "12500", symbol: "HIVE" }, memo: null, memoEncrypted: true }),
    event("d1", "delegation", "cryptocoinkb", 900, { amount: { units: "250000", symbol: "HP" } }),
  ];
}

const page = (events: NotificationEvent[], extra: Partial<NotificationPage> = {}): NotificationPage => ({
  items: groupNotifications(events, GROUPING),
  nextCursor: null,
  lastReadAt: LAST_READ,
  autoRead: true,
  unavailable: [],
  asOf: NOW,
  ...extra,
});

/**
 * The page as it looks for a logged-in user: header with filter tabs, and the list for the chosen
 * filter. `autoRead` is the user's "mark read when I open them" choice: on, All hides "Mark all as
 * read" (opening it already marked); off, the button shows on every tab.
 */
export function NotificationsDemo({ autoRead = true }: { autoRead?: boolean }) {
  const s = useTranslations("DevUi.sample");
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const events = sampleEvents(s);
  const kinds = new Set(kindsOf(filter, { ...NOTIFICATION_DEFAULTS, vote: true }));
  return (
    <div className="flex flex-col gap-3.5">
      <NotificationsHeader filter={filter} onFilterChange={setFilter} />
      <NotificationList key={filter} filter={filter} initialPage={page(events.filter((event) => kinds.has(event.kind)), { autoRead })} actions={NO_ACTIONS} />
    </div>
  );
}

export function NotificationsEmptyDemo() {
  return <NotificationList filter="replies" initialPage={page([])} actions={NO_ACTIONS} />;
}

/** HafSQL down: only our likes, and the notice. */
export function NotificationsUnavailableDemo() {
  const s = useTranslations("DevUi.sample");
  return (
    <NotificationList
      filter="mentions"
      initialPage={page(sampleEvents(s).filter((event) => event.kind === "like"), { unavailable: ["social", "wallet"], lastReadAt: NOW })}
      actions={NO_ACTIONS}
    />
  );
}

export function NotificationsLoadingDemo() {
  return <NotificationListSkeleton rows={3} />;
}

export function NotificationsErrorDemo() {
  const t = useTranslations("Notifications.error");
  return <ErrorState title={t("title")} description={t("description")} />;
}

/** The phone tab bar's Alerts tab and the desktop bell with a count; 120 shows the cap. */
export function AlertsBadgesDemo() {
  const t = useTranslations("Shell.tabs");
  return (
    <div className="flex flex-col gap-3">
      <TabBar label={t("label")}>
        <TabBarItem href="#" icon={HomeIcon}>
          {t("home")}
        </TabBarItem>
        <TabBarItem href="#" icon={CommunitiesIcon}>
          {t("communities")}
        </TabBarItem>
        <TabBarItem href="#" icon={PlusIcon}>
          {t("create")}
        </TabBarItem>
        <TabBarItem href="#" icon={AlertsIcon} active badge={<AlertsCount count={3} />}>
          {t("alerts")}
        </TabBarItem>
        <TabBarItem href="#" icon={ProfileIcon}>
          {t("profile")}
        </TabBarItem>
      </TabBar>
      <div className="flex items-center gap-4">
        <AlertsButtonView count={5} />
        <AlertsButtonView count={120} />
        <AlertsButtonView count={0} />
      </div>
    </div>
  );
}

export function NotificationSettingsDemo() {
  return <NotificationSettings initial={NOTIFICATION_DEFAULTS} save={async () => ({ success: true, data: undefined })} />;
}
