import Link from "next/link";

import type { CommunityRef } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";

/** The quiet link style of PostMeta's "in <place>": muted text, underlined on hover. */
export const QUIET_PLACE_LINK = "focus-ring rounded-sm hover:text-foreground hover:underline";

/**
 * A community's title linking to its page.
 * - `chip` (default): with its picture, in the strong style (the phone post header).
 * - `quiet`: the title only, in the surrounding muted text ("Cross-posted by @name to <community>").
 * - `place`: a small picture and the title in muted text, truncating, filling the room it is given; with
 *   under 4.5rem the picture alone: the right end of a post's meta line.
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
      // Fills the room its line leaves (a container): with less than 4.5rem the title steps aside and
      // the picture alone stands for the community (named and titled for readers), never a bare "…";
      // with no room even for the picture, the link is left out.
      // Inline text with the picture centred on it (as UserLink's byline), so the title keeps the meta
      // line's baseline; the block truncates.
      <span className="@container/place flex min-w-0 flex-1 justify-end">
        <Link href={community.url} aria-label={community.title} title={community.title} className={`hidden min-w-0 truncate @min-[1.5rem]/place:block ${QUIET_PLACE_LINK}`}>
          <span className="inline-flex align-middle @min-[4.5rem]/place:me-1.5">
            <CommunityAvatar community={community} size="xs" decorative />
          </span>
          <span className="hidden @min-[4.5rem]/place:inline">{community.title}</span>
        </Link>
      </span>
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
