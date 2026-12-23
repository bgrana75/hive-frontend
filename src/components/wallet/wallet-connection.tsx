"use client";

import { useTranslations } from "next-intl";

import { connectWallet, isWalletConnected, type ChainErrorCode } from "@/chain";
import { ProviderRow, useWalletAvailability } from "@/components/auth/login-panel";
import { PHONE_QUERY, useMediaQuery } from "@/components/ui/use-media-query";
import { WALLET_PROVIDERS, type WalletProvider } from "@/domain/session/session";

/**
 * Active-key actions need the user's own wallet connected to THEIR account in this browser (a
 * Google session, or a wallet session after the site data was cleared, may have none). Shared by
 * the app account's authority change (Settings) and every wallet money action.
 */

export type WalletReadiness = { ok: true } | { ok: false; error: "choose" | ChainErrorCode };

/**
 * Makes sure the wallet in this browser is connected to `account`: already connected → ok; no
 * `provider` given → "choose" (show `WalletConnectList`); else connect with that wallet. A wallet
 * that answers for another account is refused (`wrong-account`): the gateway logs it out again.
 */
export async function ensureWalletFor(account: string, provider?: WalletProvider): Promise<WalletReadiness> {
  if (await isWalletConnected(account)) return { ok: true };
  if (!provider) return { ok: false, error: "choose" };
  const connected = await connectWallet(provider, account);
  return connected.ok ? { ok: true } : { ok: false, error: connected.error };
}

/**
 * The wallets that can be connected here, one row each ("Connect"), and on a phone without
 * Keychain a pointer to HiveAuth with Keychain Mobile. `intro` says why a wallet is needed.
 */
export function WalletConnectList({
  intro,
  busy,
  onConnect,
}: {
  intro: string;
  /** The wallet being connected now, if any. */
  busy: WalletProvider | null;
  onConnect: (provider: WalletProvider) => void;
}) {
  const t = useTranslations("WalletConnect");
  const availability = useWalletAvailability();
  const phone = useMediaQuery(PHONE_QUERY);
  return (
    <div className="flex flex-col gap-2" data-slot="wallet-connect">
      <p className="text-sm">{intro}</p>
      {phone && availability?.keychain !== "ready" ? <p className="text-sm text-muted-foreground">{t("phoneHint")}</p> : null}
      <ul className="flex flex-col gap-2">
        {WALLET_PROVIDERS.map((provider) => (
          <ProviderRow
            key={provider}
            purpose="connect"
            provider={provider}
            availability={availability?.[provider] ?? null}
            active={busy === provider}
            disabled={busy !== null}
            onUse={() => onConnect(provider)}
          />
        ))}
      </ul>
    </div>
  );
}
