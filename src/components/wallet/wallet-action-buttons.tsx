"use client";

import { useTranslations } from "next-intl";
import { createContext, useContext } from "react";

import { useSession } from "@/components/auth/session-provider";
import { Button } from "@/components/ui/button";
import { DelegationIcon, PowerDownIcon, PowerUpIcon, SavingsIcon, SendIcon, type IconComponent } from "@/components/ui/icons";
import type { WalletBalances } from "@/domain/wallet/wallet";

import { useWalletActions } from "./wallet-actions-provider";
import type { MoneyActionRequest, WalletActionKind, WalletActionRequest } from "./wallet-forms";

/** /dev/ui only: shows the owner's buttons without a session (they open nothing there). */
const OwnerPreview = createContext<((request: WalletActionRequest) => void) | null>(null);
export const WalletOwnerPreview = OwnerPreview.Provider;

/** Whether the viewer is this wallet's owner (actions are shown to the owner only; balances to everyone). */
export function useIsWalletOwner(account: string): boolean {
  const preview = useContext(OwnerPreview);
  return useSession()?.account === account || preview !== null;
}

/** Opens an action: the real dialog, or the /dev/ui preview's handler. */
function useOpenAction(wallet: WalletBalances) {
  const preview = useContext(OwnerPreview);
  const { open } = useWalletActions();
  return (request: WalletActionRequest) => (preview ? preview(request) : open(request, wallet));
}

const ICONS: Partial<Record<WalletActionKind, IconComponent>> = {
  transfer: SendIcon,
  "power-up": PowerUpIcon,
  "power-down": PowerDownIcon,
  delegate: DelegationIcon,
  "savings-deposit": SavingsIcon,
  "savings-withdraw": SavingsIcon,
};

/**
 * A row of money actions on a balance card, for the owner only. Each opens the one wallet dialog
 * with the page's balances. `label` overrides the action's default name (`WalletPage.actions`).
 */
export function WalletActionButtons({
  wallet,
  actions,
}: {
  wallet: WalletBalances;
  actions: {
    request: MoneyActionRequest;
    label?: string;
    variant?: "primary" | "secondary" | "ghost";
  }[];
}) {
  const t = useTranslations("WalletPage.actions");
  const open = useOpenAction(wallet);
  if (!useIsWalletOwner(wallet.account)) return null;
  return (
    <div className="flex flex-wrap gap-2" data-slot="wallet-actions">
      {actions.map(({ request, label, variant = "secondary" }) => {
        const Icon = ICONS[request.kind];
        return (
          <Button key={`${request.kind}-${label ?? ""}`} variant={variant} onClick={() => open(request)}>
            {Icon ? <Icon aria-hidden /> : null}
            {label ?? t(request.kind)}
          </Button>
        );
      })}
    </div>
  );
}

/** One small action on a list row (change or remove a delegation, cancel a withdrawal), owner only. */
export function WalletRowAction({ wallet, request, label }: { wallet: WalletBalances; request: WalletActionRequest; label: string }) {
  const open = useOpenAction(wallet);
  if (!useIsWalletOwner(wallet.account)) return null;
  return (
    <Button size="sm" variant="ghost" onClick={() => open(request)}>
      {label}
    </Button>
  );
}
