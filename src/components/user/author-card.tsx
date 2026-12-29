import { Suspense } from "react";

import type { UserRef } from "@/domain/user/user";
import { getUserProfile } from "@/domain/user/user.data";

import { ProfileFacts, ProfileFactsSkeleton } from "./profile-facts";
import { UserCard } from "./user-card";

/**
 * The post page's "Author" box: `UserCard` with the author's reputation and `ProfileFacts` (about,
 * location, joined, followers, posts and comments, own Hive Power) from the cached profile read.
 * The name and Follow show at once; the facts stream in behind their own skeleton, and a failed read
 * leaves the plain card (name and Follow).
 */
export function AuthorCard({ user, title }: { user: UserRef; title: string }) {
  return (
    <Suspense
      fallback={
        <UserCard user={user} title={title}>
          <ProfileFactsSkeleton variant="card" />
        </UserCard>
      }
    >
      <AuthorCardWithFacts user={user} title={title} />
    </Suspense>
  );
}

async function AuthorCardWithFacts({ user, title }: { user: UserRef; title: string }) {
  const profile = await getUserProfile(user.name).catch(() => null);
  if (!profile) return <UserCard user={user} title={title} />;
  return (
    <UserCard user={user} title={title} reputation={profile.reputation}>
      <ProfileFacts profile={profile} variant="card" />
    </UserCard>
  );
}
