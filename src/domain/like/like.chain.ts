import { submitPosting, type ChainResult, type SentTransaction } from "@/chain";
import { SITE } from "@/config/site";
import type { Session } from "@/domain/session/session";

import { likeOperations, MAX_LIKES_PER_TRANSACTION, type LikeIntent } from "./like";
import { sendLikesSignedByServer } from "./like.actions";

/**
 * Likes on chain (browser): one batch of intents in ONE transaction, through the one switch in
 * src/chain (`submitPosting`): signed in the user's wallet (the user approves a batch once), or by
 * our server when the session signs by server. The caller does not know which.
 */
export function sendLikes(session: Pick<Session, "account" | "signing">, intents: readonly LikeIntent[]): Promise<ChainResult<SentTransaction>> {
  if (intents.length === 0 || intents.length > MAX_LIKES_PER_TRANSACTION) {
    return Promise.resolve({ ok: false, error: "failed" });
  }
  return submitPosting(session, {
    operations: likeOperations(session.account, intents, SITE.hiveApp),
    viaServer: () => sendLikesSignedByServer({ intents: [...intents] }),
  });
}
