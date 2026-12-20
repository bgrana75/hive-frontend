"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { walletLogin } from "@/chain";
import { normaliseAccountInput, type Session, type WalletProvider } from "@/domain/session/session";
import { completeWalletLogin, startWalletLogin } from "@/domain/session/session.actions";

import { useSetSession } from "./session-provider";

/** Every error the login flow can end with: server codes and chain codes, one message each (`Login.errors`). */
export const LOGIN_ERRORS = [
  "invalid-account",
  "account-not-found",
  "unsupported-authority",
  "rate-limited",
  "unavailable",
  "forbidden-origin",
  "no-challenge",
  "wrong-purpose",
  "wrong-subject",
  "expired",
  "used",
  "bad-signature",
  "insufficient-weight",
  "not-installed",
  "cancelled",
  "timeout",
  "wrong-account",
  "not-connected",
  "unsupported",
  "failed",
] as const;
export type LoginError = (typeof LOGIN_ERRORS)[number];

const asLoginError = (code: string | undefined): LoginError =>
  (LOGIN_ERRORS as readonly string[]).includes(code ?? "") ? (code as LoginError) : "failed";

export type LoginStatus =
  | { step: "idle" }
  /** Asking our server for the challenge. */
  | { step: "challenge"; provider: WalletProvider }
  /** Waiting for the wallet to sign (HiveAuth: the QR code / app link shows). */
  | { step: "wallet"; provider: WalletProvider }
  /** Our server is checking the signature. */
  | { step: "verifying"; provider: WalletProvider }
  | { step: "error"; provider: WalletProvider; error: LoginError };

/**
 * The wallet login flow (docs/AUTH.md §2): challenge from the server → signature from the wallet
 * (src/chain) → verification and session on the server. On success the session is set for the
 * page at once and the server-rendered parts refresh.
 */
export function useWalletLogin(onSuccess: (session: Session) => void) {
  const router = useRouter();
  const setSession = useSetSession();
  const [status, setStatus] = useState<LoginStatus>({ step: "idle" });

  const login = useCallback(
    async (input: string, provider: WalletProvider) => {
      const account = normaliseAccountInput(input);
      const fail = (error: string | undefined) => setStatus({ step: "error", provider, error: asLoginError(error) });
      setStatus({ step: "challenge", provider });
      const challenge = await startWalletLogin({ account, provider });
      if (!challenge.success) return fail(challenge.error);

      setStatus({ step: "wallet", provider });
      const proof = await walletLogin(provider, account, challenge.data.message);
      if (!proof.ok) return fail(proof.error);

      setStatus({ step: "verifying", provider });
      const done = await completeWalletLogin({ signature: proof.value.signature, provider });
      if (!done.success) return fail(done.error);

      setStatus({ step: "idle" });
      setSession(done.data);
      router.refresh();
      onSuccess(done.data);
    },
    [router, setSession, onSuccess],
  );

  const reset = useCallback(() => setStatus({ step: "idle" }), []);
  return { status, login, reset };
}
