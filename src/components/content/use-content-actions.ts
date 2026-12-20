"use client";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { useLike } from "@/components/like/like-provider";

/**
 * The actions every Hive comment (post, snap, reply) offers, wired once: the heart (a real like,
 * optimistic, through the wallet), and the actions not built yet (vote, tip, save, reply), which
 * open login when logged out and show the shared "coming soon" message when logged in. PostActions
 * and the comment thread both use it; a new action is wired here.
 */
export function useContentActions(target: { author: string; permlink: string }, likeCount: number) {
  const requireLogin = useRequireLogin();
  const like = useLike(target, likeCount);
  return {
    like: {
      liked: like.liked,
      count: like.count,
      pending: like.pending,
      onToggle: requireLogin("like", (session) => like.toggle(session.account)),
    },
    onVote: requireLogin("vote"),
    onTip: requireLogin("tip"),
    onSave: requireLogin("save"),
    onReply: requireLogin("reply"),
  };
}
