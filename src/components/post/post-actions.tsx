"use client";

import { ActionBar } from "@/components/content/action-bar";
import { useContentActions } from "@/components/content/use-content-actions";
import { useShare } from "@/components/content/use-share";
import type { PostSummary } from "@/domain/post/post";

export type PostActionsProps = {
  post: Pick<PostSummary, "author" | "permlink" | "url" | "title" | "likeCount" | "replyCount" | "payout">;
  /** Where the comment count points: the post (cards) or its comment section (the post page). */
  repliesHref?: string;
};

/**
 * A post's action row (ActionBar, card variant) wired the one way (`useContentActions`): the heart
 * likes, vote, tip and save need login and are not built yet, share uses the share sheet. Cards and
 * the post page both use it.
 */
export function PostActions({ post, repliesHref = post.url }: PostActionsProps) {
  const actions = useContentActions({ author: post.author.name, permlink: post.permlink }, post.likeCount);
  const share = useShare();
  return (
    <ActionBar
      variant="card"
      like={actions.like}
      replies={{ count: post.replyCount, href: repliesHref }}
      vote={{
        amount: post.payout.amount,
        paidOut: post.payout.paidOut,
        onUpvote: actions.onVote,
        onDownvote: actions.onVote,
      }}
      onTip={actions.onTip}
      save={{ saved: false, onToggle: actions.onSave }}
      onShare={() => share({ path: post.url, title: post.title })}
    />
  );
}
