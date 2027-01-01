import type { ReactNode } from "react";

import { CommentSection } from "@/components/comment/comment-section";
import { NavSection } from "@/components/shell/nav-location";
import { SnapDetail } from "@/components/snap/snap-detail";
import { SnapPageHeader } from "@/components/snap/snap-page-header";
import type { CommentSort } from "@/domain/comment/comment";
import { contentKey } from "@/domain/content/content";
import type { Permalink } from "@/domain/post/permalink";
import { postLayoutOf, type PostDetail as PostDetailDto } from "@/domain/post/post";

import { PendingPostSwitch } from "./pending-post";
import { COMMENTS_ID, PostDetail } from "./post-detail";
import { PostPageHeader } from "./post-page-header";
import { PostWatch } from "./post-watch";

type Anchor = { author: string; permlink: string };

export interface PermalinkThread {
  anchor: Anchor;
  sort: CommentSort;
  /** On a reply's permalink: its key (highlighted) and the full discussion's URL. */
  focus: { key: string; postUrl: string } | null;
}

/**
 * The ONE main column of a permalink (`/@author/permlink`): a post (article or watch layout) or a
 * snap, with the comment section under it. The thread (`thread`) and a watch page's "More videos"
 * (`more`) are passed in, because the server page reads them on the server and the browser view
 * (`BrowserPermalink`) in the browser; everything else is the same markup on both sides.
 */
export function PermalinkView({
  permalink,
  sort,
  thread,
  more,
  structuredData,
}: {
  permalink: Permalink;
  sort: CommentSort;
  thread: (props: PermalinkThread) => ReactNode;
  more?: (post: PostDetailDto) => ReactNode;
  structuredData?: (post: PostDetailDto) => ReactNode;
}) {
  if (permalink.kind === "snap") {
    const { snap, focus } = permalink.page;
    const root = { author: snap.author.name, permlink: snap.permlink };
    return (
      <>
        <NavSection section="snaps" />
        <SnapPageHeader rootUrl={focus ? snap.url : null} />
        <SnapDetail snap={snap} repliesId={COMMENTS_ID} />
        <CommentSection root={root} total={snap.replyCount} sort={sort}>
          {thread({ anchor: focus ?? root, sort, focus: focus ? { key: contentKey(focus.author, focus.permlink), postUrl: snap.url } : null })}
        </CommentSection>
      </>
    );
  }
  const { post, focus } = permalink.page;
  const root = { author: post.author.name, permlink: post.permlink };
  return (
    <>
      {focus || !structuredData ? null : structuredData(post)}
      <PostPageHeader community={post.community} rootUrl={focus ? post.url : null} />
      <PendingPostSwitch state="found" url={post.url}>
        {post.video && postLayoutOf(post) === "watch" ? (
          <>
            <NavSection section="videos" />
            <PostWatch post={{ ...post, video: post.video }} more={more?.(post)} />
          </>
        ) : (
          <PostDetail post={post} />
        )}
      </PendingPostSwitch>
      <CommentSection root={root} total={post.replyCount} sort={sort}>
        {thread({ anchor: focus ?? root, sort, focus: focus ? { key: contentKey(focus.author, focus.permlink), postUrl: post.url } : null })}
      </CommentSection>
    </>
  );
}
