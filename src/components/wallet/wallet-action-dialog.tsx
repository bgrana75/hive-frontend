"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, type ReactNode } from "react";

import type { ChainErrorCode } from "@/chain";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SuccessIcon, WalletIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import type { SessionMethod, WalletProvider } from "@/domain/session/session";
import type { WalletBalances } from "@/domain/wallet/wallet";
import { needsExchangeMemoWarning } from "@/domain/wallet/wallet-operation";

import { useWalletAction, type SentAction, type WalletFlowState, type WalletPlan } from "./use-wallet-action";
import { WalletConnectList } from "./wallet-connection";
import { ProxyForm } from "@/components/governance/proxy-form";

import {
  DelegateForm,
  directPlan,
  isDirectRequest,
  isGovernanceRequest,
  requestTitle,
  PowerDownForm,
  PowerUpForm,
  SavingsForm,
  TransferForm,
  type WalletActionRequest,
} from "./wallet-forms";

export interface WalletDialogHandlers {
  connect: (provider: WalletProvider) => void;
  review: (plan: WalletPlan) => void;
  back: () => void;
  confirm: () => void;
  close: () => void;
}

/**
 * One money action in a dialog (a bottom sheet on phones): the wallet check, the form, the review
 * of exactly what will be signed, the wallet prompt, the result. Opened by `useWalletActions()`.
 */
export function WalletActionDialog({
  request,
  account,
  method,
  custodial = false,
  seed,
  onDone,
  onClose,
}: {
  /** Null: closed. */
  request: WalletActionRequest | null;
  account: string | null;
  method: SessionMethod | null;
  /** The account's keys are held by the app until claimed (docs/AUTH.md §10): no money action yet. */
  custodial?: boolean;
  seed: WalletBalances | null;
  /** Called once the transaction is sent. */
  onDone?: (sent: SentAction) => void;
  onClose: () => void;
}) {
  const open = request !== null && account !== null;
  const locale = useLocale();
  const needsBalances = request === null || !isGovernanceRequest(request);
  // A custodial account has no wallet to connect: the flow never starts, the dialog says why.
  const { state, wallet, connect, review, back, confirm } = useWalletAction(account, open && !custodial, seed, { needsBalances, onDone });

  // Cancel, remove, a vote: no form, straight to the review.
  const direct = open && (wallet || !needsBalances) && state.step === "form" ? directPlan(request, wallet, account, locale) : null;
  useEffect(() => {
    if (direct) review(direct);
  }, [direct, review]);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      {open && custodial ? (
        <CustodialKeysRequired title={requestTitle(request)} governance={isGovernanceRequest(request)} onClose={onClose} />
      ) : open ? (
        <WalletActionDialogView
          request={request}
          account={account}
          method={method}
          wallet={wallet}
          state={state}
          isDirect={isDirectRequest(request)}
          handlers={{
            connect: (provider) => void connect(provider),
            review,
            back,
            confirm: () => void confirm(),
            close: onClose,
          }}
        />
      ) : null}
    </Dialog>
  );
}

/** The dialog's content for a given state: what the live dialog renders, and what /dev/ui shows state by state. */
export function WalletActionDialogView({
  request,
  account,
  method,
  wallet,
  state,
  isDirect,
  handlers,
}: {
  request: WalletActionRequest;
  account: string;
  method: SessionMethod | null;
  wallet: WalletBalances | null;
  state: WalletFlowState;
  isDirect: boolean;
  handlers: WalletDialogHandlers;
}) {
  const t = useTranslations("WalletActions");
  return (
    <DialogContent placement="adaptive" data-slot="wallet-action-dialog" data-step={state.step}>
      <DialogHeader>
        <DialogTitle>{t(`titles.${requestTitle(request)}`)}</DialogTitle>
        {state.step === "review" || state.step === "error" ? <DialogDescription>{t("reviewIntro")}</DialogDescription> : null}
      </DialogHeader>
      <DialogBody request={request} account={account} method={method} wallet={wallet} state={state} isDirect={isDirect} handlers={handlers} />
    </DialogContent>
  );
}

function DialogBody({ request, account, method, wallet, state, isDirect, handlers }: Parameters<typeof WalletActionDialogView>[0]) {
  const t = useTranslations("WalletActions");
  const governance = isGovernanceRequest(request);
  switch (state.step) {
    case "idle":
    case "loading":
      return <Waiting text={t(governance ? "loadingWallet" : "loading")} />;
    case "unavailable":
      return (
        <>
          <p role="alert" className="text-sm text-destructive">
            {t("unavailable")}
          </p>
          <DialogFooter>
            <Button onClick={handlers.close}>{t("close")}</Button>
          </DialogFooter>
        </>
      );
    case "connect":
      return (
        <WalletRequired
          account={account}
          method={method}
          purpose={governance ? "governance" : "money"}
          busy={state.busy}
          error={state.error}
          onConnect={handlers.connect}
          onCancel={handlers.close}
        />
      );
    case "form":
      if (request.kind === "witness-proxy") return <ProxyForm account={account} onReview={handlers.review} />;
      if (!wallet || isDirect) return <Waiting text={t(governance ? "loadingWallet" : "loading")} />;
      return <ActionForm request={request} wallet={wallet} account={account} onReview={handlers.review} />;
    case "review":
    case "error":
      return (
        <>
          <ReviewView plan={state.plan} />
          {state.step === "error" ? <ChainError error={state.error} account={account} /> : null}
          <DialogFooter>
            {isDirect ? <Button onClick={handlers.close}>{t("cancel")}</Button> : <Button onClick={handlers.back}>{t("back")}</Button>}
            <Button variant="primary" onClick={handlers.confirm} data-slot="confirm-in-wallet">
              <WalletIcon aria-hidden />
              {state.step === "error" ? t("retry") : t("confirm")}
            </Button>
          </DialogFooter>
        </>
      );
    case "signing":
      return (
        <>
          <ReviewView plan={state.plan} />
          <Waiting text={t("signing")} />
        </>
      );
    case "done":
      return <Done txId={state.txId} onClose={handlers.close} refreshNote={governance ? "refreshGovernance" : "refresh"} />;
  }
}

function ActionForm({
  request,
  wallet,
  account,
  onReview,
}: {
  request: WalletActionRequest;
  wallet: WalletBalances;
  account: string;
  onReview: (plan: WalletPlan) => void;
}) {
  switch (request.kind) {
    case "transfer":
      return <TransferForm request={request} wallet={wallet} account={account} onReview={onReview} />;
    case "power-up":
      return <PowerUpForm request={request} wallet={wallet} account={account} onReview={onReview} />;
    case "power-down":
      return <PowerDownForm request={request} wallet={wallet} account={account} onReview={onReview} />;
    case "delegate":
      return <DelegateForm request={request} wallet={wallet} account={account} onReview={onReview} />;
    case "savings-deposit":
    case "savings-withdraw":
      return <SavingsForm request={request} wallet={wallet} account={account} onReview={onReview} />;
    default:
      return null;
  }
}

function Waiting({ text }: { text: string }) {
  return (
    <p aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner />
      {text}
    </p>
  );
}

/**
 * No wallet connected to the account in this browser. A Google sign-in is told plainly that money
 * (or a governance vote: `purpose`) needs the user's own wallet (the site never signs it); a wallet
 * session that lost its connection is asked to connect again. Only a wallet for this same account
 * is accepted.
 */
export function WalletRequired({
  account,
  method,
  purpose = "money",
  busy,
  error,
  onConnect,
  onCancel,
}: {
  account: string;
  method: SessionMethod | null;
  purpose?: "money" | "governance";
  busy: WalletProvider | null;
  error: ChainErrorCode | null;
  onConnect: (provider: WalletProvider) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("WalletActions");
  return (
    <div className="flex flex-col gap-3" data-slot="wallet-required">
      <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5">
        <p className="text-sm font-semibold">{t(method === "google" ? "required.googleTitle" : "required.walletTitle")}</p>
        <p className="text-sm text-muted-foreground">
          {t(method === "google" ? (purpose === "governance" ? "required.googleGovernance" : "required.google") : "required.wallet", {
            siteName: SITE.name,
          })}
        </p>
      </div>
      {error ? <ChainError error={error} account={account} /> : null}
      <WalletConnectList intro={t("required.choose", { account })} busy={busy} onConnect={onConnect} />
      <DialogFooter>
        <Button onClick={onCancel}>{t("cancel")}</Button>
      </DialogFooter>
    </div>
  );
}

/**
 * The ONE "claim your keys first" gate of money actions (docs/AUTH.md §10): the account was created
 * by this site, which holds its keys, so nothing can move money until the owner claims them.
 */
export function CustodialKeysRequired({
  title,
  governance = false,
  onClose,
}: {
  title: ReturnType<typeof requestTitle>;
  /** A governance vote: the sentence says votes, not money. */
  governance?: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("WalletActions");
  const c = useTranslations("AccountKeys");
  return (
    <DialogContent placement="adaptive" data-slot="wallet-action-dialog" data-step="custodial">
      <DialogHeader>
        <DialogTitle>{t(`titles.${title}`)}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5" data-slot="custodial-keys-required">
        <p className="text-sm font-semibold">{c("walletGate.title")}</p>
        <p className="text-sm text-muted-foreground">{c(governance ? "walletGate.bodyGovernance" : "walletGate.body", { siteName: SITE.name })}</p>
      </div>
      <DialogFooter>
        <Button nativeButton={false} render={<Link href={routes.settings()} />} onClick={onClose}>
          {c("walletGate.settings")}
        </Button>
        <Button variant="primary" onClick={onClose}>
          {t("close")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** Exactly what will be signed, read from the operation (wallet-review.ts), and what the user must know. */
export function ReviewView({ plan }: { plan: WalletPlan }) {
  const t = useTranslations("WalletActions.review");
  const [name, op] = plan.operation;
  const exchangeWarning = name === "transfer" && needsExchangeMemoWarning(op.to, op.memo);
  return (
    <div className="flex flex-col gap-3" data-slot="wallet-review">
      <dl className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {plan.review.rows.map((row) => (
          <div key={row.label} className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
            <dt className="shrink-0 text-muted-foreground">{t(`rows.${row.label}`)}</dt>
            <dd className={row.label === "amount" ? "text-right font-semibold tabular-nums" : "min-w-0 text-right break-words whitespace-pre-wrap"}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {exchangeWarning ? (
        <p role="status" className="rounded-lg border border-destructive px-3 py-2 text-sm text-destructive">
          {t("exchangeNoMemo")}
        </p>
      ) : null}
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        {plan.review.notes.map((note) => (
          <li key={note} className={note === "irreversible" ? "font-semibold text-foreground" : undefined}>
            {t(`notes.${note}`, plan.review.values)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A wallet or chain refusal in plain language (`WalletActions.errors`). */
export function ChainError({ error, account }: { error: ChainErrorCode; account: string }) {
  const t = useTranslations("WalletActions.errors");
  return (
    <p role="alert" className="text-sm text-destructive" data-slot="wallet-error" data-error={error}>
      {t(error, { account })}
    </p>
  );
}

export function Done({
  txId,
  onClose,
  refreshNote = "refresh",
}: {
  txId: string | null;
  onClose: () => void;
  /** What updates next: the balances (money) or the lists (governance). */
  refreshNote?: "refresh" | "refreshGovernance";
}): ReactNode {
  const t = useTranslations("WalletActions");
  const copy = async () => {
    if (!txId) return;
    try {
      await navigator.clipboard.writeText(txId);
      toast(t("done.copied"));
    } catch {
      // Clipboard refused: the id stays on screen to copy by hand.
    }
  };
  return (
    <div className="flex flex-col gap-3" data-slot="wallet-done">
      <p className="flex items-center gap-2 text-sm font-semibold [&_svg]:size-5 [&_svg]:text-payout">
        <SuccessIcon aria-hidden />
        {t("done.title")}
      </p>
      <p className="text-sm text-muted-foreground">{t(`done.${refreshNote}`)}</p>
      {txId ? (
        <div className="flex flex-col gap-1">
          <span className="text-[13px] text-muted-foreground">{t("done.txId")}</span>
          <code className="rounded-lg border border-border px-3 py-2 font-mono text-[13px] break-all" data-slot="tx-id">
            {txId}
          </code>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("done.noTxId")}</p>
      )}
      <DialogFooter>
        {txId ? <Button onClick={() => void copy()}>{t("done.copy")}</Button> : null}
        <Button variant="primary" onClick={onClose}>
          {t("close")}
        </Button>
      </DialogFooter>
    </div>
  );
}
