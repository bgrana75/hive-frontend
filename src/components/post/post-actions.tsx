"use client";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { ActionBar } from "@/components/content/action-bar";
import { useShare } from "@/components/content/use-share";
import type { PostSummary } from "@/domain/post/post";

export type PostActionsProps = {
  post: Pick<PostSummary, "url" | "title" | "likeCount" | "replyCount" | "payout">;
  /** Where the comment count points: the post (cards) or its comment section (the post page). */
  repliesHref?: string;
};

/**
 * A post's action row (ActionBar, card variant) wired the one way: like, vote, tip and save need
 * login (the shared "log in" toast until login ships), share uses the share sheet. Cards and the
 * post page both use it.
 */
export function PostActions({ post, repliesHref = post.url }: PostActionsProps) {
  const requireLogin = useRequireLogin();
  const share = useShare();
  return (
    <ActionBar
      variant="card"
      like={{ liked: false, count: post.likeCount, onToggle: requireLogin("like") }}
      replies={{ count: post.replyCount, href: repliesHref }}
      vote={{
        amount: post.payout.amount,
        paidOut: post.payout.paidOut,
        onUpvote: requireLogin("vote"),
        onDownvote: requireLogin("vote"),
      }}
      onTip={requireLogin("tip")}
      save={{ saved: false, onToggle: requireLogin("save") }}
      onShare={() => share({ path: post.url, title: post.title })}
    />
  );
}
