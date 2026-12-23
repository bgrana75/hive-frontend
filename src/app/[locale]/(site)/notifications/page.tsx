import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { NotificationsHeader } from "@/components/notification/notifications-header";
import { NotificationList, NotificationListSkeleton } from "@/components/notification/notification-list";
import { PageLayout } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { parseNotificationFilter, type NotificationFilter } from "@/domain/notification/notification";
import { getNotificationPage } from "@/domain/notification/notification.data";
import { verifySession } from "@/domain/session/session.data";

type Props = PageProps<"/[locale]/notifications">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Notifications");
  return { title: t("title"), robots: { index: false } };
}

/**
 * The logged-in user's notifications ("Alerts"), newest first, with filter tabs (`?filter=`).
 * Login required (proxy.ts redirects optimistically; the page checks again and comes back here).
 * Static shell; the user's list streams in behind its own error boundary.
 */
export default function NotificationsPage({ searchParams }: Props) {
  return (
    <PageLayout>
      <Suspense fallback={<NotificationsSkeleton />}>
        <Notifications searchParams={searchParams} />
      </Suspense>
    </PageLayout>
  );
}

function NotificationsSkeleton() {
  return (
    <div className="flex flex-col gap-3.5">
      <NotificationsHeader filter={null} />
      <NotificationListSkeleton />
    </div>
  );
}

async function Notifications({ searchParams }: Pick<Props, "searchParams">) {
  const filter = parseNotificationFilter((await searchParams).filter);
  await verifySession(routes.alerts(filter));
  const t = await getTranslations("Notifications.error");
  return (
    <div className="flex flex-col gap-3.5">
      <NotificationsHeader filter={filter} />
      <ErrorBoundary title={t("title")} description={t("description")}>
        <Suspense key={filter} fallback={<NotificationListSkeleton />}>
          <NotificationFeed filter={filter} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

async function NotificationFeed({ filter }: { filter: NotificationFilter }) {
  const result = await getNotificationPage(filter, null);
  if (result.status === "not-logged-in") redirect(routes.login(routes.alerts(filter)));
  return <NotificationList key={filter} filter={filter} initialPage={result.page} />;
}
