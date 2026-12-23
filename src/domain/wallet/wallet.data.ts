import "server-only";

import { cacheLife, cacheTag, updateTag } from "next/cache";
import { z } from "zod";

import { SITE } from "@/config/site";
import { assetSchema, formatUnits, formatUnitsForDisplay, unitsOf, type Asset } from "@/domain/asset/asset";
import { formatPayout } from "@/domain/content/content";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { toUserRef } from "@/domain/user/user";
import { DOWNVOTE_POOL_PERCENT, effectiveVests, FULL_WEIGHT, MANA_REGENERATION_SECONDS, RC_REGENERATION_SECONDS, regeneratedMana } from "@/domain/vote/vote";
import { accountsSchema as votingAccountsSchema, toVotingAccount } from "@/domain/vote/vote.data";
import { hafsql } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import {
  amountOf,
  HISTORY_PAGE_SIZE,
  historyOpTypes,
  manaDisplay,
  memoOf,
  vestsToHp,
  walletTag,
  type Delegation,
  type HistoryFilter,
  type HistoryPage,
  type ReturningDelegation,
  type SavingsWithdrawal,
  type VestingRatio,
  type WalletBalances,
} from "./wallet";
import { toHistoryEntry } from "./wallet-history";

/**
 * The wallet DAL.
 *
 * Balances come from Hive API nodes, not HafSQL (CLAUDE.md §6: HafSQL first, RPC for what it cannot
 * give). For money the RPC read is the right source: it returns the chain's exact asset amounts for
 * the head block (liquid, savings, unclaimed rewards, VESTS, power-down rate and next date, the
 * manabars), plus pending savings withdrawals and returning delegations, which HafSQL does not
 * expose; HafSQL's balance views lag the head by a block or more and carry HP computed in floating
 * point. Incoming delegations are the exception: no RPC call lists them by delegatee, so they come
 * from HafSQL (`hafsql.delegations`, indexed on delegatee). History is HafSQL's operation index.
 *
 * Caching: per account for 30 s (tag `walletTag(account)`, expired by the owner's actions through
 * `refreshWallet`); chain-wide facts (share price, interest rate, price feed) for 60 s; history
 * pages for 60 s under the same per-account tag. Mana is regenerated to the time of the request.
 */

const ACCOUNT_CACHE_LIFE = { stale: 15, revalidate: 30, expire: 120 } as const;
const GLOBAL_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 600 } as const;
const HISTORY_CACHE_LIFE = { stale: 30, revalidate: 60, expire: 300 } as const;
const RPC_OPTIONS = { timeoutMs: 6_000 } as const;
const HAFSQL_OPTIONS = { timeoutMs: 6_000, maxAttempts: 1 } as const;
/** Outgoing and incoming delegations listed, largest first. */
export const DELEGATION_LIST_LIMIT = 250;

const bigNumber = z.union([z.number(), z.string().regex(/^-?\d+$/)]);
const chainTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
/** Chain times are UTC without a zone. */
const fromChainTime = (time: string) => new Date(`${time}Z`);
/** The chain writes "no power-down" as the maximum time. */
const NO_WITHDRAWAL = "1969-12-31T23:59:59";

/** Exported for tests (the mapper's input is what this schema parses). */
export const walletAccountSchema = votingAccountsSchema.element.extend({
  balance: assetSchema,
  hbd_balance: assetSchema,
  savings_balance: assetSchema,
  savings_hbd_balance: assetSchema,
  reward_hive_balance: assetSchema,
  reward_hbd_balance: assetSchema,
  reward_vesting_balance: assetSchema,
  savings_withdraw_requests: z.number().int(),
  // Exact integers (micro-VESTS) here; the vote schema reads them as doubles.
  to_withdraw: bigNumber.transform(String),
  withdrawn: bigNumber.transform(String),
});
type WalletAccountRow = z.infer<typeof walletAccountSchema>;

const globalsSchema = z.object({
  total_vesting_fund_hive: assetSchema,
  total_vesting_shares: assetSchema,
  hbd_interest_rate: z.number().int().nonnegative(),
});
const priceSchema = z.object({ base: assetSchema, quote: assetSchema });
const savingsWithdrawalsSchema = z.array(
  z.object({ to: z.string(), memo: z.string().catch(""), request_id: z.number().int(), amount: assetSchema, complete: chainTime }),
);
export const outgoingSchema = z.array(z.object({ delegatee: z.string(), vesting_shares: assetSchema, min_delegation_time: chainTime }));
const expiringSchema = z.array(z.object({ vesting_shares: assetSchema, expiration: chainTime }));
const rcSchema = z.object({
  rc_accounts: z.array(
    z.object({ account: z.string(), max_rc: bigNumber, rc_manabar: z.object({ current_mana: bigNumber, last_update_time: z.number() }) }),
  ),
});

export interface ChainFacts {
  ratio: VestingRatio;
  hbdInterestRate: number;
  /** The median feed as integer units: HBD (base) per HIVE (quote); null when unavailable. */
  price: { baseUnits: string; quoteUnits: string } | null;
}

async function getChainFacts(): Promise<ChainFacts> {
  "use cache";
  cacheLife(GLOBAL_CACHE_LIFE);
  cacheTag("wallet-chain");
  const [globals, price] = await Promise.all([
    hiveRpc.call("condenser_api.get_dynamic_global_properties", [], globalsSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_current_median_history_price", [], priceSchema, RPC_OPTIONS).catch(() => null),
  ]);
  return {
    ratio: { fundUnits: globals.total_vesting_fund_hive.units, sharesUnits: globals.total_vesting_shares.units },
    hbdInterestRate: globals.hbd_interest_rate,
    price:
      price && price.base.symbol === "HBD" && price.quote.symbol === "HIVE" && unitsOf(price.quote) > BigInt(0)
        ? { baseUnits: price.base.units, quoteUnits: price.quote.units }
        : null,
  };
}

export interface AccountFacts {
  row: WalletAccountRow;
  readAt: string;
  withdrawals: z.infer<typeof savingsWithdrawalsSchema>;
  outgoing: z.infer<typeof outgoingSchema>;
  expiring: z.infer<typeof expiringSchema>;
  rc: { maxRc: number; currentMana: number; lastUpdate: number } | null;
}

async function getAccountFacts(account: string): Promise<AccountFacts | null> {
  "use cache";
  cacheLife(ACCOUNT_CACHE_LIFE);
  cacheTag(walletTag(account));
  const [accounts, withdrawals, outgoing, expiring, rc] = await Promise.all([
    hiveRpc.call("condenser_api.get_accounts", [[account]], z.array(walletAccountSchema), RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_savings_withdraw_from", [account], savingsWithdrawalsSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_vesting_delegations", [account, "", DELEGATION_LIST_LIMIT], outgoingSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_expiring_vesting_delegations", [account, "1970-01-01T00:00:00", 100], expiringSchema, RPC_OPTIONS),
    hiveRpc.call("rc_api.find_rc_accounts", { accounts: [account] }, rcSchema, RPC_OPTIONS).catch(() => null),
  ]);
  const row = accounts.find(({ name }) => name === account);
  if (!row) return null;
  const rcRow = rc?.rc_accounts.find((entry) => entry.account === account);
  return {
    row,
    readAt: new Date().toISOString(),
    withdrawals,
    outgoing,
    expiring,
    rc: rcRow
      ? { maxRc: Number(rcRow.max_rc), currentMana: Number(rcRow.rc_manabar.current_mana), lastUpdate: rcRow.rc_manabar.last_update_time }
      : null,
  };
}

export interface IncomingRow {
  delegator: string;
  vests: string;
  timestamp: Date | null;
}

/** Delegations to `account`, largest first (HafSQL, by the delegatee index; 170–270 ms measured 2026-12-22). */
async function getIncomingDelegations(account: string): Promise<IncomingRow[]> {
  "use cache";
  cacheLife(ACCOUNT_CACHE_LIFE);
  cacheTag(walletTag(account));
  return hafsql.query<IncomingRow>(
    `SELECT delegator, vests::text AS vests, "timestamp" FROM hafsql.delegations WHERE delegatee = $1 ORDER BY vests DESC LIMIT $2`,
    [account, DELEGATION_LIST_LIMIT],
    HAFSQL_OPTIONS,
  );
}

/** Whole VESTS with 6 places as text ("1626.488851") → micro-VESTS. */
const wholeVestsToUnits = (text: string) => {
  const [whole, fraction = ""] = text.split(".");
  return BigInt(`${whole}${fraction.padEnd(6, "0").slice(0, 6)}`);
};

const ZERO = BigInt(0);
const maxZero = (value: bigint) => (value > ZERO ? value : ZERO);

/** The ONE mapper: chain facts → the WalletBalances DTO. Exported for tests. */
export function toWalletBalances(
  facts: AccountFacts,
  chain: ChainFacts,
  incoming: IncomingRow[] | null,
  now: Date,
  locale: string = SITE.defaultLocale,
): WalletBalances {
  const { row, ratio } = { row: facts.row, ratio: chain.ratio };
  const hp = (vests: bigint) => amountOf(vestsToHp(vests, ratio), "HP", locale);
  const liquid = (asset: Asset) => amountOf(unitsOf(asset), asset.symbol === "HBD" ? "HBD" : "HIVE", locale);
  const nowSeconds = now.getTime() / 1000;

  const ownVests = unitsOf(row.vesting_shares);
  const delegatedVests = unitsOf(row.delegated_vesting_shares);
  const receivedVests = unitsOf(row.received_vesting_shares);
  const toWithdraw = BigInt(row.to_withdraw);
  const withdrawn = BigInt(row.withdrawn);
  const rate = unitsOf(row.vesting_withdraw_rate);
  const poweringDown = !row.next_vesting_withdrawal.startsWith(NO_WITHDRAWAL) && rate > ZERO;
  const leftToWithdraw = poweringDown ? maxZero(toWithdraw - withdrawn) : ZERO;
  const nextInstalment = leftToWithdraw < rate ? leftToWithdraw : rate;
  const effective = maxZero(ownVests - delegatedVests + receivedVests - nextInstalment);

  // The vote maths works in doubles (an estimate); the exact integers above are what money uses.
  const voting = toVotingAccount({ ...row, to_withdraw: Number(row.to_withdraw), withdrawn: Number(row.withdrawn) });
  const upMax = effectiveVests(voting);
  const downMax = (upMax * DOWNVOTE_POOL_PERCENT) / FULL_WEIGHT;

  const rewardVests = unitsOf(row.reward_vesting_balance);
  const ownHiveForValue = unitsOf(row.balance) + unitsOf(row.savings_balance) + vestsToHp(ownVests, ratio);
  const valueMilliHbd = chain.price
    ? (ownHiveForValue * BigInt(chain.price.baseUnits)) / BigInt(chain.price.quoteUnits) + unitsOf(row.hbd_balance) + unitsOf(row.savings_hbd_balance)
    : null;

  const savingsWithdrawals: SavingsWithdrawal[] = facts.withdrawals
    .map((entry) => ({
      requestId: entry.request_id,
      to: entry.to,
      amount: liquid(entry.amount),
      memo: memoOf(entry.memo),
      completeAt: fromChainTime(entry.complete).toISOString(),
    }))
    .sort((a, b) => a.completeAt.localeCompare(b.completeAt));

  const outgoing: Delegation[] = facts.outgoing
    .map((entry) => ({
      account: toUserRef(entry.delegatee),
      hp: hp(unitsOf(entry.vesting_shares)),
      vests: entry.vesting_shares.units,
      since: fromChainTime(entry.min_delegation_time).toISOString(),
    }))
    .sort((a, b) => (BigInt(b.vests) > BigInt(a.vests) ? 1 : BigInt(b.vests) < BigInt(a.vests) ? -1 : 0));

  const returning: ReturningDelegation[] = facts.expiring.map((entry) => ({
    hp: hp(unitsOf(entry.vesting_shares)),
    at: fromChainTime(entry.expiration).toISOString(),
  }));

  return {
    account: row.name,
    asOf: facts.readAt,
    hive: liquid(row.balance),
    hbd: liquid(row.hbd_balance),
    hivePower: {
      own: hp(ownVests),
      delegatedOut: hp(delegatedVests),
      received: hp(receivedVests),
      effective: hp(effective),
      delegatableVests: maxZero(ownVests - delegatedVests - leftToWithdraw).toString(),
      powerDownableVests: maxZero(ownVests - delegatedVests).toString(),
    },
    savings: {
      hive: liquid(row.savings_balance),
      hbd: liquid(row.savings_hbd_balance),
      hbdInterestPercent: chain.hbdInterestRate / 100,
      withdrawals: savingsWithdrawals,
    },
    rewards: {
      hive: liquid(row.reward_hive_balance),
      hbd: liquid(row.reward_hbd_balance),
      hp: hp(rewardVests),
      claim: {
        rewardHive: `${formatUnits(unitsOf(row.reward_hive_balance), 3)} HIVE`,
        rewardHbd: `${formatUnits(unitsOf(row.reward_hbd_balance), 3)} HBD`,
        rewardVests: `${formatUnits(rewardVests, 6)} VESTS`,
      },
      pending: unitsOf(row.reward_hive_balance) > ZERO || unitsOf(row.reward_hbd_balance) > ZERO || rewardVests > ZERO,
    },
    powerDown: poweringDown
      ? {
          weeklyHp: hp(rate),
          nextAt: fromChainTime(row.next_vesting_withdrawal).toISOString(),
          remainingHp: hp(leftToWithdraw),
          remainingWeeks: Number((leftToWithdraw + rate - BigInt(1)) / rate),
        }
      : null,
    delegations: {
      outgoing,
      incoming:
        incoming?.map((entry) => {
          const vests = wholeVestsToUnits(entry.vests);
          return { account: toUserRef(entry.delegator), hp: hp(vests), vests: vests.toString(), since: entry.timestamp?.toISOString() ?? null };
        }) ?? null,
      returning,
    },
    voting: manaDisplay(regeneratedMana(voting.votingManabar, upMax, nowSeconds), upMax, MANA_REGENERATION_SECONDS),
    downvote: manaDisplay(regeneratedMana(voting.downvoteManabar, downMax, nowSeconds), downMax, MANA_REGENERATION_SECONDS),
    rc: facts.rc
      ? manaDisplay(
          regeneratedMana({ currentMana: facts.rc.currentMana, lastUpdate: facts.rc.lastUpdate }, facts.rc.maxRc, nowSeconds, RC_REGENERATION_SECONDS),
          facts.rc.maxRc,
          RC_REGENERATION_SECONDS,
        )
      : null,
    estimatedValue: valueMilliHbd === null ? null : formatPayout(valueMilliHbd, locale),
    feedPrice: chain.price ? `${formatUnitsForDisplay((BigInt(1000) * BigInt(chain.price.baseUnits)) / BigInt(chain.price.quoteUnits), 3, locale)} HBD` : null,
    ratio,
    savingsRequestIds: facts.withdrawals.map((entry) => entry.request_id),
  };
}

/**
 * The wallet of `account` (public: balances are on chain), or null when there is no such account.
 * Throws when no Hive API node answers; incoming delegations alone may be missing (null) if HafSQL
 * fails.
 */
export async function getWallet(account: string): Promise<WalletBalances | null> {
  if (!isAccountName(account)) return null;
  const [facts, chain, incoming] = await Promise.all([
    getAccountFacts(account),
    getChainFacts(),
    getIncomingDelegations(account).catch(() => null),
  ]);
  return facts ? toWalletBalances(facts, chain, incoming, new Date()) : null;
}

/**
 * Expires `account`'s cached balances and history after one of its own transactions (Server
 * Actions only: Next.js re-renders the page in the action's response, read-your-own-writes).
 */
export function invalidateWallet(account: string): void {
  updateTag(walletTag(account));
}

/** Whether a Hive account exists (the transfer form's recipient check). Throws when no node answers. */
export async function accountExists(account: string): Promise<boolean> {
  if (!isAccountName(account)) return false;
  const found = await hiveRpc.call("condenser_api.get_accounts", [[account]], z.array(z.object({ name: z.string() })), RPC_OPTIONS);
  return found.some(({ name }) => name === account);
}

interface HistoryQueryRow {
  seq: string;
  op_type_id: number;
  timestamp: Date;
  body: { value?: unknown } | null;
}

/**
 * One page of `account`'s financial operations, newest first (hafsql-hive skill §12: the account's
 * operation index walked by `account_op_seq_no`, the page picked in a MATERIALIZED CTE, then joined
 * to the operations). Bounded by the cursor and LIMIT; measured 170–700 ms for typical accounts,
 * up to ~3.5 s for the transfers filter on accounts with millions of operations (2026-12-22,
 * docs/HAFSQL_NOTES.md).
 */
async function readHistory(account: string, filter: HistoryFilter, cursor: string | null): Promise<HistoryPage> {
  "use cache";
  cacheLife(HISTORY_CACHE_LIFE);
  cacheTag(walletTag(account));
  const [rows, chain] = await Promise.all([
    hafsql.query<HistoryQueryRow>(
      `WITH page AS MATERIALIZED (
         SELECT ao.account_op_seq_no, ao.operation_id
         FROM hafd.account_operations ao
         WHERE ao.account_id = (SELECT id FROM hafd.accounts WHERE name = $1)
           AND ao.op_type_id = ANY($2::int[])
           AND ($3::bigint IS NULL OR ao.account_op_seq_no < $3::bigint)
         ORDER BY ao.account_op_seq_no DESC
         LIMIT $4
       )
       SELECT p.account_op_seq_no::text AS seq, o.op_type_id, o.timestamp, o.body
       FROM page p
       JOIN hafsql.haf_operations o ON o.id = p.operation_id
       ORDER BY p.account_op_seq_no DESC`,
      [account, historyOpTypes(filter), cursor, HISTORY_PAGE_SIZE + 1],
      { timeoutMs: 8_000, maxAttempts: 1 },
    ),
    getChainFacts(),
  ]);
  const kept = rows.slice(0, HISTORY_PAGE_SIZE);
  const context = { account, ratio: chain.ratio, locale: SITE.defaultLocale };
  return {
    entries: kept.flatMap((row) => {
      const entry = toHistoryEntry({ seq: row.seq, opTypeId: row.op_type_id, at: row.timestamp, body: row.body?.value }, context);
      return entry ? [entry] : [];
    }),
    cursor: rows.length > HISTORY_PAGE_SIZE ? (kept.at(-1)?.seq ?? null) : null,
    asOf: new Date().toISOString(),
  };
}

/** A page of history (public). Throws when HafSQL is unavailable or too slow. */
export async function getWalletHistory(account: string, filter: HistoryFilter, cursor: string | null): Promise<HistoryPage> {
  if (!isAccountName(account)) return { entries: [], cursor: null, asOf: new Date().toISOString() };
  return readHistory(account, filter, cursor);
}
