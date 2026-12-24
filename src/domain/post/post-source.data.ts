import "server-only";

import { z } from "zod";

import { getCommunity } from "@/domain/community/community.data";
import { toCommunityRef } from "@/domain/community/community";
import { communityOf } from "@/domain/content/content";
import { isPermlink } from "@/domain/content/hive-identifiers";
import { ownVideoOf, videoDescription } from "@/domain/media/video-upload";
import { hiveRpc } from "@/server/hive-rpc";

import { currentCover, editableTags, type EditablePost } from "./post-operation";

const contentSchema = z.object({
  author: z.string(),
  permlink: z.string(),
  parent_author: z.string(),
  parent_permlink: z.string(),
  title: z.string(),
  body: z.string(),
  json_metadata: z.string(),
});

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * One of `account`'s own root posts as the composer edits it, read from a Hive API node (fresh
 * right after an earlier edit, which HafSQL may not have yet). Null when it does not exist, is not
 * theirs, or is a reply. Throws when no node answers.
 */
export async function getEditablePost(account: string, permlink: string): Promise<EditablePost | null> {
  if (!isPermlink(permlink)) return null;
  const content = await hiveRpc.call("condenser_api.get_content", [account, permlink], contentSchema, { timeoutMs: 6_000 });
  if (content.author !== account || content.permlink !== permlink || content.parent_author !== "") return null;
  const name = communityOf(content.parent_permlink);
  const metadata = parseJson(content.json_metadata);
  const rawTags = typeof metadata === "object" && metadata !== null && "tags" in metadata ? metadata.tags : [];
  const community = name === null ? null : ((await getCommunity(name).catch(() => null)) ?? toCommunityRef(name, null));
  // A post carrying the author's own 3Speak upload is edited as its description; the edit keeps the block.
  const video = ownVideoOf(metadata, account);
  return {
    permlink,
    title: content.title,
    body: video ? videoDescription(account, video.asset, content.body) : content.body,
    tags: editableTags(rawTags, name),
    category: content.parent_permlink,
    community: community === null ? null : toCommunityRef(community.name, community.title),
    cover: currentCover(metadata, content.body, video?.thumbnail ?? null),
    video,
  };
}
