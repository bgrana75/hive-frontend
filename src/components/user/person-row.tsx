import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import type { PersonResult } from "@/domain/user/user-directory";

import { FollowButton } from "./follow-button";
import { UserAvatar } from "./user-avatar";

/**
 * A person in a list (search results): picture, display name (when the profile has one) and
 * @name linking to the profile, followers and recent posts, and Follow (hidden on your own account).
 * Built on UserAvatar and FollowButton, in CommunityRow's layout. The profile page's people lists
 * (followers, following) should share it once they exist.
 */
export function PersonRow({ person }: { person: PersonResult }) {
  const t = useTranslations("Search.person");
  const p = useTranslations("Post");
  const community = useTranslations("Community");
  const format = useFormatter();
  const facts = [
    person.followers === null ? null : t("followers", { count: person.followers, formatted: format.number(person.followers) }),
    person.recentPosts > 0 ? t("recentPosts", { count: person.recentPosts, formatted: format.number(person.recentPosts) }) : null,
  ].filter((fact) => fact !== null);
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
      <UserAvatar user={person.user} size="md" decorative />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link href={person.user.profileUrl} className="focus-ring flex w-fit max-w-full min-w-0 items-baseline gap-1.5 rounded-sm hover:underline">
          {person.displayName ? <span className="truncate text-sm font-semibold">{person.displayName}</span> : null}
          <span className={person.displayName ? "truncate text-[13px] text-muted-foreground" : "truncate text-sm font-semibold"}>
            {p("author", { name: person.user.name })}
          </span>
        </Link>
        {facts.length > 0 ? <p className="truncate text-xs text-muted-foreground">{facts.join(` ${community("separator")} `)}</p> : null}
      </div>
      <FollowButton account={person.user.name} />
    </li>
  );
}

/** Rows of people, divided by hairlines. */
export function PersonRows({ people, label }: { people: PersonResult[]; label?: string }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border">
      {people.map((person) => (
        <PersonRow key={person.user.name} person={person} />
      ))}
    </ul>
  );
}
