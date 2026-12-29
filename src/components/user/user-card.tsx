import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Card, CardTitle } from "@/components/ui/card";
import type { UserRef } from "@/domain/user/user";

import { FollowButton } from "./follow-button";
import { ReputationScore } from "./reputation-score";
import { UserAvatar } from "./user-avatar";

/**
 * A user in a sidebar box (the post page's "Author"): avatar, @name linking to the profile, the
 * reputation pill when known, Follow, and below them `children` (the Author card's `ProfileFacts`).
 */
export function UserCard({ user, title, reputation, children }: { user: UserRef; title: string; reputation?: number; children?: ReactNode }) {
  const p = useTranslations("Post");
  return (
    <Card as="section" aria-labelledby="user-card">
      <CardTitle id="user-card">{title}</CardTitle>
      <div className="flex items-center gap-3">
        <UserAvatar user={user} size="md" decorative />
        <p className="flex min-w-0 flex-1 items-center gap-1.5">
          <Link href={user.profileUrl} className="focus-ring min-w-0 truncate rounded-sm font-semibold hover:underline">
            {p("author", { name: user.name })}
          </Link>
          {reputation === undefined ? null : <ReputationScore score={reputation} account={user.name} />}
        </p>
        <FollowButton account={user.name} />
      </div>
      {children}
    </Card>
  );
}
