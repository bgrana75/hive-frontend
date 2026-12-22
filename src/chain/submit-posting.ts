import type { Session } from "@/domain/session/session";
import type { PostingOperation } from "@/lib/hive-operations";

import { chainErrorFromServer, SERVER_FALLBACK_ERRORS, type ChainResult } from "./errors";

/** A transaction that left for the chain: its id when known, and whether our server already recorded it. */
export interface SentTransaction {
  txId: string | null;
  /** True when our server signed and broadcast it and stored its effects itself (pending likes). */
  recorded?: boolean;
}

/** What a Server Action that signs on the server returns (CLAUDE.md §7). */
export type ServerSignResult = { success: true; data: { txId: string } } | { success: false; error: string };

export interface SubmitPostingDeps {
  broadcast: (account: string, operations: PostingOperation[]) => Promise<ChainResult<SentTransaction>>;
  isWalletConnected: (account: string) => Promise<boolean>;
}

export type SubmitPosting = (
  session: Pick<Session, "account" | "signing">,
  request: { operations: PostingOperation[]; viaServer: () => Promise<ServerSignResult> },
) => Promise<ChainResult<SentTransaction>>;

/**
 * The ONE switch for posting-level actions (docs/AUTH.md §2, §9), built on the gateway's wallet
 * functions. A session whose `signing` is "server" goes to `viaServer` (a Server Action that builds
 * the operations itself from the same validated input and signs with the app account's key; it
 * never receives `operations`). Any other session signs `operations` in its wallet. When the server
 * refuses because server signing is not available for this user right now (authority revoked, kill
 * switch), the wallet is used instead if it is connected to the account; otherwise the clear error
 * is returned. Never silent, never throws.
 */
export function createSubmitPosting({ broadcast, isWalletConnected }: SubmitPostingDeps): SubmitPosting {
  return async (session, { operations, viaServer }) => {
    if (session.signing !== "server") return broadcast(session.account, operations);
    let result: ServerSignResult;
    try {
      result = await viaServer();
    } catch {
      return { ok: false, error: "failed" };
    }
    if (result.success) return { ok: true, value: { txId: result.data.txId, recorded: true } };
    const error = chainErrorFromServer(result.error);
    if (SERVER_FALLBACK_ERRORS.has(error) && (await isWalletConnected(session.account))) {
      return broadcast(session.account, operations);
    }
    return { ok: false, error };
  };
}
