"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { usePostingError } from "@/components/content/use-posting-error";
import { Button } from "@/components/ui/button";
import { RewardIcon } from "@/components/ui/icons";
import { toast } from "@/components/ui/toast";
import { submitPostingAction } from "@/domain/signing/posting.chain";
import type { WalletBalances } from "@/domain/wallet/wallet";
import { refreshWallet } from "@/domain/wallet/wallet.actions";

import { useIsWalletOwner } from "./wallet-action-buttons";

/** When the balances are read again after the claim: after the next block. */
const REFRESH_AFTER_MS = 3_500;

/**
 * "Claim rewards" on the owner's wallet: the registry action `claimRewards` (posting authority, so
 * the server may sign it for a Google session that granted it; otherwise the wallet signs). It
 * claims exactly the unclaimed amounts the page shows, for the session's own account.
 */
export function ClaimRewardsButton({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage.rewards");
  const session = useSession();
  const reportError = usePostingError();
  const [busy, setBusy] = useState(false);
  const owner = useIsWalletOwner(wallet.account);
  if (!owner || !wallet.rewards.pending) return null;

  const claim = async () => {
    // No session: the /dev/ui owner preview, where nothing is sent.
    if (!session || session.account !== wallet.account) return;
    setBusy(true);
    const { rewardHive, rewardHbd, rewardVests } = wallet.rewards.claim;
    const result = await submitPostingAction(session, "claimRewards", { rewardHive, rewardHbd, rewardVests });
    setBusy(false);
    if (!result.ok) return reportError(result.error, "claim");
    toast.success(t("claimed"));
    setTimeout(() => void refreshWallet(), REFRESH_AFTER_MS);
  };

  return (
    <div className="flex">
      <Button variant="primary" loading={busy} onClick={() => void claim()}>
        <RewardIcon aria-hidden />
        {t("claim")}
      </Button>
    </div>
  );
}
