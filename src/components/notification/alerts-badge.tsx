"use client";

import { cn } from "cn";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { useSession } from "@/components/auth/session-provider";
import { useUnreadNotifications } from "@/components/content/posting-provider";
import { Button } from "@/components/ui/button";
import { CountBadge } from "@/components/ui/count-badge";
import { AlertsIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";
import { UNREAD_COUNT_CAP } from "@/domain/notification/notification";

/**
 * The unread notification count on the Alerts entries (the phone tab bar's Alerts tab, the desktop
 * top bar's bell), from the viewer-state batch. Nothing while unknown, logged out or zero.
 */
export function AlertsBadge() {
  const { count } = useUnreadNotifications();
  return <AlertsCount count={count ?? 0} />;
}

/** The badge for a known count (the live badge and /dev/ui). */
export function AlertsCount({ count }: { count: number }) {
  const t = useTranslations("Notifications");
  return <CountBadge count={count} max={UNREAD_COUNT_CAP} label={t("badge", { count })} />;
}

/**
 * The desktop top bar's bell (from `lg`, where the phone tab bar with its Alerts tab is hidden),
 * for a logged-in viewer: a link to the notifications page with the unread count on its corner.
 */
export function AlertsButton({ className }: { className?: string }) {
  const session = useSession();
  const { count } = useUnreadNotifications();
  if (!session) return null;
  return <AlertsButtonView count={count ?? 0} className={className} />;
}

/** `className` is for placement only. */
export function AlertsButtonView({ count, className }: { count: number; className?: string }) {
  const t = useTranslations("Notifications");
  return (
    <span className={cn("relative flex", className)}>
      <Button
        variant="ghost"
        size="icon"
        label={count > 0 ? `${t("link")}, ${t("badge", { count })}` : t("link")}
        nativeButton={false}
        render={<Link href={routes.alerts()} />}
      >
        <AlertsIcon />
      </Button>
      {/* The count is part of the link's name above; the drawn badge is decoration. */}
      <span aria-hidden className="pointer-events-none absolute top-0.5 right-0.5 flex">
        <AlertsCount count={count} />
      </span>
    </span>
  );
}
