import type { ChainResult, SentTransaction } from "@/chain";
import type { Session } from "@/domain/session/session";
import { submitPostingAction } from "@/domain/signing/posting.chain";

import { MAX_LIKES_PER_TRANSACTION, type LikeIntent } from "./like";

/**
 * Likes on chain (browser): one batch of intents in ONE transaction, through the one posting
 * switch (`submitPostingAction`): signed in the user's wallet (the user approves a batch once) or
 * by our server when the session signs by server, and recorded as pending either way. The caller
 * does not know which.
 */
export function sendLikes(session: Pick<Session, "account" | "signing">, intents: readonly LikeIntent[]): Promise<ChainResult<SentTransaction>> {
  if (intents.length === 0 || intents.length > MAX_LIKES_PER_TRANSACTION) {
    return Promise.resolve({ ok: false, error: "failed" });
  }
  return submitPostingAction(session, "like", { intents: [...intents] });
}
