"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { broadcastWithActiveKey, type ChainErrorCode } from "@/chain";
import type { WalletProvider } from "@/domain/session/session";
import type { WalletBalances } from "@/domain/wallet/wallet";
import { loadMyWallet, refreshWallet } from "@/domain/wallet/wallet.actions";
import type { Review } from "@/domain/wallet/wallet-review";
import type { ActiveKeyDialogOperation } from "@/lib/hive-operations";

import { ensureWalletFor } from "./wallet-connection";

/** What will be signed, and its review read from that same operation (wallet-review.ts). */
export interface WalletPlan {
  operation: ActiveKeyDialogOperation;
  review: Review;
}

export type WalletFlowState =
  | { step: "idle" }
  | { step: "loading" }
  /** The account's balances could not be read: nothing can be prepared. */
  | { step: "unavailable" }
  /** No wallet connected to the account in this browser: choose one (`plan` continues after connecting). */
  | {
      step: "connect";
      busy: WalletProvider | null;
      error: ChainErrorCode | null;
      plan: WalletPlan | null;
    }
  | { step: "form" }
  | { step: "review"; plan: WalletPlan }
  /** The wallet is asked to sign with the active key. */
  | { step: "signing"; plan: WalletPlan }
  | { step: "done"; plan: WalletPlan; txId: string | null }
  | { step: "error"; plan: WalletPlan; error: ChainErrorCode };

/** When the balances are read again after a transaction: after the next block, and once more. */
const REFRESH_AFTER_MS = [3_500, 10_000];

/** What the wallet sent: the operation signed and its transaction id (when the wallet gave one). */
export interface SentAction {
  operation: ActiveKeyDialogOperation;
  txId: string | null;
}

export interface WalletActionOptions {
  /** Money actions read the account's balances first and again after sending; governance votes need none. */
  needsBalances: boolean;
  /** Called once the transaction is sent (the governance lists update from it). */
  onDone?: (sent: SentAction) => void;
}

/**
 * The flow of every active-key action, money and governance votes (docs/AUTH.md §2: always the
 * user's own wallet): read the account's balances (money only) → make sure a wallet is connected to
 * THIS account (else choose one; another account is refused) → the form → the review → the wallet
 * signs → the transaction id, and the balances are read again. Nothing here ever reaches our
 * server's signer.
 */
export function useWalletAction(account: string | null, open: boolean, seed: WalletBalances | null, { needsBalances, onDone }: WalletActionOptions = { needsBalances: true }) {
  const [state, setState] = useState<WalletFlowState>({ step: "idle" });
  const [wallet, setWallet] = useState<WalletBalances | null>(seed);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (!open || !account) return;
    let cancelled = false;
    const start = async () => {
      setState({ step: "loading" });
      const [loaded, ready] = await Promise.all([
        !needsBalances ? Promise.resolve(null) : seed && seed.account === account ? Promise.resolve({ success: true as const, data: seed }) : loadMyWallet(),
        ensureWalletFor(account),
      ]);
      if (cancelled) return;
      if (loaded) {
        if (!loaded.success || loaded.data.account !== account) return setState({ step: "unavailable" });
        setWallet(loaded.data);
      }
      setState(
        ready.ok
          ? { step: "form" }
          : {
              step: "connect",
              busy: null,
              error: ready.error === "choose" ? null : ready.error,
              plan: null,
            },
      );
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, [open, account, seed, needsBalances]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const connect = useCallback(
    async (provider: WalletProvider) => {
      if (!account || state.step !== "connect") return;
      const { plan } = state;
      setState({ step: "connect", busy: provider, error: null, plan });
      const ready = await ensureWalletFor(account, provider);
      if (!ready.ok)
        return setState({
          step: "connect",
          busy: null,
          error: ready.error === "choose" ? null : ready.error,
          plan,
        });
      setState(plan ? { step: "review", plan } : { step: "form" });
    },
    [account, state],
  );

  const review = useCallback((plan: WalletPlan) => setState({ step: "review", plan }), []);
  const back = useCallback(() => setState({ step: "form" }), []);

  const confirm = useCallback(async () => {
    if (!account || (state.step !== "review" && state.step !== "error")) return;
    const { plan } = state;
    const ready = await ensureWalletFor(account);
    if (!ready.ok) return setState({ step: "connect", busy: null, error: null, plan });
    setState({ step: "signing", plan });
    const sent = await broadcastWithActiveKey(account, [plan.operation]);
    if (!sent.ok) return setState({ step: "error", plan, error: sent.error });
    setState({ step: "done", plan, txId: sent.value.txId });
    if (needsBalances) timers.current = REFRESH_AFTER_MS.map((ms) => setTimeout(() => void refreshWallet(), ms));
    onDone?.({ operation: plan.operation, txId: sent.value.txId });
  }, [account, state, needsBalances, onDone]);

  return { state, wallet, connect, review, back, confirm };
}
