import "server-only";

import { z } from "zod";

import { HiveRpcError, hiveRpc } from "@/server/hive-rpc";

import { bridgePostSchema, type BridgePost } from "./bridge";

export * from "./bridge";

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
