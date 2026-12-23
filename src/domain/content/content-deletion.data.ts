import "server-only";

import { z } from "zod";

import { deletionBlockOf, type DeletionBlock } from "@/domain/comment/comment-operation";
import { isPermlink } from "@/domain/content/hive-identifiers";
import { chainTimeSchema } from "@/lib/hive-time";
import { hiveRpc } from "@/server/hive-rpc";

import { isUnknownOnChain } from "./bridge.data";

/** What `condenser_api.get_content` tells about deleting a comment. */
const contentSchema = z.object({
  author: z.string(),
  permlink: z.string(),
  root_author: z.string(),
  root_permlink: z.string(),
  children: z.number().int(),
  net_rshares: z.union([z.number(), z.string()]).transform(Number),
  /** "1969-12-31T23:59:59" until the payout is done. */
  last_payout: chainTimeSchema,
});

/** Whether one of the viewer's own posts or snaps can be deleted now, and the thread root its `delete_comment` input names. */
export interface ContentDeletion {
  block: DeletionBlock | null;
  root: { author: string; permlink: string };
}

/**
 * Whether `account`'s own comment (a root post or a snap) can be deleted right now, read fresh from
 * a Hive API node (the chain's own state: hivemind and the mirror lag, and the mirror has no net
 * votes). Null when it does not exist. Throws when no node answers; the chain stays the final word.
 */
export async function getContentDeletion(account: string, permlink: string): Promise<ContentDeletion | null> {
  if (!isPermlink(permlink)) return null;
  let content: z.infer<typeof contentSchema>;
  try {
    content = await hiveRpc.call("condenser_api.get_content", [account, permlink], contentSchema, { timeoutMs: 6_000 });
  } catch (error) {
    if (isUnknownOnChain(error)) return null;
    throw error;
  }
  // A deleted or never-written comment comes back as an empty object on some nodes.
  if (content.author !== account || content.permlink !== permlink) return null;
  return {
    block: deletionBlockOf({ replyCount: content.children, netRshares: content.net_rshares, paidOut: content.last_payout.getUTCFullYear() > 1970 }),
    root: { author: content.root_author, permlink: content.root_permlink },
  };
}
