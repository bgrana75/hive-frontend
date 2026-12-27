import "server-only";

import { z } from "zod";

import { HiveRpcError, hiveRpc } from "@/server/hive-rpc";
import { chainTimeSchema } from "@/lib/hive-time";

import type { AuthorStandingFacts, HivemindPostFacts } from "./moderation.data";

/**
 * Hive comments (posts, snaps, replies) read from a Hive API node's `bridge` API: the fallback when
 * HafSQL cannot answer, and the reader of content published a moment ago (src/server/hafsql/fallback.ts).
 * The bridge is hivemind's own API, so it serves the same rows HafSQL's hivemind tables hold, as
 * JSON. The DALs turn a bridge post into the row their HafSQL query would give, so each entity
 * keeps its ONE mapper. Calls are keyed and bounded (shared public nodes).
 */

/** Per node; the gateway tries up to three nodes, so a call is bounded at about 3 × this. */
export const BRIDGE_TIMEOUT_MS = 3_000;
export const BRIDGE_OPTIONS = { timeoutMs: BRIDGE_TIMEOUT_MS } as const;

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

/**
 * hivemind's "Post a/b does not exist", "account does not exist", "community not found" / "given
 * community name is not valid" (JSON-RPC -32602): an unknown key, not a failure.
 */
export const isUnknownOnChain = (error: unknown) =>
  error instanceof HiveRpcError && error.kind === "rpc" && /does not exist|not found|name is not valid/i.test(error.message);

/** One comment by key, or null when it does not exist (or was deleted). Throws when no node answers. */
export async function readBridgePost(author: string, permlink: string): Promise<BridgePost | null> {
  try {
    return await hiveRpc.call("bridge.get_post", { author, permlink }, bridgePostSchema, BRIDGE_OPTIONS);
  } catch (error) {
    if (isUnknownOnChain(error)) return null;
    throw error;
  }
}

/** Keys per fallback batch: a page of cards (profile tabs ask for 21, likes for 20, pins 5). */
export const BRIDGE_MAX_KEYS = 25;
/** Calls in flight at once for a batch, so one page never floods a public node. */
const BRIDGE_CONCURRENCY = 5;

/** Comments by key (`readBridgePost` each, at most BRIDGE_MAX_KEYS, a few at a time). Missing keys are left out. */
export async function readBridgePosts(keys: readonly { author: string; permlink: string }[]): Promise<BridgePost[]> {
  const queue = keys.slice(0, BRIDGE_MAX_KEYS);
  const found: BridgePost[] = [];
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const post = await readBridgePost(key.author, key.permlink);
      if (post) found.push(post);
    }
  };
  await Promise.all(Array.from({ length: Math.min(BRIDGE_CONCURRENCY, queue.length) }, worker));
  return found;
}

/**
 * A whole discussion under `author/permlink`, keyed `author/permlink` (the anchor included). The
 * bridge returns every reply at every depth with no limit, so callers check the anchor's
 * `children` first and never ask for a thread larger than they would read from HafSQL.
 */
export async function readBridgeDiscussion(author: string, permlink: string): Promise<Record<string, BridgePost> | null> {
  try {
    return await hiveRpc.call("bridge.get_discussion", { author, permlink }, z.record(z.string(), bridgePostSchema), {
      timeoutMs: BRIDGE_TIMEOUT_MS * 2,
    });
  } catch (error) {
    if (isUnknownOnChain(error)) return null;
    throw error;
  }
}

/**
 * An account's newest posts (`sort` "posts": root posts; "comments": its replies), at most `limit`
 * (the bridge caps it at 20). One page only: the fallback never pages through an account.
 */
export async function readBridgeAccountPosts(account: string, sort: "posts" | "comments", limit: number): Promise<BridgePost[]> {
  return hiveRpc.call("bridge.get_account_posts", { account, sort, limit: Math.min(limit, 20) }, z.array(bridgePostSchema), BRIDGE_OPTIONS);
}

/** The most posts one `bridge.get_ranked_posts` answer may hold (hivemind asserts `limit` in [1, 20]). */
export const BRIDGE_RANKED_MAX = 20;

/**
 * A community's or a tag's root posts, newest first (`bridge.get_ranked_posts`, sort "created"),
 * starting after `start` (the last key shown; null from the newest), at most `limit`. One call:
 * the fallback of a community's or topic's New past the mirror. An unknown community or tag is
 * an empty list.
 */
export async function readBridgeRankedPosts(
  tag: string,
  start: { author: string; permlink: string } | null,
  limit: number,
): Promise<BridgePost[]> {
  const params = {
    sort: "created",
    tag,
    limit: Math.min(limit, BRIDGE_RANKED_MAX),
    ...(start ? { start_author: start.author, start_permlink: start.permlink } : {}),
  };
  try {
    return await hiveRpc.call("bridge.get_ranked_posts", params, z.array(bridgePostSchema), BRIDGE_OPTIONS);
  } catch (error) {
    if (isUnknownOnChain(error)) return [];
    throw error;
  }
}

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
