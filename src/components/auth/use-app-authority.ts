"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { broadcastWithActiveKey, connectWallet, isWalletConnected, type ChainErrorCode } from "@/chain";
import { confirmAuthorityChange, prepareAuthorityChange } from "@/domain/app-authority/app-authority.actions";
import type { AuthorityChange } from "@/domain/app-authority/app-authority";
import type { WalletProvider } from "@/domain/session/session";
import { refreshViewer } from "@/domain/session/session.actions";

import { useSetViewer } from "./session-provider";

/** Checks after the wallet sent the change, until a block includes it (Hive: a block every 3 s). */
const CONFIRM_ATTEMPTS = 6;
const CONFIRM_INTERVAL_MS = 3_000;

/** Every way a grant or revoke can end without success; one message each (`Authority.errors`). */
export const AUTHORITY_ERRORS = [
  "not-linked",
  "reauth-required",
  "account-not-found",
  "too-many-entries",
  "threshold-too-high",
  "would-lock-account",
  "invalid-authority",
  "unavailable",
  "forbidden-origin",
  "not-logged-in",
  "invalid-input",
  "not-confirmed",
  "cancelled",
  "timeout",
  "not-installed",
  "wrong-account",
  "not-connected",
  "unsupported",
  "rc-exhausted",
  "failed",
] as const;
export type AuthorityError = (typeof AUTHORITY_ERRORS)[number];

const asAuthorityError = (code: string | ChainErrorCode | undefined): AuthorityError =>
  (AUTHORITY_ERRORS as readonly string[]).includes(code ?? "") ? (code as AuthorityError) : "failed";

export type AuthorityStatus =
  | { step: "idle" }
  | { step: "preparing"; change: AuthorityChange }
  /** The wallet is not connected to the account in this browser: the user picks one. */
  | { step: "connect"; change: AuthorityChange }
  /** The wallet is asked to sign with the ACTIVE key. */
  | { step: "wallet"; change: AuthorityChange }
  /** Waiting for the chain to include the change. */
  | { step: "confirming"; change: AuthorityChange }
  | { step: "done"; change: AuthorityChange }
  | { step: "error"; change: AuthorityChange; error: AuthorityError };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Granting or revoking the app account's posting authority (docs/AUTH.md §9): our server builds
 * the operation from the account's current authority, the user's own wallet signs it with the
 * ACTIVE key (src/chain), then the page waits for the chain and reads the new state. `account` is
 * the account to change: the session's (grant) or one just unlinked (revoke).
 */
export function useAppAuthority(account: string | null) {
  const router = useRouter();
  const setViewer = useSetViewer();
  const [status, setStatus] = useState<AuthorityStatus>({ step: "idle" });

  const run = useCallback(
    async (change: AuthorityChange, provider?: WalletProvider) => {
      if (!account) return;
      const fail = (error: string | undefined) => setStatus({ step: "error", change, error: asAuthorityError(error) });
      const finish = async () => {
        const viewer = await refreshViewer();
        if (viewer.success) setViewer(viewer.data);
        router.refresh();
        setStatus({ step: "done", change });
      };

      setStatus({ step: "preparing", change });
      const prepared = await prepareAuthorityChange({ change, account });
      if (!prepared.success) return fail(prepared.error);
      if (prepared.data.kind === "unchanged") {
        await confirmAuthorityChange({ change, account });
        return finish();
      }

      if (!(await isWalletConnected(account))) {
        if (!provider) return setStatus({ step: "connect", change });
        const connected = await connectWallet(provider, account);
        if (!connected.ok) return fail(connected.error);
      }
      setStatus({ step: "wallet", change });
      const sent = await broadcastWithActiveKey(account, [prepared.data.operation]);
      if (!sent.ok) return fail(sent.error);

      setStatus({ step: "confirming", change });
      const expected = change === "grant" ? "granted" : "missing";
      for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
        await sleep(CONFIRM_INTERVAL_MS);
        const confirmed = await confirmAuthorityChange({ change, account });
        if (confirmed.success && confirmed.data.status === expected) return finish();
      }
      fail("not-confirmed");
    },
    [account, router, setViewer],
  );

  const reset = useCallback(() => setStatus({ step: "idle" }), []);
  return { status, run, reset };
}
