"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";

import { Spinner } from "@/components/ui/spinner";
import type { WalletProvider } from "@/domain/session/session";

import { useWalletPrompt } from "./use-wallet-prompt";

/**
 * The shared "approve in your wallet" state (CLAUDE.md §7), mounted once in the root layout: while
 * src/chain waits for a wallet to approve a transaction or a signature, a small card says which
 * wallet to look at. (During login the login panel shows this itself, with the HiveAuth QR code.)
 */
export function WalletApproval() {
  const prompt = useWalletPrompt();
  if (prompt.kind !== "waiting" || prompt.purpose === "login") return null;
  return <WalletApprovalCard provider={prompt.provider} floating />;
}

/** The card itself; `floating` pins it above the tab bar (the app), otherwise it sits in the flow (/dev/ui). */
export function WalletApprovalCard({ provider, floating = false }: { provider: WalletProvider; floating?: boolean }) {
  const t = useTranslations("Wallet");
  return (
    <div
      role="status"
      data-slot="wallet-approval"
      className={cn(
        "flex w-fit items-center gap-3 rounded-xl border border-border bg-popover px-4 py-3 text-sm text-popover-foreground",
        floating && "fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[calc(100%-2rem)] lg:bottom-6",
      )}
    >
      <Spinner />
      <div className="flex flex-col">
        <span className="font-semibold">{t("approve", { wallet: t(`names.${provider}`) })}</span>
        <span className="text-muted-foreground">{t(provider === "hiveauth" ? "hiveAuthHint" : "hint")}</span>
      </div>
    </div>
  );
}
