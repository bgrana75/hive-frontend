import { CommunityLink } from "@/components/community/community-link";
import { JoinButton } from "@/components/community/join-button";
import { BackLink } from "@/components/shell/back-link";
import { routes } from "@/config/routes";
import type { CommunityRef } from "@/domain/community/community";

/**
 * The row above a post (docs/mockups/mobile-post.night.dc.html): the back arrow (`BackLink`), and on
 * phones the post's community with Join (wider screens have the sidebar's community box instead).
 * Without an earlier page of this site to go back to, the arrow goes to the post's community, else
 * the home feed; on a reply's permalink (`rootUrl` given), to the post it belongs to.
 */
export function PostPageHeader({ community, rootUrl = null }: { community: CommunityRef | null; rootUrl?: string | null }) {
  const parent = rootUrl ?? (community ? routes.community(community.name) : routes.home());
  return (
    <div className="flex items-center gap-2 px-1.5 pt-1.5 sm:-mb-1 sm:px-0 sm:pt-0">
      <BackLink parent={parent} />
      {community ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:hidden">
          <span className="min-w-0 flex-1 text-sm">
            <CommunityLink community={community} />
          </span>
          <JoinButton community={community.name} size="sm" />
        </div>
      ) : null}
    </div>
  );
}
