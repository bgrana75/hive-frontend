import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import {
  DelegationIcon,
  LikeIcon,
  MentionIcon,
  NewFollowerIcon,
  ReblogIcon,
  ReplyIcon,
  TransferIcon,
  UpvoteIcon,
  type IconComponent,
} from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user/user-avatar";
import { formatNotificationAmount, MAX_NAMED_ACTORS, type NotificationItem, type NotificationKind } from "@/domain/notification/notification";

/**
 * One row of the notifications list: the kind's icon, the actors' avatars, one sentence, the reply
 * or mention text, the user's own content it is about, the time and an unread dot. The whole row is
 * one link (names inside are text, not links, so links never nest). Likes wear the heart colour and
 * Hive votes the payout colour with their value: the two are never shown alike.
 */

const KIND_ICON: Record<NotificationKind, { icon: IconComponent; tone: string }> = {
  reply: { icon: ReplyIcon, tone: "text-muted-foreground" },
  mention: { icon: MentionIcon, tone: "text-muted-foreground" },
  like: { icon: LikeIcon, tone: "text-like" },
  follow: { icon: NewFollowerIcon, tone: "text-muted-foreground" },
  reblog: { icon: ReblogIcon, tone: "text-muted-foreground" },
  vote: { icon: UpvoteIcon, tone: "text-payout" },
  transfer: { icon: TransferIcon, tone: "text-muted-foreground" },
  delegation: { icon: DelegationIcon, tone: "text-muted-foreground" },
};

export function NotificationRow({ item, unread, reference }: { item: NotificationItem; unread: boolean; reference: string }) {
  const t = useTranslations("Notifications");
  const locale = useLocale();
  const { icon: Icon, tone } = KIND_ICON[item.kind];
  return (
    <li>
      <Link
        href={item.url}
        data-unread={unread || undefined}
        className="focus-ring flex gap-3 px-4 py-3 transition-colors hover:bg-accent data-unread:bg-accent/40 max-sm:px-3"
      >
        <span className={`flex w-6 shrink-0 justify-center pt-1.5 [&_svg]:size-5 ${tone}`}>
          <Icon aria-hidden fill={item.kind === "like" ? "currentColor" : "none"} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex -space-x-1.5">
            {item.actors.map((actor) => (
              <UserAvatar key={actor.name} user={actor} size="sm" decorative />
            ))}
          </span>
          <span className="text-sm leading-snug text-foreground">
            <NotificationSentence item={item} />
            {item.kind === "vote" && item.amount ? (
              <span className="font-semibold text-payout"> · {t("voteValue", { amount: formatNotificationAmount(item.amount, locale) })}</span>
            ) : null}
          </span>
          {item.excerpt ? <span className="line-clamp-2 text-sm text-muted-foreground">{item.excerpt}</span> : null}
          {item.memoEncrypted ? <span className="text-sm text-muted-foreground italic">{t("memoEncrypted")}</span> : null}
          {item.memo ? <span className="line-clamp-2 text-sm break-words text-muted-foreground">{t("memo", { memo: item.memo })}</span> : null}
          {item.target?.excerpt ? (
            <span className="truncate border-l-2 border-border pl-2 text-[13px] text-muted-foreground">{item.target.excerpt}</span>
          ) : null}
          <span className="text-xs text-muted-foreground">
            <RelativeTime date={item.createdAt} reference={reference} />
          </span>
        </span>
        {unread ? (
          <span className="flex shrink-0 items-start pt-2">
            <span aria-hidden className="size-2 rounded-full bg-primary" />
            <span className="sr-only">{t("unread")}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}

/** The row's one sentence, from the messages file ("@a, @b and 5 others liked your post"). */
function NotificationSentence({ item }: { item: NotificationItem }) {
  const t = useTranslations("Notifications");
  const locale = useLocale();
  const names = item.actors.slice(0, MAX_NAMED_ACTORS).map((actor) => `@${actor.name}`);
  const targetKind = item.target?.kind ?? "post";
  return t.rich(`sentence.${item.kind}`, {
    first: names[0] ?? "",
    second: names[1] ?? "",
    count: item.actorCount,
    others: Math.max(item.actorCount - MAX_NAMED_ACTORS, 0),
    target: t(`targets.${item.kind === "mention" ? (item.sourceKind ?? "post") : targetKind}`),
    amount: item.amount ? formatNotificationAmount(item.amount, locale) : "",
    strong: (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>,
  });
}

/** A row's shape while the list loads. */
export function NotificationRowSkeleton() {
  return (
    <li className="flex gap-3 px-4 py-3 max-sm:px-3">
      <Skeleton className="mt-1.5 size-5 rounded-full" />
      <span className="flex flex-1 flex-col gap-2">
        <Skeleton className="size-8 rounded-full" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
      </span>
    </li>
  );
}
