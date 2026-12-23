"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { SessionMethod } from "@/domain/session/session";
import type { WalletBalances } from "@/domain/wallet/wallet";
import { transferOperation } from "@/domain/wallet/wallet-operation";

import type { WalletFlowState } from "./use-wallet-action";
import { WalletActionDialogView } from "./wallet-action-dialog";
import { WalletOwnerPreview } from "./wallet-action-buttons";
import { directPlan, isDirectRequest, planOf, RecipientCheckProvider, type WalletActionRequest } from "./wallet-forms";
import { WalletOverview } from "./wallet-overview";

/** Every name exists except "nobody", so the "no such account" message can be shown too. */
const demoRecipientCheck = async (name: string) => (name === "nobody" ? ("not-found" as const) : null);

const TX_ID = "4f1c2a9e0b7d36c58e21f0a4d9b3c6e7a8f5d2c1";

/** The named states /dev/ui can open, each a fixed state of the real dialog view. */
const DEMOS = [
  "transfer",
  "tip",
  "power-up",
  "power-down",
  "delegate",
  "savings-withdraw",
  "review-exchange",
  "review-delegate-remove",
  "signing",
  "done",
  "error-wrong-account",
  "error-funds",
  "google-only",
  "wallet-disconnected",
] as const;
type Demo = (typeof DEMOS)[number];

function stateFor(
  demo: Demo,
  wallet: WalletBalances,
  locale: string,
): {
  request: WalletActionRequest;
  state: WalletFlowState;
  method: SessionMethod;
} {
  const account = wallet.account;
  const transfer = planOf(transferOperation(account, "blocktrades", BigInt(25_000), "HIVE", ""), wallet, locale);
  const sent = planOf(transferOperation(account, "alice", BigInt(1_500), "HBD", "Thanks for the photos"), wallet, locale);
  switch (demo) {
    case "tip":
      return {
        request: {
          kind: "transfer",
          to: "alice",
          presets: ["0.100", "0.500", "1.000", "5.000"],
          memo: "Tip for https://hivebr.app/@alice/almost-winter",
        },
        state: { step: "form" },
        method: "wallet",
      };
    case "review-exchange":
      return {
        request: { kind: "transfer" },
        state: { step: "review", plan: transfer },
        method: "wallet",
      };
    case "review-delegate-remove": {
      const request: WalletActionRequest = {
        kind: "delegate-remove",
        to: wallet.delegations.outgoing[0]?.account.name ?? "alice",
      };
      const plan = directPlan(request, wallet, account, locale);
      return {
        request,
        state: plan ? { step: "review", plan } : { step: "form" },
        method: "wallet",
      };
    }
    case "signing":
      return {
        request: { kind: "transfer" },
        state: { step: "signing", plan: sent },
        method: "wallet",
      };
    case "done":
      return {
        request: { kind: "transfer" },
        state: { step: "done", plan: sent, txId: TX_ID },
        method: "wallet",
      };
    case "error-wrong-account":
      return {
        request: { kind: "transfer" },
        state: { step: "error", plan: sent, error: "wrong-account" },
        method: "wallet",
      };
    case "error-funds":
      return {
        request: { kind: "transfer" },
        state: { step: "error", plan: sent, error: "insufficient-funds" },
        method: "wallet",
      };
    case "google-only":
      return {
        request: { kind: "transfer" },
        state: { step: "connect", busy: null, error: null, plan: null },
        method: "google",
      };
    case "wallet-disconnected":
      return {
        request: { kind: "power-up" },
        state: {
          step: "connect",
          busy: null,
          error: "wrong-account",
          plan: null,
        },
        method: "wallet",
      };
    default:
      return {
        request: { kind: demo },
        state: { step: "form" },
        method: "wallet",
      };
  }
}

/**
 * The wallet for /dev/ui: a sample account's cards as the owner sees them (the buttons open the
 * matching dialog here), and every dialog state as a button. Nothing is ever sent: there is no
 * session and the review's "Approve in wallet" only moves to the next shown state.
 */
export function WalletDemo({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("DevUi.wallet");
  const locale = useLocale();
  const [current, setCurrent] = useState<{
    request: WalletActionRequest;
    state: WalletFlowState;
    method: SessionMethod;
  } | null>(null);
  const openDemo = (demo: Demo) => setCurrent(stateFor(demo, wallet, locale));
  const close = () => setCurrent(null);
  const openRequest = (request: WalletActionRequest) => {
    const plan = isDirectRequest(request) ? directPlan(request, wallet, wallet.account, locale) : null;
    setCurrent({
      request,
      state: plan ? { step: "review", plan } : { step: "form" },
      method: "wallet",
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" data-slot="wallet-demo-states">
        {DEMOS.map((demo) => (
          <Button key={demo} size="sm" variant="secondary" onClick={() => openDemo(demo)} data-demo={demo}>
            {t(`states.${demo}`)}
          </Button>
        ))}
      </div>
      <WalletOwnerPreview value={openRequest}>
        <WalletOverview wallet={wallet} />
      </WalletOwnerPreview>
      <RecipientCheckProvider value={demoRecipientCheck}>
        <Dialog open={current !== null} onOpenChange={(open) => (open ? undefined : close())}>
          {current ? (
            <WalletActionDialogView
              request={current.request}
              account={wallet.account}
              method={current.method}
              wallet={wallet}
              state={current.state}
              isDirect={isDirectRequest(current.request)}
              handlers={{
                connect: () => setCurrent({ ...current, state: { step: "form" } }),
                review: (plan) => setCurrent({ ...current, state: { step: "review", plan } }),
                back: () => setCurrent({ ...current, state: { step: "form" } }),
                confirm: () =>
                  current.state.step === "review" || current.state.step === "error"
                    ? setCurrent({
                        ...current,
                        state: {
                          step: "done",
                          plan: current.state.plan,
                          txId: TX_ID,
                        },
                      })
                    : undefined,
                close,
              }}
            />
          ) : null}
        </Dialog>
      </RecipientCheckProvider>
    </div>
  );
}
