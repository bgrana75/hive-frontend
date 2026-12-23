import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { UserLink } from "@/components/user/user-link";
import { formatPayout } from "@/domain/content/content";
import { formatAmount, formatAmountWithSymbol, isZero, type Amount, type Delegation, type ManaDisplay, type WalletBalances } from "@/domain/wallet/wallet";

import { useWalletDate } from "./use-wallet-date";
import { ClaimRewardsButton } from "./claim-rewards-button";
import { WalletActionButtons, WalletRowAction } from "./wallet-action-buttons";

/**
 * An account's wallet, card by card: value, HIVE, HBD, Hive Power (with voting power, RC and a
 * running power-down), savings (with pending withdrawals), unclaimed rewards, delegations. Public
 * data; the money actions appear on each card for the owner only (`WalletActionButtons`).
 */
export function WalletOverview({ wallet }: { wallet: WalletBalances }) {
  return (
    <div className="flex flex-col gap-3" data-slot="wallet-overview">
      {wallet.estimatedValueMilliHbd ? <ValueCard milliHbd={wallet.estimatedValueMilliHbd} feedPrice={wallet.feedPrice} /> : null}
      <HiveCard wallet={wallet} />
      <HbdCard wallet={wallet} />
      <HivePowerCard wallet={wallet} />
      <SavingsCard wallet={wallet} />
      {wallet.rewards.pending ? <RewardsCard wallet={wallet} /> : null}
      <DelegationsCard wallet={wallet} />
    </div>
  );
}

/** The account's estimated value in dollars, with the price feed it uses (it sits under the profile header). */
function ValueCard({ milliHbd, feedPrice }: { milliHbd: string; feedPrice: Amount | null }) {
  const t = useTranslations("WalletPage");
  const locale = useLocale();
  return (
    <Card as="section" flushOnPhone aria-labelledby="wallet-value" data-slot="wallet-value">
      <div className="flex items-baseline justify-between gap-4">
        <CardTitle as="h2" id="wallet-value">
          {t("value.label")}
        </CardTitle>
        <span className="text-xl font-semibold tabular-nums">{formatPayout(BigInt(milliHbd), locale)}</span>
      </div>
      {feedPrice ? <CardDescription>{t("value.hint", { price: formatAmountWithSymbol(feedPrice, locale) })}</CardDescription> : null}
    </Card>
  );
}

/** The one display of an amount: the number large or inline, the symbol quiet. */
export function AmountText({ amount, size = "md", sign }: { amount: Amount; size?: "lg" | "md"; sign?: "+" | "−" }) {
  const locale = useLocale();
  return (
    <span className={size === "lg" ? "text-2xl font-semibold tabular-nums" : "font-semibold tabular-nums"} data-slot="amount">
      {sign && !isZero(amount) ? `${sign} ` : null}
      {formatAmount(amount, locale)}
      <span className={size === "lg" ? "ml-1.5 text-base font-medium text-muted-foreground" : "ml-1 font-medium text-muted-foreground"}>
        {amount.symbol}
      </span>
    </span>
  );
}

function BalanceCard({
  title,
  description,
  amount,
  children,
  slot,
}: {
  title: string;
  description: string;
  amount: Amount;
  children?: ReactNode;
  slot: string;
}) {
  return (
    <Card as="section" flushOnPhone data-slot={slot}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <AmountText amount={amount} size="lg" />
      </div>
      {children}
    </Card>
  );
}

/** Label / value rows inside a card. */
function Facts({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-1.5 text-sm">{children}</dl>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function HiveCard({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage");
  return (
    <BalanceCard title={t("hive.title")} description={t("hive.description")} amount={wallet.hive} slot="wallet-hive">
      <WalletActionButtons
        wallet={wallet}
        actions={[
          { request: { kind: "transfer", symbol: "HIVE" }, variant: "primary" },
          { request: { kind: "power-up" } },
          { request: { kind: "savings-deposit", symbol: "HIVE" } },
        ]}
      />
    </BalanceCard>
  );
}

function HbdCard({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage");
  return (
    <BalanceCard title={t("hbd.title")} description={t("hbd.description")} amount={wallet.hbd} slot="wallet-hbd">
      <WalletActionButtons
        wallet={wallet}
        actions={[{ request: { kind: "transfer", symbol: "HBD" }, variant: "primary" }, { request: { kind: "savings-deposit", symbol: "HBD" } }]}
      />
    </BalanceCard>
  );
}

function Mana({ mana }: { mana: ManaDisplay }) {
  const t = useTranslations("WalletPage.hivePower");
  return (
    <span className="tabular-nums">
      {t("percent", { percent: mana.percent })}
      <span className="text-muted-foreground"> · {mana.hoursToFull === 0 ? t("full") : t("fullIn", { hours: mana.hoursToFull })}</span>
    </span>
  );
}

function HivePowerCard({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage.hivePower");
  const dateOf = useWalletDate();
  const { hivePower, powerDown } = wallet;
  return (
    <BalanceCard title={t("title")} description={t("description")} amount={hivePower.own} slot="wallet-hive-power">
      <Facts>
        <Fact label={t("delegatedOut")}>
          <AmountText amount={hivePower.delegatedOut} sign="−" />
        </Fact>
        <Fact label={t("received")}>
          <AmountText amount={hivePower.received} sign="+" />
        </Fact>
        <Fact label={t("effective")}>
          <AmountText amount={hivePower.effective} />
        </Fact>
        <Fact label={t("votingPower")}>
          <Mana mana={wallet.voting} />
        </Fact>
        <Fact label={t("downvotePower")}>
          <Mana mana={wallet.downvote} />
        </Fact>
        <Fact label={t("rc")}>{wallet.rc ? <Mana mana={wallet.rc} /> : <span className="text-muted-foreground">{t("unknown")}</span>}</Fact>
      </Facts>
      {powerDown ? (
        <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5 text-sm" data-slot="power-down-status">
          <p className="font-semibold">{t("powerDown.title")}</p>
          <Facts>
            <Fact label={t("powerDown.weekly")}>
              <AmountText amount={powerDown.weeklyHp} />
            </Fact>
            <Fact label={t("powerDown.next")}>{dateOf(powerDown.nextAt)}</Fact>
            <Fact label={t("powerDown.remaining")}>
              <span>
                <AmountText amount={powerDown.remainingHp} />
                <span className="text-muted-foreground"> · {t("powerDown.weeks", { weeks: powerDown.remainingWeeks })}</span>
              </span>
            </Fact>
          </Facts>
        </div>
      ) : null}
      <WalletActionButtons
        wallet={wallet}
        actions={[
          { request: { kind: "delegate" }, variant: "primary" },
          { request: { kind: "power-up" } },
          ...(powerDown
            ? [
                { request: { kind: "power-down-cancel" as const } },
                {
                  request: { kind: "power-down" as const },
                  label: t("powerDown.change"),
                },
              ]
            : [{ request: { kind: "power-down" as const } }]),
        ]}
      />
    </BalanceCard>
  );
}

function SavingsCard({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage.savings");
  const dateOf = useWalletDate();
  const { savings } = wallet;
  return (
    <Card as="section" flushOnPhone data-slot="wallet-savings">
      <div className="flex flex-col gap-0.5">
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description", { rate: savings.hbdInterestPercent })}</CardDescription>
      </div>
      <Facts>
        <Fact label="HIVE">
          <AmountText amount={savings.hive} />
        </Fact>
        <Fact label="HBD">
          <AmountText amount={savings.hbd} />
        </Fact>
      </Facts>
      {savings.withdrawals.length ? (
        <div className="flex flex-col gap-1.5" data-slot="savings-withdrawals">
          <p className="text-sm font-semibold">{t("pending")}</p>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {savings.withdrawals.map((withdrawal) => (
              <li key={withdrawal.requestId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="flex flex-col">
                  <AmountText amount={withdrawal.amount} />
                  <span className="text-[13px] text-muted-foreground">
                    {withdrawal.to === wallet.account
                      ? t("arrives", { date: dateOf(withdrawal.completeAt) })
                      : t("arrivesTo", {
                          date: dateOf(withdrawal.completeAt),
                          account: withdrawal.to,
                        })}
                  </span>
                </span>
                <WalletRowAction
                  wallet={wallet}
                  request={{
                    kind: "savings-cancel",
                    requestId: withdrawal.requestId,
                  }}
                  label={t("cancel")}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <WalletActionButtons
        wallet={wallet}
        actions={[{ request: { kind: "savings-withdraw" }, variant: "primary" }, { request: { kind: "savings-deposit" } }]}
      />
    </Card>
  );
}

function RewardsCard({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage.rewards");
  const parts = [wallet.rewards.hive, wallet.rewards.hbd, wallet.rewards.hp].filter((amount) => !isZero(amount));
  return (
    <Card as="section" flushOnPhone data-slot="wallet-rewards">
      <div className="flex flex-col gap-0.5">
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        {parts.map((amount) => (
          <AmountText key={amount.symbol} amount={amount} />
        ))}
      </p>
      <ClaimRewardsButton wallet={wallet} />
    </Card>
  );
}

function DelegationList({ wallet, entries, outgoing }: { wallet: WalletBalances; entries: Delegation[]; outgoing: boolean }) {
  const t = useTranslations("WalletPage.delegations");
  const dateOf = useWalletDate();
  return (
    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
      {entries.map((entry) => (
        <li key={entry.account.name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
          <span className="flex min-w-0 flex-col">
            <UserLink user={entry.account} variant="byline" />
            {entry.since ? <span className="text-[13px] text-muted-foreground">{t("since", { date: dateOf(entry.since, false) })}</span> : null}
          </span>
          <span className="flex items-center gap-1">
            <AmountText amount={entry.hp} />
            {outgoing ? (
              <>
                <WalletRowAction wallet={wallet} request={{ kind: "delegate", to: entry.account.name }} label={t("change")} />
                <WalletRowAction wallet={wallet} request={{ kind: "delegate-remove", to: entry.account.name }} label={t("remove")} />
              </>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DelegationsCard({ wallet }: { wallet: WalletBalances }) {
  const t = useTranslations("WalletPage.delegations");
  const dateOf = useWalletDate();
  const { outgoing, incoming, returning } = wallet.delegations;
  return (
    <Card as="section" flushOnPhone data-slot="wallet-delegations">
      <div className="flex flex-col gap-0.5">
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </div>
      <h3 className="text-sm font-semibold">{t("outgoing")}</h3>
      {outgoing.length ? (
        <DelegationList wallet={wallet} entries={outgoing} outgoing />
      ) : (
        <p className="text-sm text-muted-foreground">{t("noneOutgoing")}</p>
      )}
      <h3 className="text-sm font-semibold">{t("incoming")}</h3>
      {incoming === null ? (
        <p className="text-sm text-muted-foreground">{t("incomingUnavailable")}</p>
      ) : incoming.length ? (
        <DelegationList wallet={wallet} entries={incoming} outgoing={false} />
      ) : (
        <p className="text-sm text-muted-foreground">{t("noneIncoming")}</p>
      )}
      {returning.length ? (
        <>
          <h3 className="text-sm font-semibold">{t("returning")}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {returning.map((entry) => (
              <li key={`${entry.at}-${entry.hp.units}`} className="flex justify-between gap-3">
                <AmountText amount={entry.hp} />
                <span className="text-muted-foreground">{t("returnsOn", { date: dateOf(entry.at) })}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}

/** The cards' shape while the wallet loads. */
export function WalletOverviewSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      {[0, 1, 2, 3].map((index) => (
        <Card key={index} flushOnPhone>
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-48" />
            </div>
            <Skeleton className="h-7 w-32" />
          </div>
          <Skeleton className="h-10 w-56" />
        </Card>
      ))}
    </div>
  );
}
