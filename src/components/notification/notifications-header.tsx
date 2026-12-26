"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { SettingsIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";
import type { NotificationFilter } from "@/domain/notification/notification";

import { NotificationFilterTabs } from "./notification-filter-tabs";

/**
 * The notifications page header: the title, a link to the notification settings, and the filter
 * tabs (none selected while the page does not know its filter yet). `onFilterChange` replaces
 * navigation on /dev/ui.
 */
export function NotificationsHeader({
  filter,
  onFilterChange,
}: {
  filter: NotificationFilter | null;
  onFilterChange?: (filter: NotificationFilter) => void;
}) {
  const t = useTranslations("Notifications");
  return (
    <div className="flex flex-col gap-3 max-sm:px-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-xl font-semibold">{t("title")}</h1>
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={routes.settings()} />}>
          <SettingsIcon aria-hidden />
          {t("settingsLink")}
        </Button>
      </div>
      <NotificationFilterTabs filter={filter} onChange={onFilterChange} />
    </div>
  );
}
