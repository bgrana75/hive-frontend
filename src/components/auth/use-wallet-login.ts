"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { walletLogin } from "@/chain";
import { completeLink, startLink } from "@/domain/account-link/account-link.actions";
import { normaliseAccountInput, type Session, type WalletProvider } from "@/domain/session/session";
import { completeWalletLogin, refreshViewer, startWalletLogin } from "@/domain/session/session.actions";

import { useSetSession, useSetViewer } from "./session-provider";

/** Every error the login and link flows can end with: server codes and chain codes, one message each (`Login.errors`). */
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
  // Linking a Hive account to a Google sign-in (src/domain/account-link).
  "google-already-linked",
  "account-linked-elsewhere",
  "email-alias-in-use",
  "reauth-required",
  "creation-pending",
  "not-google",
  "not-logged-in",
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

/** What a wallet proof does with the account once our server has verified the signature. */
export type ProofPurpose = "login" | "link";

type ServerResult<T> = { success: true; data: T } | { success: false; error: string };

/**
 * A signed challenge, the one way to prove control of a Hive account (docs/AUTH.md §3): challenge
 * from the server → signature from the wallet (src/chain `walletLogin`) → verification on the
 * server. `start` and `complete` are the purpose's two Server Actions; `done` runs after success.
 */
function useWalletProof<T>(
  start: (account: string, provider: WalletProvider) => Promise<ServerResult<{ message: string }>>,
  complete: (signature: string, provider: WalletProvider) => Promise<ServerResult<T>>,
  done: (result: T) => Promise<void> | void,
) {
  const [status, setStatus] = useState<LoginStatus>({ step: "idle" });

  const prove = useCallback(
    async (input: string, provider: WalletProvider) => {
      const account = normaliseAccountInput(input);
      const fail = (error: string | undefined) => setStatus({ step: "error", provider, error: asLoginError(error) });
      setStatus({ step: "challenge", provider });
      const challenge = await start(account, provider);
      if (!challenge.success) return fail(challenge.error);

      setStatus({ step: "wallet", provider });
      const proof = await walletLogin(provider, account, challenge.data.message);
      if (!proof.ok) return fail(proof.error);

      setStatus({ step: "verifying", provider });
      const verified = await complete(proof.value.signature, provider);
      if (!verified.success) return fail(verified.error);

      setStatus({ step: "idle" });
      await done(verified.data);
    },
    [start, complete, done],
  );

  const reset = useCallback(() => setStatus({ step: "idle" }), []);
  return { status, prove, reset };
}

const startLogin = (account: string, provider: WalletProvider) => startWalletLogin({ account, provider });
const completeLogin = (signature: string, provider: WalletProvider) => completeWalletLogin({ signature, provider });
const startLinking = (account: string) => startLink({ account });
const completeLinking = (signature: string) => completeLink({ signature });

/**
 * The wallet login flow (docs/AUTH.md §2): on success the session is set for the page at once and
 * the server-rendered parts refresh.
 */
export function useWalletLogin(onSuccess: (session: Session) => void) {
  const router = useRouter();
  const setSession = useSetSession();
  const done = useCallback(
    (session: Session) => {
      setSession(session);
      router.refresh();
      onSuccess(session);
    },
    [router, setSession, onSuccess],
  );
  const { status, prove, reset } = useWalletProof(startLogin, completeLogin, done);
  return { status, login: prove, reset };
}

/**
 * Linking the signed-in Google account to a Hive account (docs/AUTH.md §3): the same proof with
 * purpose "link". On success the viewer is read again (the session now acts for the account).
 */
export function useLinkAccount(onSuccess: (account: string) => void) {
  const router = useRouter();
  const setViewer = useSetViewer();
  const done = useCallback(
    async ({ account }: { account: string }) => {
      const viewer = await refreshViewer();
      if (viewer.success) setViewer(viewer.data);
      router.refresh();
      onSuccess(account);
    },
    [router, setViewer, onSuccess],
  );
  const { status, prove, reset } = useWalletProof(startLinking, completeLinking, done);
  return { status, login: prove, reset };
}
