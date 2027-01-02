"use client";

import { ActionBar } from "@/components/content/action-bar";
import { useFlag } from "@/components/content/posting-provider";
import { useContentActions } from "@/components/content/use-content-actions";
import { useShare } from "@/components/content/use-share";
import { useCrossPost } from "@/components/cross-post/use-cross-post";
import { useReblogControl } from "@/components/reblog/use-reblog-control";
import { contentKey } from "@/domain/content/content";
import type { PostSummary } from "@/domain/post/post";

import { useNotInterested } from "./not-interested";

export type PostActionsProps = {
  post: Pick<PostSummary, "author" | "permlink" | "url" | "title" | "likeCount" | "replyCount" | "payout" | "reblogCount"> & Partial<Pick<PostSummary, "community">>;
  /** Where the comment count points: the post (cards) or its comment section (the post page). */
  repliesHref?: string;
};

/**
 * A post's action row (ActionBar, card variant) wired the one way (`useContentActions`): the heart
 * likes, the vote badge votes, Reblog shares it with the viewer's followers (`useReblogControl`),
 * the cross-post button shares it into another community (`useCrossPost`), Save keeps the post on the viewer's Saved page (private, optimistic), tip needs
 * login and is not built yet, share uses the share sheet, "Not interested" (logged in, not on one's
 * own post) hides the post from the viewer's feeds (`useNotInterested`). Cards and the post page both use it.
 */
export function PostActions({ post, repliesHref = post.url }: PostActionsProps) {
  const actions = useContentActions({ author: post.author.name, permlink: post.permlink }, post.likeCount, post.payout);
  const share = useShare();
  const save = useFlag("save", contentKey(post.author.name, post.permlink));
  const reblog = useReblogControl({ author: post.author.name, permlink: post.permlink }, post.reblogCount);
  const crossPost = useCrossPost(post);
  const notInterested = useNotInterested({ author: post.author.name, permlink: post.permlink });
  return (
    <ActionBar
      variant="card"
      like={actions.like}
      replies={{ count: post.replyCount, href: repliesHref }}
      vote={actions.vote}
      reblog={reblog}
      crossPost={crossPost}
      onTip={actions.onTip}
      save={{ saved: save.on, onToggle: actions.requireLogin("save", (session) => save.toggle(session)) }}
      onShare={() => share({ path: post.url, title: post.title })}
      notInterested={notInterested}
    />
  );
}
