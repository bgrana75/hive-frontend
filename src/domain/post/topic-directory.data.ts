import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { getDb } from "@/server/db";

import { IS_PUBLIC_POST, POSTS_CACHE_TAG, POSTS_WITH_COMMUNITY } from "./post.data";
import { matchTopics, type TagCount, type TopicResult } from "./topic-directory";

/**
 * Every tag on a public post in our mirror with its post count, most used first: one aggregate over
 * the mirror (IS_PUBLIC_POST, the feeds' rule; measured 65 ms for 11.5k posts and 7,346 tags on
 * 2026-12-22, so ~200 ms at 30 days), cached 10 minutes and shared by every topic search, which then
 * filters it in memory (`matchTopics`). Topic pages list every post with the tag, so the counts
 * match what a topic page shows within the cache lifetime.
 */
const TOPIC_COUNTS_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 3_600 } as const;

async function tagCounts(): Promise<TagCount[]> {
  "use cache";
  cacheLife(TOPIC_COUNTS_CACHE_LIFE);
  cacheTag(POSTS_CACHE_TAG);
  const rows = await getDb().$queryRaw<{ tag: string; posts: bigint }[]>`
    SELECT t.tag, count(*) AS posts
    FROM ${POSTS_WITH_COMMUNITY}, unnest(c.tags) AS t(tag)
    WHERE ${IS_PUBLIC_POST}
    GROUP BY t.tag
    ORDER BY posts DESC, t.tag`;
  return rows.map((row) => ({ tag: row.tag, posts: Number(row.posts) }));
}

/** Topics matching a typed text (see `matchTopics`), with their post counts. */
export async function findTopics(text: string, limit: number): Promise<TopicResult[]> {
  await connection();
  return matchTopics(await tagCounts(), text, limit);
}
