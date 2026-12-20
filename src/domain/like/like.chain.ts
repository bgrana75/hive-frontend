import { broadcast, postingCustomJson, type ChainResult } from "@/chain";
import { SITE } from "@/config/site";

import { LIKE_CUSTOM_ID, likeOperationJson, MAX_LIKES_PER_TRANSACTION, type LikeIntent } from "./like";

/**
 * Likes on chain (browser): builds the `like` custom_json operations (LIKES_SPEC §2) for a batch of
 * intents and sends them in ONE transaction through src/chain, so the user approves a batch once.
 */
export function likeOperations(account: string, intents: readonly LikeIntent[]) {
  return intents.map((intent) => postingCustomJson(account, LIKE_CUSTOM_ID, likeOperationJson(account, intent, SITE.hiveApp)));
}

export function broadcastLikes(account: string, intents: readonly LikeIntent[]): Promise<ChainResult<{ txId: string | null }>> {
  if (intents.length === 0 || intents.length > MAX_LIKES_PER_TRANSACTION) {
    return Promise.resolve({ ok: false, error: "failed" });
  }
  return broadcast(account, likeOperations(account, intents));
}
