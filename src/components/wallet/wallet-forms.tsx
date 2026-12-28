"use client";

import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";

import { AmountField } from "@/components/form/amount-field";
import { TextField } from "@/components/form/text-field";
import { TextareaField } from "@/components/form/textarea-field";
import { Button } from "@/components/ui/button";
import { WarningIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatUnits, vestsToHp } from "@/domain/asset/asset";
import { amountOf, formatAmountWithSymbol, powerDownSchedule, type WalletBalances } from "@/domain/wallet/wallet";
import { checkAccountExists } from "@/domain/wallet/wallet.actions";
import {
  cancelSavingsWithdrawOperation,
  checkAmount,
  checkHpAmount,
  checkMemo,
  checkRecipient,
  delegateOperation,
  needsExchangeMemoWarning,
  nextSavingsRequestId,
  powerDownOperation,
  powerUpOperation,
  savingsDepositOperation,
  savingsWithdrawOperation,
  transferOperation,
  type AmountError,
  type LiquidSymbol,
} from "@/domain/wallet/wallet-operation";
import { reviewOf } from "@/domain/wallet/wallet-review";
import { proposalVoteOperation, witnessProxyOperation, witnessVoteOperation } from "@/domain/governance/governance-operation";
import { governanceReviewOf } from "@/domain/governance/governance-review";
import type { GovernanceOperation, MoneyOperation } from "@/lib/hive-operations";

import type { WalletPlan } from "./use-wallet-action";
import { useWalletDate } from "./use-wallet-date";

/** What a dialog is opened for. Forms prefill from it; the "direct" ones go straight to the review. */
export type WalletActionRequest =
  | {
      kind: "transfer";
      symbol?: LiquidSymbol;
      to?: string;
      memo?: string;
      presets?: readonly string[];
    }
  | { kind: "power-up" }
  | { kind: "power-down" }
  | { kind: "power-down-cancel" }
  | { kind: "delegate"; to?: string }
  | { kind: "delegate-remove"; to: string }
  | { kind: "savings-deposit"; symbol?: LiquidSymbol }
  | { kind: "savings-withdraw"; symbol?: LiquidSymbol }
  | { kind: "savings-cancel"; requestId: number }
  // Governance votes (active key too, docs/AUTH.md §9 "Governance votes"): no balances needed.
  | { kind: "witness-vote"; witness: string; approve: boolean }
  | { kind: "witness-proxy" }
  | { kind: "witness-proxy-clear" }
  | { kind: "proposal-vote"; id: number; title: string; approve: boolean };

export type WalletActionKind = WalletActionRequest["kind"];
/** The money actions alone (the wallet page's buttons). */
export type MoneyActionRequest = Exclude<WalletActionRequest, { kind: "witness-vote" | "witness-proxy" | "witness-proxy-clear" | "proposal-vote" }>;

const GOVERNANCE_KINDS: ReadonlySet<WalletActionKind> = new Set(["witness-vote", "witness-proxy", "witness-proxy-clear", "proposal-vote"]);

/** A governance vote: it needs no balances, and the dialog says "votes" where money actions say "money". */
export const isGovernanceRequest = (request: WalletActionRequest) => GOVERNANCE_KINDS.has(request.kind);

/** The dialog's title key (`WalletActions.titles`): a removal has its own. */
export function requestTitle(request: WalletActionRequest): WalletActionKind | "witness-unvote" | "proposal-unvote" {
  if (request.kind === "witness-vote" && !request.approve) return "witness-unvote";
  if (request.kind === "proposal-vote" && !request.approve) return "proposal-unvote";
  return request.kind;
}

/** The plan for a governance operation: the review read from the operation itself. */
export function governancePlanOf(operation: GovernanceOperation, context: Parameters<typeof governanceReviewOf>[1] = {}): WalletPlan {
  return { operation, review: governanceReviewOf(operation, context) };
}

/** The plan for an operation: the review is read from the operation itself, written in `locale`. */
export function planOf(operation: MoneyOperation, wallet: WalletBalances, locale: string, context: Parameters<typeof reviewOf>[3] = {}): WalletPlan {
  return {
    operation,
    review: reviewOf(operation, wallet.ratio, locale, context),
  };
}

const DIRECT_KINDS: ReadonlySet<WalletActionKind> = new Set([
  "power-down-cancel",
  "delegate-remove",
  "savings-cancel",
  "witness-vote",
  "witness-proxy-clear",
  "proposal-vote",
]);

/** Whether the action needs no form (cancel, remove): the dialog opens on its review. */
export const isDirectRequest = (request: WalletActionRequest) => DIRECT_KINDS.has(request.kind);

/**
 * The actions that need no form (cancel, remove, a vote): their plan at once, or null for the
 * others. Money actions need the balances (`wallet`); governance votes do not.
 */
export function directPlan(request: WalletActionRequest, wallet: WalletBalances | null, account: string, locale: string): WalletPlan | null {
  switch (request.kind) {
    case "witness-vote":
      return governancePlanOf(witnessVoteOperation(account, request.witness, request.approve));
    case "witness-proxy-clear":
      return governancePlanOf(witnessProxyOperation(account, null));
    case "proposal-vote":
      return governancePlanOf(proposalVoteOperation(account, request.id, request.approve), { proposalTitle: request.title });
  }
  if (!wallet) return null;
  switch (request.kind) {
    case "power-down-cancel":
      return planOf(powerDownOperation(account, BigInt(0)), wallet, locale);
    case "delegate-remove": {
      const current = wallet.delegations.outgoing.find((entry) => entry.account.name === request.to);
      return planOf(delegateOperation(account, request.to, BigInt(0)), wallet, locale, {
        currentDelegationVests: current?.vests ?? null,
      });
    }
    case "savings-cancel":
      return planOf(cancelSavingsWithdrawOperation(account, request.requestId), wallet, locale);
    default:
      return null;
  }
}

type FormProps<Kind extends WalletActionKind> = {
  request: Extract<WalletActionRequest, { kind: Kind }>;
  wallet: WalletBalances;
  account: string;
  onReview: (plan: WalletPlan) => void;
};

/** The shared frame of every form: fields, then the primary "Review" button. */
export function FormFrame({ onSubmit, busy, children }: { onSubmit: () => void; busy?: boolean; children: ReactNode }) {
  const t = useTranslations("WalletActions");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-slot="wallet-form">
      {children}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={busy}>
          {t("reviewButton")}
        </Button>
      </div>
    </form>
  );
}

function AssetTabs({ value, onChange }: { value: LiquidSymbol; onChange: (symbol: LiquidSymbol) => void }) {
  const t = useTranslations("WalletActions.fields");
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next === "HBD" ? "HBD" : "HIVE")}>
      <TabsList aria-label={t("asset")}>
        <TabsTrigger value="HIVE">HIVE</TabsTrigger>
        <TabsTrigger value="HBD">HBD</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

function useAmountErrorText() {
  const t = useTranslations("WalletActions.fields.amountErrors");
  return (error: AmountError | null, available: string) => (error ? t(error, { available }) : undefined);
}


type RecipientProblem = "not-found" | "check-failed" | null;

/** Asks the chain whether the recipient exists; the error key when not (or when it could not be asked). */
async function askChain(name: string): Promise<RecipientProblem> {
  const result = await checkAccountExists(name).catch(() => null);
  if (!result?.success || !result.data) return "check-failed";
  return result.data.exists ? null : "not-found";
}

const RecipientCheck = createContext<(name: string) => Promise<RecipientProblem>>(askChain);
/** /dev/ui only: answers the recipient check without the server (there is no session there). */
export const RecipientCheckProvider = RecipientCheck.Provider;
/** Asks the chain whether an account exists (the error key when not): the forms here and the governance proxy form. */
export const useRecipientCheck = () => useContext(RecipientCheck);

function Warning({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-lg border border-destructive px-3 py-2 text-sm text-destructive [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      <WarningIcon aria-hidden />
      <span>{children}</span>
    </p>
  );
}

// ---------------------------------------------------------------------------------------------

export function TransferForm({ request, wallet, account, onReview }: FormProps<"transfer">) {
  const recipientProblem = useContext(RecipientCheck);
  const t = useTranslations("WalletActions");
  const locale = useLocale();
  const amountError = useAmountErrorText();
  const [symbol, setSymbol] = useState<LiquidSymbol>(request.symbol ?? "HIVE");
  const [to, setTo] = useState(request.to ?? "");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState(request.memo ?? "");
  const [errors, setErrors] = useState<{
    to?: string;
    amount?: string;
    memo?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  const balance = symbol === "HIVE" ? wallet.hive : wallet.hbd;
  const recipient = checkRecipient(to, account, { allowSelf: false });

  const submit = async () => {
    const amountCheck = checkAmount(amount, BigInt(balance.units));
    const memoError = checkMemo(memo);
    const next = {
      to: recipient.error ? t(`fields.recipientErrors.${recipient.error}`) : undefined,
      amount: amountError(amountCheck.error, formatAmountWithSymbol(balance, locale)),
      memo: memoError ? t(`fields.memoErrors.${memoError}`) : undefined,
    };
    setErrors(next);
    if (next.to || next.amount || next.memo || amountCheck.units === null) return;
    setBusy(true);
    const problem = await recipientProblem(recipient.name);
    setBusy(false);
    if (problem) return setErrors({ ...next, to: t(`fields.recipientErrors.${problem}`) });
    onReview(planOf(transferOperation(account, recipient.name, amountCheck.units, symbol, memo.trim()), wallet, locale));
  };

  return (
    <FormFrame onSubmit={() => void submit()} busy={busy}>
      <AssetTabs value={symbol} onChange={setSymbol} />
      <TextField
        label={t("fields.to")}
        value={to}
        onChange={(event) => setTo(event.target.value)}
        error={errors.to}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={t("fields.toPlaceholder")}
      />
      {request.presets?.length ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("fields.presets")}>
          {request.presets.map((preset) => (
            <Button key={preset} type="button" size="sm" variant={amount === preset ? "primary" : "secondary"} onClick={() => setAmount(preset)}>
              {preset} {symbol}
            </Button>
          ))}
        </div>
      ) : null}
      <AmountField
        label={t("fields.amount", { symbol })}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        hint={t("fields.available", { amount: formatAmountWithSymbol(balance, locale) })}
        error={errors.amount}
        maxAction={{
          label: t("fields.max"),
          onMax: () => setAmount(formatUnits(BigInt(balance.units), 3)),
        }}
      />
      <TextareaField
        label={t("fields.memo")}
        value={memo}
        onChange={(event) => setMemo(event.target.value)}
        hint={t("fields.memoPublic")}
        error={errors.memo}
        rows={2}
      />
      {recipient.error === null && needsExchangeMemoWarning(recipient.name, memo) ? (
        <Warning>{t("exchangeNoMemo", { account: recipient.name })}</Warning>
      ) : null}
    </FormFrame>
  );
}

export function PowerUpForm({ wallet, account, onReview }: FormProps<"power-up">) {
  const recipientProblem = useContext(RecipientCheck);
  const t = useTranslations("WalletActions");
  const locale = useLocale();
  const amountError = useAmountErrorText();
  const [to, setTo] = useState(account);
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<{ to?: string; amount?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const recipient = checkRecipient(to, account, { allowSelf: true });
    const amountCheck = checkAmount(amount, BigInt(wallet.hive.units));
    const next = {
      to: recipient.error ? t(`fields.recipientErrors.${recipient.error}`) : undefined,
      amount: amountError(amountCheck.error, formatAmountWithSymbol(wallet.hive, locale)),
    };
    setErrors(next);
    if (next.to || next.amount || amountCheck.units === null) return;
    if (recipient.name !== account) {
      setBusy(true);
      const problem = await recipientProblem(recipient.name);
      setBusy(false);
      if (problem)
        return setErrors({
          ...next,
          to: t(`fields.recipientErrors.${problem}`),
        });
    }
    onReview(planOf(powerUpOperation(account, recipient.name, amountCheck.units), wallet, locale));
  };

  return (
    <FormFrame onSubmit={() => void submit()} busy={busy}>
      <p className="text-sm text-muted-foreground">{t("explain.power-up")}</p>
      <TextField
        label={t("fields.powerUpTo")}
        value={to}
        onChange={(event) => setTo(event.target.value)}
        error={errors.to}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <AmountField
        label={t("fields.amount", { symbol: "HIVE" })}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        hint={t("fields.available", { amount: formatAmountWithSymbol(wallet.hive, locale) })}
        error={errors.amount}
        maxAction={{
          label: t("fields.max"),
          onMax: () => setAmount(formatUnits(BigInt(wallet.hive.units), 3)),
        }}
      />
    </FormFrame>
  );
}

export function PowerDownForm({ wallet, account, onReview }: FormProps<"power-down">) {
  const t = useTranslations("WalletActions");
  const locale = useLocale();
  const dateOf = useWalletDate();
  const amountError = useAmountErrorText();
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | undefined>();
  const maxVests = BigInt(wallet.hivePower.powerDownableVests);
  const maxHp = vestsToHp(maxVests, wallet.ratio);
  const available = formatAmountWithSymbol(amountOf(maxHp, "HP"), locale);
  const preview = checkHpAmount(amount, wallet.ratio, maxVests);
  const schedule = preview.error === null && preview.vests !== null ? powerDownSchedule(preview.vests, wallet.ratio, new Date()) : [];

  const submit = () => {
    const check = checkHpAmount(amount, wallet.ratio, maxVests);
    setError(amountError(check.error, available));
    if (check.error || check.vests === null) return;
    onReview(
      planOf(powerDownOperation(account, check.vests), wallet, locale, {
        poweringDown: wallet.powerDown !== null,
      }),
    );
  };

  return (
    <FormFrame onSubmit={submit}>
      <p className="text-sm text-muted-foreground">{t("explain.power-down")}</p>
      {wallet.powerDown ? (
        <Warning>
          {t("replacesPowerDown", {
            weekly: formatAmountWithSymbol(wallet.powerDown.weeklyHp, locale),
          })}
        </Warning>
      ) : null}
      <AmountField
        label={t("fields.amount", { symbol: "HP" })}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        hint={t("fields.availablePowerDown", { amount: available })}
        error={error}
        maxAction={{
          label: t("fields.max"),
          onMax: () => setAmount(formatUnits(maxHp, 3)),
        }}
      />
      {schedule.length ? (
        <div className="flex flex-col gap-1.5" data-slot="power-down-schedule">
          <p className="text-sm font-semibold">{t("schedule", { weeks: schedule.length })}</p>
          <ol className="grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] text-muted-foreground sm:grid-cols-2">
            {schedule.map((week, index) => (
              <li key={week.at} className="flex justify-between gap-3 tabular-nums">
                <span>
                  {t("weekOn", {
                    week: index + 1,
                    date: dateOf(week.at, false),
                  })}
                </span>
                <span className="text-foreground">{formatAmountWithSymbol(week.hp, locale)}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </FormFrame>
  );
}

export function DelegateForm({ request, wallet, account, onReview }: FormProps<"delegate">) {
  const recipientProblem = useContext(RecipientCheck);
  const t = useTranslations("WalletActions");
  const locale = useLocale();
  const amountError = useAmountErrorText();
  const [to, setTo] = useState(request.to ?? "");
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<{ to?: string; amount?: string }>({});
  const [busy, setBusy] = useState(false);
  const recipient = checkRecipient(to, account, { allowSelf: false });
  const current = recipient.error === null ? wallet.delegations.outgoing.find((entry) => entry.account.name === recipient.name) : undefined;
  // A delegation is set to a new total: what is free now plus what this delegatee already has.
  const maxVests = BigInt(wallet.hivePower.delegatableVests) + BigInt(current?.vests ?? "0");
  const maxHp = vestsToHp(maxVests, wallet.ratio);
  const available = formatAmountWithSymbol(amountOf(maxHp, "HP"), locale);

  const submit = async () => {
    const check = checkHpAmount(amount, wallet.ratio, maxVests);
    const next = {
      to: recipient.error ? t(`fields.recipientErrors.${recipient.error}`) : undefined,
      amount: amountError(check.error, available),
    };
    setErrors(next);
    if (next.to || next.amount || check.vests === null) return;
    setBusy(true);
    const problem = current ? null : await recipientProblem(recipient.name);
    setBusy(false);
    if (problem) return setErrors({ ...next, to: t(`fields.recipientErrors.${problem}`) });
    onReview(
      planOf(delegateOperation(account, recipient.name, check.vests), wallet, locale, {
        currentDelegationVests: current?.vests ?? null,
      }),
    );
  };

  return (
    <FormFrame onSubmit={() => void submit()} busy={busy}>
      <p className="text-sm text-muted-foreground">{t("explain.delegate")}</p>
      <TextField
        label={t("fields.delegatee")}
        value={to}
        onChange={(event) => setTo(event.target.value)}
        error={errors.to}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={t("fields.toPlaceholder")}
      />
      {current ? (
        <p className="text-sm">
          {t("currentDelegation", {
            amount: formatAmountWithSymbol(current.hp, locale),
            account: current.account.name,
          })}
        </p>
      ) : null}
      <AmountField
        label={t("fields.newTotal")}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        hint={t("fields.availableDelegate", { amount: available })}
        error={errors.amount}
        maxAction={{
          label: t("fields.max"),
          onMax: () => setAmount(formatUnits(maxHp, 3)),
        }}
      />
    </FormFrame>
  );
}

export function SavingsForm({ request, wallet, account, onReview }: FormProps<"savings-deposit" | "savings-withdraw">) {
  const t = useTranslations("WalletActions");
  const locale = useLocale();
  const amountError = useAmountErrorText();
  const deposit = request.kind === "savings-deposit";
  const [symbol, setSymbol] = useState<LiquidSymbol>(request.symbol ?? "HBD");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | undefined>();
  const source = deposit ? (symbol === "HIVE" ? wallet.hive : wallet.hbd) : symbol === "HIVE" ? wallet.savings.hive : wallet.savings.hbd;

  const submit = () => {
    const check = checkAmount(amount, BigInt(source.units));
    setError(amountError(check.error, formatAmountWithSymbol(source, locale)));
    if (check.error || check.units === null) return;
    const operation = deposit
      ? savingsDepositOperation(account, account, check.units, symbol, "")
      : savingsWithdrawOperation(account, account, check.units, symbol, nextSavingsRequestId(wallet.savingsRequestIds, new Date()), "");
    onReview(planOf(operation, wallet, locale));
  };

  return (
    <FormFrame onSubmit={submit}>
      <p className="text-sm text-muted-foreground">
        {deposit
          ? t("explain.savings-deposit", {
              rate: wallet.savings.hbdInterestPercent,
            })
          : t("explain.savings-withdraw")}
      </p>
      <AssetTabs value={symbol} onChange={setSymbol} />
      <AmountField
        label={t("fields.amount", { symbol })}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        hint={t(deposit ? "fields.available" : "fields.availableSavings", {
          amount: formatAmountWithSymbol(source, locale),
        })}
        error={error}
        maxAction={{
          label: t("fields.max"),
          onMax: () => setAmount(formatUnits(BigInt(source.units), 3)),
        }}
      />
    </FormFrame>
  );
}
