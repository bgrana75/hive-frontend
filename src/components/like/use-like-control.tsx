"use client";

import { useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { useReactionPages } from "@/components/content/use-reaction-pages";
import { withViewerLike, type Liker, type LikeTarget } from "@/domain/like/like";
import { loadLikers } from "@/domain/like/likers.actions";

import type { LikeControlProps } from "./like-control";
import { LikersPanel } from "./likers-panel";
import { useLike } from "./like-provider";

/**
 * The live heart for one Hive comment, wired once: the like (optimistic, through the like store;
 * logged out, a tap opens login and likes after it) and the list of who liked behind the count,
 * loaded only when opened, with the viewer's own like on top as soon as they tap. Returns
 * LikeControl props; ActionBar renders them.
 */
export function useLikeControl(target: LikeTarget, renderedCount: number): Omit<LikeControlProps, "size"> {
  const requireLogin = useRequireLogin();
  const like = useLike(target, renderedCount);
  const session = useSession();
  const viewer = session?.account ?? null;
  const [open, setOpen] = useState(false);
  const { author, permlink } = target;
  const likers = useReactionPages<Liker, "newest", null>(open, "newest", async (_sort, cursor) => {
    const result = await loadLikers({ author, permlink, cursor });
    return result.success ? { items: result.data.likers, next: result.data.next, asOf: result.data.asOf, extra: null } : null;
  });
  return {
    liked: like.liked,
    count: like.count,
    pending: like.pending,
    taps: like.taps,
    onToggle: requireLogin("like", (sender) => like.toggle(sender)),
    likersOpen: open,
    onLikersOpenChange: setOpen,
    likersPanel: (
      <LikersPanel
        likers={withViewerLike(likers.items, viewer, like.liked, likers.reference)}
        viewer={viewer}
        status={likers.status}
        hasMore={likers.hasMore}
        loadingMore={likers.loadingMore}
        onMore={likers.more}
        onRetry={likers.retry}
        reference={likers.reference}
      />
    ),
  };
}
