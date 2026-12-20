import Link from "next/link";

import type { CommunityRef } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";

/** A community's picture and title, linking to its page: the header of a post card. */
export function CommunityLink({ community }: { community: CommunityRef }) {
  return (
    <Link
      href={community.url}
      className="focus-ring inline-flex min-w-0 items-center gap-2 rounded-sm font-semibold text-foreground hover:underline"
    >
      <CommunityAvatar community={community} size="xs" decorative />
      <span className="truncate">{community.title}</span>
    </Link>
  );
}
