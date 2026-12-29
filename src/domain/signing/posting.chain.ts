import { submitPosting, type ChainResult, type SentTransaction } from "@/chain";
import type { Session } from "@/domain/session/session";

import { recordPosting, signPosting } from "./posting.actions";
import { buildPostingOperations, type SigningAction, type SigningInput } from "./signing";

/**
 * Every posting-level action from the browser (like, vote, comment, delete, follow, join) goes
 * through here: ONE function over the one switch in src/chain (`submitPosting`).
 *
 * - A session the server signs for: our Server Action rebuilds the operations from `input` and
 *   signs them; no wallet prompt (owner's rule). Its effects are applied in the same action.
 * - Any other session: the wallet signs the operations built here by the same registry builder,
 *   then the effects are recorded on our server (best effort: the broadcast already happened).
 *
 * The caller never knows which; it gets `recorded: true` either way once the effects are applied.
 */
export async function submitPostingAction<Action extends SigningAction>(
  session: Pick<Session, "account" | "signing">,
  action: Action,
  input: SigningInput<Action>,
): Promise<ChainResult<SentTransaction>> {
  const operations = buildPostingOperations(session.account, action, input);
  if (!operations) return { ok: false, error: "failed" };
  const result = await submitPosting(session, { operations, viaServer: () => signPosting(action, input) });
  if (!result.ok) return result;
  if (!result.value.recorded) await recordPosting(action, input, result.value.txId).catch(() => undefined);
  sentListeners.forEach((listener) => listener(action));
  return result.value.recorded ? result : { ok: true, value: { ...result.value, recorded: true } };
}

const sentListeners = new Set<(action: SigningAction) => void>();

/**
 * Calls `listener` after each posting action of this tab has left for the chain and its effects
 * are recorded (the header's resource bars read again). Returns the unsubscribe.
 */
export function onPostingSent(listener: (action: SigningAction) => void): () => void {
  sentListeners.add(listener);
  return () => void sentListeners.delete(listener);
}
