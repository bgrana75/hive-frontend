"use client";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { useLike } from "@/components/like/like-provider";
import { useVoteBadge } from "@/components/vote/use-vote-badge";
import type { PayoutDisplay } from "@/domain/content/content";

/**
 * The actions every Hive comment (post, snap, reply) offers, wired once: the heart (a real like,
 * optimistic), the Hive vote badge (`useVoteBadge`: live state, weight control, estimate), and
 * the action not built yet (tip), which opens login when logged out and shows the shared
 * "coming soon" message when logged in. Save is a post's own (PostActions, over `useFlag`).
 * PostActions and the comment thread both use it; a new action is wired here.
 */
export function useContentActions(target: { author: string; permlink: string }, likeCount: number, payout: PayoutDisplay) {
  const requireLogin = useRequireLogin();
  const like = useLike(target, likeCount);
  const vote = useVoteBadge(target, payout);
  return {
    like: {
      liked: like.liked,
      count: like.count,
      pending: like.pending,
      onToggle: requireLogin("like", (session) => like.toggle(session)),
    },
    vote,
    onTip: requireLogin("tip"),
    onReply: requireLogin("reply"),
    requireLogin,
  };
}
