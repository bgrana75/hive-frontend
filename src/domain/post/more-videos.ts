import type { PostSummary } from "./post";

/** How many "More videos" a watch page lists, and how many come from each nearer source at most. */
export const MORE_VIDEOS = { total: 12, perAuthor: 4, perCommunity: 4 } as const;

/**
 * The watch page's "More videos" (docs/UI_DESIGN.md "Watch page"): the same author's videos first,
 * then the same community's, then Hot videos, each post once, never the page's own post, at most
 * `MORE_VIDEOS.total`. Pure: the lists come from the mirror (`getMoreVideos`).
 */
export function moreVideosOf(
  current: { author: string; permlink: string },
  lists: { author: readonly PostSummary[]; community: readonly PostSummary[]; hot: readonly PostSummary[] },
): PostSummary[] {
  const taken = new Set([`${current.author}/${current.permlink}`]);
  const out: PostSummary[] = [];
  const add = (posts: readonly PostSummary[], limit: number) => {
    let added = 0;
    for (const post of posts) {
      if (out.length >= MORE_VIDEOS.total || added >= limit) return;
      const key = `${post.author.name}/${post.permlink}`;
      if (taken.has(key) || post.video === null) continue;
      taken.add(key);
      out.push(post);
      added += 1;
    }
  };
  add(lists.author, MORE_VIDEOS.perAuthor);
  add(lists.community, MORE_VIDEOS.perCommunity);
  add(lists.hot, MORE_VIDEOS.total);
  return out;
}
