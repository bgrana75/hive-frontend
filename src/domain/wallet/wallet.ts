import { formatUnitsForDisplay, type VestingRatio, vestsToHp } from "@/domain/asset/asset";
import type { UserRef } from "@/domain/user/user";
import { manaFill } from "@/domain/vote/vote";

/**
 * The wallet: what an account holds (balances, Hive Power, savings, rewards, delegations, power-down)
 * and its financial history. Pure; runs on the server (the DAL builds the DTOs, wallet.data.ts) and
 * in the browser (forms convert HP to VESTS and check amounts against the DTO).
 *
 * Money is exact: every amount is integer units (bigint, carried in DTOs as decimal text), never a
 * float. HIVE and HBD have 3 places, VESTS 6 (src/domain/asset/asset.ts). This module is the ONE
 * home of VESTS ↔ HP conversion (CLAUDE.md §4) and of the power-down schedule.
 */

/** Power-downs pay out in 13 weekly instalments (HIVE_VESTING_WITHDRAW_INTERVALS). */
export const POWER_DOWN_WEEKS = 13;
/** Seven days between instalments (HIVE_VESTING_WITHDRAW_INTERVAL_SECONDS). */
export const POWER_DOWN_INTERVAL_MS = 7 * 86_400_000;
/** A reduced or removed delegation returns to the delegator after 5 days (HIVE_DELEGATION_RETURN_PERIOD_HF20). */
export const DELEGATION_RETURN_DAYS = 5;
/** Savings withdrawals complete after 3 days (HIVE_SAVINGS_WITHDRAW_TIME). */
export const SAVINGS_WITHDRAW_DAYS = 3;
/** HIVE and HBD have 3 decimal places; HP is shown in HIVE units. */
export const LIQUID_PRECISION = 3;
export const VESTS_PRECISION = 6;

// ---------------------------------------------------------------------------------------------
// VESTS ↔ HP: the one place (integer maths, floored so a conversion never promises more than exists)

/**
 * The chain's vesting share price: `total_vesting_fund_hive` (milli-HIVE) over
 * `total_vesting_shares` (micro-VESTS), as integer units in decimal text (serialisable).
 */
const ZERO = BigInt(0);

// ---------------------------------------------------------------------------------------------
// Display amounts

export type AmountSymbol = "HIVE" | "HBD" | "HP";

/**
 * An exact amount as the UI needs it: integer units (decimal text) and its symbol. Data only: the
 * component writes it in the reader's locale with `formatAmount`, so a cached wallet serves every
 * language (docs/I18N.md §3).
 */
export interface Amount {
  units: string;
  symbol: AmountSymbol;
}

/** The ONE place integer units become an `Amount`. */
export function amountOf(units: bigint, symbol: AmountSymbol): Amount {
  return { units: units.toString(), symbol };
}

/** The ONE place an amount becomes text: grouped, always 3 places, in `locale` ("1,234.567"; pt-BR "1.234,567"). */
export function formatAmount(amount: Pick<Amount, "units">, locale: string): string {
  return formatUnitsForDisplay(BigInt(amount.units), LIQUID_PRECISION, locale);
}

/** An amount with its symbol: "1,234.567 HP". */
export const formatAmountWithSymbol = (amount: Amount, locale: string): string => `${formatAmount(amount, locale)} ${amount.symbol}`;

const shortFormatters = new Map<string, { compact: Intl.NumberFormat; small: Intl.NumberFormat }>();

/**
 * An amount in a tight place with its symbol: compact from 1,000 up ("98.5M HP", "197.1K HBD"),
 * up to three decimals below it ("540 HBD", "0.001 HBD"). Display only: never parse it back; the
 * exact text is `formatAmountWithSymbol`.
 */
export function formatAmountCompact(amount: Amount, locale: string): string {
  let formatters = shortFormatters.get(locale);
  if (!formatters) {
    formatters = {
      compact: new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }),
      small: new Intl.NumberFormat(locale, { maximumFractionDigits: LIQUID_PRECISION }),
    };
    shortFormatters.set(locale, formatters);
  }
  // Below a million units a float holds the value exactly; above, a compact display needs no more.
  const value = Number(BigInt(amount.units)) / 10 ** LIQUID_PRECISION;
  return `${(Math.abs(value) < 1_000 ? formatters.small : formatters.compact).format(value)} ${amount.symbol}`;
}

export const isZero = (amount: Pick<Amount, "units">) => BigInt(amount.units) === ZERO;

// ---------------------------------------------------------------------------------------------
// Power-down

/**
 * The weekly instalments of a power-down of `total` micro-VESTS, as hived pays them: the rate is
 * total / 13 rounded UP (since HF21; at least 1 micro-VESTS), each week pays min(rate, what is left),
 * so it is 13 payments with a slightly smaller last one (fewer only for totals under 13 × 13
 * micro-VESTS). Checked against a live power down (2026-12-22: rate 63761527960831 for
 * to_withdraw 828899863490797).
 */
export function powerDownInstalments(total: bigint): bigint[] {
  if (total <= ZERO) return [];
  const weeks = BigInt(POWER_DOWN_WEEKS);
  const floored = total / weeks;
  const rate = floored === ZERO ? BigInt(1) : floored * weeks < total ? floored + BigInt(1) : floored;
  const instalments: bigint[] = [];
  let left = total;
  while (left > ZERO) {
    const paid = left < rate ? left : rate;
    instalments.push(paid);
    left -= paid;
  }
  return instalments;
}

export interface PowerDownWeek {
  /** ISO date of the payment. */
  at: string;
  hp: Amount;
}

/** The schedule of a new power-down starting at `start` (the first payment comes a week later). */
export function powerDownSchedule(totalVests: bigint, ratio: VestingRatio, start: Date): PowerDownWeek[] {
  return powerDownInstalments(totalVests).map((vests, index) => ({
    at: new Date(start.getTime() + (index + 1) * POWER_DOWN_INTERVAL_MS).toISOString(),
    hp: amountOf(vestsToHp(vests, ratio), "HP"),
  }));
}

// ---------------------------------------------------------------------------------------------
// Memos

/** A transfer memo as shown: nothing, encrypted (never decrypted here), or plain text (rendered as text, never HTML). */
export type Memo = { kind: "none" } | { kind: "encrypted" } | { kind: "text"; text: string };

/** Encrypted memos are "#" followed by a long base58 text (Hive's memo encryption output). */
const ENCRYPTED_MEMO = /^#[1-9A-HJ-NP-Za-km-z]{20,}$/;

export function memoOf(memo: string | null | undefined): Memo {
  const text = (memo ?? "").trim();
  if (text === "") return { kind: "none" };
  if (ENCRYPTED_MEMO.test(text)) return { kind: "encrypted" };
  return { kind: "text", text };
}

// ---------------------------------------------------------------------------------------------
// Resource bars (voting power, RC): percent now and hours to full

export interface ManaDisplay {
  /** Percent with one decimal. */
  percent: number;
  /** Whole hours until full (rounded up); 0 when full. */
  hoursToFull: number;
}

export function manaDisplay(current: number, max: number, regenerationSeconds: number): ManaDisplay {
  const level = manaFill(current, max, regenerationSeconds);
  if (!level) return { percent: 0, hoursToFull: 0 };
  return { percent: Math.round((Math.min(current, max) / max) * 1000) / 10, hoursToFull: Math.ceil(level.secondsToFull / 3600) };
}

// ---------------------------------------------------------------------------------------------
// The DTOs

export interface Delegation {
  /** The other account: the delegatee for outgoing delegations, the delegator for incoming ones. */
  account: UserRef;
  hp: Amount;
  /** Exact micro-VESTS (outgoing: what "change" and "remove" start from). */
  vests: string;
  /** Outgoing: the earliest time it may be removed (min_delegation_time); incoming: when it was set. Null when unknown. */
  since: string | null;
}

export interface ReturningDelegation {
  hp: Amount;
  /** ISO time the VESTS come back to the delegator. */
  at: string;
}

export interface SavingsWithdrawal {
  requestId: number;
  to: string;
  amount: Amount;
  memo: Memo;
  /** ISO time the withdrawal completes. */
  completeAt: string;
}

export interface PowerDown {
  weeklyHp: Amount;
  /** ISO time of the next instalment. */
  nextAt: string;
  remainingHp: Amount;
  remainingWeeks: number;
}

export interface WalletBalances {
  account: string;
  /** ISO time the numbers were read (the account row; mana is regenerated to this time). */
  asOf: string;
  hive: Amount;
  hbd: Amount;
  hivePower: {
    own: Amount;
    delegatedOut: Amount;
    received: Amount;
    /** own − delegated out + received − the next power-down instalment: what votes with. */
    effective: Amount;
    /** micro-VESTS that can still be delegated: own − delegated − what the power-down still takes. */
    delegatableVests: string;
    /** micro-VESTS that can be powered down: own − delegated out. */
    powerDownableVests: string;
  };
  savings: {
    hive: Amount;
    hbd: Amount;
    /** HBD savings interest, percent per year (the witnesses' median, e.g. 15). */
    hbdInterestPercent: number;
    withdrawals: SavingsWithdrawal[];
  };
  rewards: {
    hive: Amount;
    hbd: Amount;
    hp: Amount;
    /** The exact asset texts a claim of everything sends ("1.000 HIVE", "0.000 HBD", "12.345678 VESTS"). */
    claim: { rewardHive: string; rewardHbd: string; rewardVests: string };
    pending: boolean;
  };
  powerDown: PowerDown | null;
  delegations: {
    outgoing: Delegation[];
    /** Null when the list could not be read (HafSQL unavailable); the totals above still hold. */
    incoming: Delegation[] | null;
    returning: ReturningDelegation[];
  };
  voting: ManaDisplay;
  downvote: ManaDisplay;
  /** Null when the chain did not say. */
  rc: ManaDisplay | null;
  /** Estimated value at the internal median price feed, in milli-HBD (decimal text; shown with `formatPayout`); null without a feed. */
  estimatedValueMilliHbd: string | null;
  /** HBD per HIVE of the median feed ("0.250 HBD"); null without a feed. */
  feedPrice: Amount | null;
  /** The share price, for HP ↔ VESTS in the forms. */
  ratio: VestingRatio;
  /** Pending savings withdrawal request ids, so a new one gets a free id. */
  savingsRequestIds: number[];
}

// ---------------------------------------------------------------------------------------------
// History

/**
 * History filters and the operation types each one reads (hafd.operation_types ids, checked on
 * the public HafSQL node 2026-12-22; docs/HAFSQL_NOTES.md).
 */
export const HISTORY_FILTERS = {
  transfers: [2],
  power: [3, 4, 56],
  delegations: [40, 62],
  savings: [32, 33, 34, 59, 55],
  rewards: [39, 51, 52, 63, 64],
} as const satisfies Record<string, readonly number[]>;

export type HistoryFilter = "all" | keyof typeof HISTORY_FILTERS;
export const HISTORY_FILTER_NAMES: readonly HistoryFilter[] = ["all", ...(Object.keys(HISTORY_FILTERS) as (keyof typeof HISTORY_FILTERS)[])];
export const isHistoryFilter = (value: unknown): value is HistoryFilter =>
  typeof value === "string" && (HISTORY_FILTER_NAMES as readonly string[]).includes(value);

/** The operation type ids a filter reads. */
export function historyOpTypes(filter: HistoryFilter): number[] {
  return filter === "all" ? Object.values(HISTORY_FILTERS).flat() : [...HISTORY_FILTERS[filter]];
}

export type HistoryKind =
  | "transfer-in"
  | "transfer-out"
  | "power-up"
  | "power-up-sent"
  | "power-up-received"
  | "power-down-start"
  | "power-down-cancel"
  | "power-down-payment"
  | "power-down-routed"
  | "power-down-received"
  | "delegate"
  | "delegate-remove"
  | "delegation-received"
  | "delegation-ended"
  | "delegation-returned"
  | "savings-deposit"
  | "savings-deposit-received"
  | "savings-withdraw-request"
  | "savings-withdraw-cancel"
  | "savings-withdraw-done"
  | "interest"
  | "claim"
  | "author-reward"
  | "curation-reward"
  | "beneficiary-reward"
  | "producer-reward";

/** An amount of a history row (HP converted at today's share price). */
export interface HistoryAmount extends Amount {
  /** +: money in, −: money out, none: neither (a delegation, a request). */
  sign: "in" | "out" | "none";
}

export interface HistoryEntry {
  /** The account operation sequence number: unique per account, the cursor. */
  id: string;
  kind: HistoryKind;
  /** ISO time. */
  at: string;
  counterpart: UserRef | null;
  amounts: HistoryAmount[];
  memo: Memo;
  /** The post a reward is for, as a site path; null otherwise. */
  postUrl: string | null;
}

export interface HistoryPage {
  entries: HistoryEntry[];
  /** Pass back for the next (older) page; null at the end. */
  cursor: string | null;
  /** ISO "now" of the read, for relative times. */
  asOf: string;
}

/** Rows a history page shows. */
export const HISTORY_PAGE_SIZE = 50;

/** A history cursor: a positive integer sequence number as text. */
export const isHistoryCursor = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{0,15}$/.test(value);

/** The cache tag of an account's wallet data (balances and history): invalidated after the owner's actions. */
export const walletTag = (account: string) => `wallet:${account}`;
