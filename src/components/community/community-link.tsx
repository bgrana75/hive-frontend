import Link from "next/link";

import type { CommunityRef } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";

/** The quiet link style of PostMeta's "in <place>": muted text, underlined on hover. */
export const QUIET_PLACE_LINK = "focus-ring rounded-sm hover:text-foreground hover:underline";

/**
 * A community's title linking to its page.
 * - `chip` (default): with its picture, in the strong style (the phone post header).
 * - `quiet`: the title only, in the surrounding muted text ("Cross-posted by @name to <community>").
 * - `place`: a small picture and the title in muted text, truncating: the right end of a post's meta line.
 */
export function CommunityLink({ community, variant = "chip" }: { community: CommunityRef; variant?: "chip" | "quiet" | "place" }) {
  if (variant === "quiet") {
    return (
      <Link href={community.url} className={QUIET_PLACE_LINK}>
        {community.title}
      </Link>
    );
  }
  if (variant === "place") {
    return (
      <Link href={community.url} className={`inline-flex min-w-0 items-center gap-1.5 ${QUIET_PLACE_LINK}`}>
        <CommunityAvatar community={community} size="xs" decorative />
        <span className="truncate">{community.title}</span>
      </Link>
    );
  }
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
