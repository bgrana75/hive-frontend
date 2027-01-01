import { z } from "zod";

import { chainTimeSchema } from "@/lib/hive-time";

import type { AuthorStandingFacts, HivemindPostFacts } from "./moderation";

/**
 * A Hive API node's `bridge` post (hivemind's own API) and what the DALs and the browser's chain
 * reads (src/client-chain) derive from it: pure, the ONE copy on both sides. The reads themselves
 * are bridge.data.ts (server, through the gateway) and src/client-chain (the reader's browser).
 */

/** "1.234 HBD" → "1.234": the decimal text HafSQL's payout columns give. */
const hbdText = z.string().transform((value) => value.split(" ")[0]);

/** What we read of a bridge post (bridge.get_post, get_discussion, get_ranked_posts, get_account_posts). */
export const bridgePostSchema = z.object({
  author: z.string(),
  permlink: z.string(),
  // A root post carries neither parent field in bridge answers; its parent permlink is the category.
  parent_author: z.string().optional(),
  parent_permlink: z.string().optional(),
  category: z.string().catch(""),
  /** The community's title when the post is in one (the browser's reads show it; the server reads our community mirror). */
  community_title: z.string().nullish(),
  /** "/category/@root/permlink", with "#@author/permlink" for a reply: the only place a reply names its thread's root. */
  url: z.string().optional(),
  title: z.string().catch(""),
  body: z.string().catch(""),
  json_metadata: z.unknown(),
  created: chainTimeSchema,
  updated: chainTimeSchema,
  depth: z.number().int(),
  children: z.number().int(),
  net_rshares: z.union([z.number(), z.string()]).transform(String),
  is_paidout: z.boolean(),
  payout: z.number(),
  pending_payout_value: hbdText,
  author_reputation: z.number().catch(25),
  author_role: z.string().optional(),
  stats: z
    .object({
      hide: z.boolean().catch(false),
      gray: z.boolean().catch(false),
      is_pinned: z.boolean().optional(),
      /** Newer hivemind lists the muted reasons (ids as in MODERATION); older ones only `gray`. */
      muted_reasons: z.array(z.number().int()).optional(),
    })
    .catch({ hide: false, gray: false }),
});

export type BridgePost = z.infer<typeof bridgePostSchema>;

/** Ids of hivemind's muted reasons that are stored on the post (MODERATION bits 1, 2, 4). */
const STORED_REASON_IDS = [0, 1, 2];
const GRAY_REASON_ID = 3;
const MUTED_ROLE_REASON_ID = 4;
/** hivemind greys an author at a raw reputation of -464,800,000,000 or less: a display score of about 1. */
const GRAY_REPUTATION = 1;

/**
 * hivemind's moderation facts as the HafSQL query would select them, from what the bridge
 * reports. With `muted_reasons` the mapping is exact. Without it (older nodes) `gray` is split
 * into its causes by the author's role and reputation; the rest of a grey post counts as a
 * moderator mute. Shared mute lists are not in the bridge's answer: `listed` is unknown (false).
 */
export function bridgeModerationFacts(post: BridgePost): HivemindPostFacts & AuthorStandingFacts {
  const reasons = post.stats.muted_reasons;
  const mutedRole = post.author_role === "muted" || (reasons?.includes(MUTED_ROLE_REASON_ID) ?? false);
  const grayed = reasons ? reasons.includes(GRAY_REASON_ID) : post.stats.gray && post.author_reputation <= GRAY_REPUTATION;
  const stored = (reasons ?? []).filter((id) => STORED_REASON_IDS.includes(id)).reduce((mask, id) => mask | (1 << id), 0);
  const mutedByModerator = reasons ? stored !== 0 : post.stats.gray && !grayed && !mutedRole;
  return {
    is_muted: mutedByModerator,
    muted_reasons: stored,
    is_hidden: post.stats.hide,
    role_id: mutedRole ? -2 : null,
    is_grayed: grayed,
    listed: false,
  };
}

/**
 * The HafSQL payout columns from a bridge post: pending while unpaid, else the total paid (the
 * bridge's `payout` is the post's whole payout, pending or paid). Decimal texts, as HafSQL gives.
 */
export function bridgePayout(post: BridgePost): { pending_payout_value: string; payout: string } {
  return post.is_paidout
    ? { pending_payout_value: "0.000", payout: post.payout.toFixed(3) }
    : { pending_payout_value: post.pending_payout_value, payout: "0.000" };
}

/** The tags HafSQL keeps (`comments_table.tags`: the metadata's tag list). */
export function bridgeTags(post: BridgePost): unknown {
  const metadata = post.json_metadata;
  return typeof metadata === "object" && metadata !== null && "tags" in metadata ? metadata.tags : [];
}

/** A reply's thread root, which the bridge names only in its `url`; null for a root post (it is its own root). */
export function bridgeRoot(post: BridgePost): { author: string; permlink: string } | null {
  if (post.depth === 0) return null;
  const match = post.url?.match(/^\/[^/]+\/@([^/#]+)\/([^/#]+)/);
  return match ? { author: match[1], permlink: match[2] } : null;
}

/** `updated` when the post was edited after publishing, else null (HafSQL's `last_edited`). */
export const bridgeEditedAt = (post: BridgePost): Date | null => (post.updated.getTime() > post.created.getTime() ? post.updated : null);

/**
 * A stable stand-in for HafSQL's `comments_table.id`, which the bridge does not report: negative,
 * so it can never collide with a real id. Used only as a list key; never written to the mirror.
 */
export function bridgeSourceId(author: string, permlink: string): number {
  let hash = 0;
  for (const char of `${author}/${permlink}`) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  return -(Math.abs(hash) % 2_000_000_000) - 1;
}
