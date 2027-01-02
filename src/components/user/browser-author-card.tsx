"use client";

import type { UserRef } from "@/domain/user/user";

import { useBrowserProfile } from "./browser-profile-header";
import { ProfileFacts, ProfileFactsSkeleton } from "./profile-facts";
import { UserCard } from "./user-card";

/**
 * `AuthorCard` for a page whose chain reads the reader's browser makes (docs/HAFSQL_NOTES.md §20):
 * the name and Follow at once, the facts from `bridge.get_profile` read in the browser. A failed
 * read leaves the plain card, as on the server.
 */
export function BrowserAuthorCard({ user, title }: { user: UserRef; title: string }) {
  const profile = useBrowserProfile(user.name);
  if (profile.status === "loading") {
    return (
      <UserCard user={user} title={title}>
        <ProfileFactsSkeleton variant="card" />
      </UserCard>
    );
  }
  if (profile.status !== "found") return <UserCard user={user} title={title} />;
  return (
    <UserCard user={user} title={title} reputation={profile.value.reputation}>
      <ProfileFacts profile={profile.value} variant="card" />
    </UserCard>
  );
}
