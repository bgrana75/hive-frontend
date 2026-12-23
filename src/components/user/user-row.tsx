import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import type { User } from "@/domain/user/user";
import type { PersonResult } from "@/domain/user/user-directory";

import { FollowButton } from "./follow-button";
import { UserAvatar } from "./user-avatar";

/** A user in a list, with what a search adds when it is one (followers, recent posts). */
export type UserRowUser = User & Partial<Pick<PersonResult, "followers" | "recentPosts">>;

/**
 * A user in a list (followers, following, search results): avatar, display name linking to the
 * profile, @name and reputation (and, from a search, followers and recent posts), the about line,
 * and Follow (hidden on your own row). The one row for lists of people.
 */
export function UserRow({ user }: { user: UserRowUser }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  const facts = [
    t("handle", { name: user.name }),
    t("reputationShort", { score: user.reputation }),
    user.followers == null ? null : t("followerCount", { count: user.followers, formatted: format.number(user.followers) }),
    user.recentPosts ? t("recentPosts", { count: user.recentPosts, formatted: format.number(user.recentPosts) }) : null,
  ].filter((fact) => fact !== null);
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0" data-slot="user-row">
      <UserAvatar user={user} size="md" decorative />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link href={user.profileUrl} className="focus-ring w-fit max-w-full truncate rounded-sm text-sm font-semibold hover:underline">
          {user.displayName}
        </Link>
        <p className="truncate text-xs text-muted-foreground">{facts.join(` ${t("separator")} `)}</p>
        {user.about ? <p className="line-clamp-1 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{user.about}</p> : null}
      </div>
      <FollowButton account={user.name} />
    </li>
  );
}

/** Rows of users, divided by hairlines. */
export function UserRows({ users, label }: { users: readonly UserRowUser[]; label?: string }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border">
      {users.map((user) => (
        <UserRow key={user.name} user={user} />
      ))}
    </ul>
  );
}
