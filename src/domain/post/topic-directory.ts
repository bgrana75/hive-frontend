import { foldText } from "@/lib/fold-text";

import type { TopicRef } from "./post";
import { toTopicRef } from "./topic";

/**
 * Finding topics (tags) by what was typed. Pure; the counts come from `topic-directory.data.ts`.
 */

/** A topic with how many public posts in our mirror carry it. */
export interface TopicResult extends TopicRef {
  posts: number;
}

/** A tag and its public post count, as the DAL reads them (most used first). */
export interface TagCount {
  tag: string;
  posts: number;
}

/** A TagCount with the newest of those posts (ISO 8601): the topic page's last change, for the sitemap. */
export interface TagActivity extends TagCount {
  lastPostAt: string;
}

/**
 * The tags matching a typed text, best first: tags starting with it, then tags containing it, each
 * group most used first (the list arrives in that order). A leading "#" and accents are ignored;
 * spaces count as hyphens, as in tags. At most `limit`.
 */
export function matchTopics(tags: readonly TagCount[], text: string, limit: number): TopicResult[] {
  const wanted = foldText(text.trim().replace(/^#+/, "").replace(/\s+/g, "-"));
  if (wanted === "") return [];
  const starts: TagCount[] = [];
  const contains: TagCount[] = [];
  for (const entry of tags) {
    const tag = foldText(entry.tag);
    if (tag.startsWith(wanted)) starts.push(entry);
    else if (contains.length < limit && tag.includes(wanted)) contains.push(entry);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit).map(({ tag, posts }) => ({ ...toTopicRef(tag), posts }));
}
