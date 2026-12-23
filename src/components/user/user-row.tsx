import Link from "next/link";
import { useTranslations } from "next-intl";

import type { User } from "@/domain/user/user";

import { FollowButton } from "./follow-button";
import { UserAvatar } from "./user-avatar";

/**
 * A user in a list (followers, following): avatar, display name linking to the profile, @name and
 * reputation, the about line, and Follow (hidden on your own row). The one row for lists of people.
 */
export function UserRow({ user }: { user: User }) {
  const t = useTranslations("Profile");
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0" data-slot="user-row">
      <UserAvatar user={user} size="md" decorative />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link href={user.profileUrl} className="focus-ring w-fit max-w-full truncate rounded-sm text-sm font-semibold hover:underline">
          {user.displayName}
        </Link>
        <p className="truncate text-xs text-muted-foreground">
          {t("handle", { name: user.name })} {t("separator")} {t("reputationShort", { score: user.reputation })}
        </p>
        {user.about ? <p className="line-clamp-1 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{user.about}</p> : null}
      </div>
      <FollowButton account={user.name} />
    </li>
  );
}

/** Rows of users, divided by hairlines. */
export function UserRows({ users, label }: { users: User[]; label?: string }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border">
      {users.map((user) => (
        <UserRow key={user.name} user={user} />
      ))}
    </ul>
  );
}
