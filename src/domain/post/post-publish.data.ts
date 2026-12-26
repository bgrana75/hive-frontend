import "server-only";

import { chainContentByKey, mirrorChainRecord } from "@/domain/content/content.data";
import { indexOwnReblog } from "@/domain/reblog/reblog.data";
import { createLogger } from "@/server/logger";

import { invalidatePost } from "./post.data";
import { postDigest } from "./post-publish";

/**
 * Whether a post its author just sent from here (new or edited) is on chain as sent, read from
 * HafSQL by key (one indexed lookup). When it is, the post is written to our mirror at once (the
 * ingest's own write, from the chain's data, never the browser's) and its page cache is expired,
 * so the next render shows it: the page reads the mirror first, and the light ingest pass would
 * otherwise take up to 30 s (new posts) or a full pass (edits). A new community post's own reblog
 * ("Also show on my blog", in the same transaction) is indexed at the same time (`indexOwnReblog`),
 * so the author's Blog view has it too; if that read fails, the light pass indexes it. Server Actions
 * only (updateTag).
 */

const log = createLogger("post-publish");
export async function syncPublishedPost(author: string, permlink: string, digest: string): Promise<boolean> {
  const chain = await chainContentByKey(author, permlink);
  if (!chain || chain.deleted || chain.parentAuthor !== "" || !chain.record) return false;
  if ((await postDigest(chain.record.title, chain.record.body)) !== digest) return false;
  // Read from the Hive API (HafSQL does not have it yet, or is down): its page can show it (it reads
  // the same way), but the mirror takes only HafSQL's row; the next ingest pass writes it.
  if (chain.source === "primary") {
    await mirrorChainRecord(chain.record);
    if (chain.record.community !== null && chain.editedAt === null) await indexOwnReblogQuietly(author, permlink);
  }
  invalidatePost(author, permlink, "soon");
  return true;
}

async function indexOwnReblogQuietly(author: string, permlink: string): Promise<void> {
  try {
    await indexOwnReblog(author, permlink);
  } catch (error) {
    log.error(`indexOwnReblog failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
}
