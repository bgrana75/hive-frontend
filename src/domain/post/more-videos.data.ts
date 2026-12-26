import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { Prisma } from "@/generated/prisma/client";

import { moreVideosOf } from "./more-videos";
import { VIDEO_POSTS, type PostSummary } from "./post";
import { getPostFeed, newPage, POSTS_CACHE_TAG, scopeFilter } from "./post.data";

/** An author's or a community's newest videos change when they post: a few minutes is fresh enough for a side list. */
const MORE_VIDEOS_CACHE_LIFE = { stale: 60, revalidate: 300, expire: 1_800 } as const;

/**
 * The watch page's "More videos" for `post` (`moreVideosOf`): from OUR mirror only, never 3Speak.
 * Three bounded reads, each cached across requests and shared by every page that asks: the author's
 * newest videos (the `(author, created_at)` index), the community's (`(community, created_at)`), and
 * the first page of Hot videos (the Videos view's own cached page).
 */
export async function getMoreVideos(post: Pick<PostSummary, "author" | "permlink" | "community">): Promise<PostSummary[]> {
  const [author, community, hot] = await Promise.all([
    newestVideos("author", post.author.name),
    post.community ? newestVideos("community", post.community.name) : [],
    getPostFeed("hot", null, VIDEO_POSTS).then((page) => page.posts),
  ]);
  return moreVideosOf({ author: post.author.name, permlink: post.permlink }, { author, community, hot });
}

async function newestVideos(by: "author" | "community", name: string): Promise<PostSummary[]> {
  "use cache";
  cacheLife(MORE_VIDEOS_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const narrowed = by === "author" ? Prisma.sql`AND c.author = ${name}` : Prisma.sql`AND c.community = ${name}`;
  const page = await newPage(null, Prisma.sql`${scopeFilter(VIDEO_POSTS)} ${narrowed}`);
  return page.posts;
}
