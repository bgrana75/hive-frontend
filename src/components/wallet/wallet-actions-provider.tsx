"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { useSession } from "@/components/auth/session-provider";
import type { WalletBalances } from "@/domain/wallet/wallet";

import type { SentAction } from "./use-wallet-action";
import { WalletActionDialog } from "./wallet-action-dialog";
import type { WalletActionRequest } from "./wallet-forms";

export interface WalletActionOpenOptions {
  /** Called once the transaction is sent: governance lists update the viewer's votes from it. */
  onDone?: (sent: SentAction) => void;
}

interface WalletActionsContext {
  /**
   * Opens the dialog for one active-key action of the session account: a money action or a
   * governance vote. `seed`: the account's balances when the page already has them (the wallet
   * page); otherwise money actions read them when it opens.
   */
  open: (request: WalletActionRequest, seed?: WalletBalances | null, options?: WalletActionOpenOptions) => void;
}

const Context = createContext<WalletActionsContext | null>(null);

/**
 * The one active-key dialog of the app (money actions and governance votes), mounted once in the
 * root layout so the wallet page, the Tip buttons and the governance lists open the same flow. It acts for the session's
 * account only (the dialog itself refuses a wallet connected to another account).
 */
export function WalletActionsProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const [current, setCurrent] = useState<{
    request: WalletActionRequest;
    seed: WalletBalances | null;
    onDone?: (sent: SentAction) => void;
  } | null>(null);
  const open = useCallback(
    (request: WalletActionRequest, seed: WalletBalances | null = null, options: WalletActionOpenOptions = {}) => setCurrent({ request, seed, onDone: options.onDone }),
    [],
  );
  const value = useMemo(() => ({ open }), [open]);
  return (
    <Context value={value}>
      {children}
      <WalletActionDialog
        request={session ? (current?.request ?? null) : null}
        account={session?.account ?? null}
        method={session?.method ?? null}
        custodial={session?.custodial ?? false}
        seed={current?.seed ?? null}
        onDone={current?.onDone}
        onClose={() => setCurrent(null)}
      />
    </Context>
  );
}

export function useWalletActions(): WalletActionsContext {
  const context = useContext(Context);
  if (!context) throw new Error("useWalletActions needs WalletActionsProvider (root layout)");
  return context;
}
