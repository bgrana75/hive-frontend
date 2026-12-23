import "server-only";

import { revalidateTag, updateTag } from "next/cache";

import { chainContentByKey, mirrorChainRecord } from "@/domain/content/content.data";

import { POSTS_CACHE_TAG, postCacheTag } from "./post.data";
import { postDigest } from "./post-publish";

/**
 * Whether a post its author just sent from here (new or edited) is on chain as sent, read from
 * HafSQL by key (one indexed lookup). When it is, the post is written to our mirror at once (the
 * ingest's own write, from the chain's data, never the browser's) and its page cache is expired,
 * so the next render shows it: the page reads the mirror first, and the light ingest pass would
 * otherwise take up to 30 s (new posts) or a full pass (edits). Server Actions only (updateTag).
 */
export async function syncPublishedPost(author: string, permlink: string, digest: string): Promise<boolean> {
  const chain = await chainContentByKey(author, permlink);
  if (!chain || chain.deleted || chain.parentAuthor !== "" || !chain.record) return false;
  if ((await postDigest(chain.record.title, chain.record.body)) !== digest) return false;
  // Read from the Hive API (HafSQL does not have it yet, or is down): its page can show it (it reads
  // the same way), but the mirror takes only HafSQL's row; the next ingest pass writes it.
  if (chain.source === "primary") await mirrorChainRecord(chain.record);
  updateTag(postCacheTag(author, permlink));
  revalidateTag(POSTS_CACHE_TAG, "max");
  return true;
}
