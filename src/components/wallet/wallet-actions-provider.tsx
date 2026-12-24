"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { useSession } from "@/components/auth/session-provider";
import type { WalletBalances } from "@/domain/wallet/wallet";

import { WalletActionDialog } from "./wallet-action-dialog";
import type { WalletActionRequest } from "./wallet-forms";

interface WalletActionsContext {
  /**
   * Opens the dialog for one money action of the session account. `seed`: the account's balances
   * when the page already has them (the wallet page); otherwise they are read when it opens.
   */
  open: (request: WalletActionRequest, seed?: WalletBalances | null) => void;
}

const Context = createContext<WalletActionsContext | null>(null);

/**
 * The one money-action dialog of the app, mounted once in the root layout so the wallet page and
 * the Tip buttons on posts, snaps and comments open the same flow. It acts for the session's
 * account only (the dialog itself refuses a wallet connected to another account).
 */
export function WalletActionsProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const [current, setCurrent] = useState<{
    request: WalletActionRequest;
    seed: WalletBalances | null;
  } | null>(null);
  const open = useCallback((request: WalletActionRequest, seed: WalletBalances | null = null) => setCurrent({ request, seed }), []);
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
