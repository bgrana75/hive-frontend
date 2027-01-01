import "server-only";

import { cacheLife, cacheTag, updateTag } from "next/cache";
import { z } from "zod";

import { assetSchema, decimalTextToUnits, formatUnits, unitsOf, vestsToHp, type Asset, type VestingRatio } from "@/domain/asset/asset";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { REFUSED, refusable, shortenOnFallback, unlessRefused, type Refused } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";
import { DOWNVOTE_POOL_PERCENT, effectiveVests, FULL_WEIGHT, MANA_REGENERATION_SECONDS, RC_REGENERATION_SECONDS, regeneratedMana } from "@/domain/vote/vote";
import { accountsSchema as votingAccountsSchema, toVotingAccount } from "@/domain/vote/vote.data";
import { hafsql, readWithFallback } from "@/server/hafsql";
import { chainTimeSchema, chainTimeText as chainTime, fromChainTime } from "@/lib/hive-time";
import { hiveRpc } from "@/server/hive-rpc";

import { amountOf, HISTORY_PAGE_SIZE, historyOpTypes, manaDisplay, memoOf, VESTS_PRECISION, walletTag, type Delegation, type HistoryFilter, type HistoryPage, type ReturningDelegation, type SavingsWithdrawal, type WalletBalances } from "./wallet";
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

/**
 * The current share price (cached 60 s with the other chain-wide facts): VESTS → HP for any reader.
 * Throws `ReadRefusedError` when the Hive API refused the read (an expected refusal: callers that can
 * do without Hive Power catch it, `refusable` does inside a cache).
 */
export async function getVestingRatio(): Promise<VestingRatio> {
  return (await chainFacts()).ratio;
}

/** The chain-wide facts, or `ReadRefusedError` when the Hive API refused them (cached briefly as "refused"). */
async function chainFacts(): Promise<ChainFacts> {
  return unlessRefused("wallet.chain", await getChainFacts());
}

async function getChainFacts(): Promise<ChainFacts | Refused> {
  "use cache";
  cacheLife(GLOBAL_CACHE_LIFE);
  cacheTag("wallet-chain");
  return refusable("wallet.chain", readChainFacts, REFUSED);
}

async function readChainFacts(): Promise<ChainFacts> {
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

/** An account's balances from the Hive API; null for no such account, "refused" when the Hive API refused the read. */
async function getAccountFacts(account: string): Promise<AccountFacts | null | Refused> {
  "use cache";
  cacheLife(ACCOUNT_CACHE_LIFE);
  cacheTag(walletTag(account));
  return refusable("wallet.account", () => readAccountFacts(account), REFUSED);
}

async function readAccountFacts(account: string): Promise<AccountFacts | null> {
  // All in parallel, but the account decides: for an unknown account the node rejects the
  // delegation reads (an assertion), which must give "no such account", not an error.
  const details = Promise.all([
    hiveRpc.call("condenser_api.get_savings_withdraw_from", [account], savingsWithdrawalsSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_vesting_delegations", [account, "", DELEGATION_LIST_LIMIT], outgoingSchema, RPC_OPTIONS),
    hiveRpc.call("condenser_api.get_expiring_vesting_delegations", [account, "1970-01-01T00:00:00", 100], expiringSchema, RPC_OPTIONS),
    hiveRpc.call("rc_api.find_rc_accounts", { accounts: [account] }, rcSchema, RPC_OPTIONS).catch(() => null),
  ]);
  details.catch(() => undefined);
  const accounts = await hiveRpc.call("condenser_api.get_accounts", [[account]], z.array(walletAccountSchema), RPC_OPTIONS);
  const row = accounts.find(({ name }) => name === account);
  if (!row) return null;
  const [withdrawals, outgoing, expiring, rc] = await details;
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

/**
 * Delegations to `account`, largest first (HafSQL, by the delegatee index; 170–270 ms measured
 * 2026-12-22). Null when HafSQL refused the read (an anonymous reader, or busy): the wallet shows
 * the list as unavailable.
 */
async function getIncomingDelegations(account: string): Promise<IncomingRow[] | null> {
  "use cache";
  cacheLife(ACCOUNT_CACHE_LIFE);
  cacheTag(walletTag(account));
  return refusable("wallet.incoming", () => readIncomingDelegations(account), null);
}

function readIncomingDelegations(account: string): Promise<IncomingRow[]> {
  return hafsql.query<IncomingRow>(
    `SELECT delegator, vests::text AS vests, "timestamp" FROM hafsql.delegations WHERE delegatee = $1 ORDER BY vests DESC LIMIT $2`,
    [account, DELEGATION_LIST_LIMIT],
    HAFSQL_OPTIONS,
  );
}

const ZERO = BigInt(0);
const maxZero = (value: bigint) => (value > ZERO ? value : ZERO);

/** The ONE mapper: chain facts → the WalletBalances DTO. Exported for tests. */
export function toWalletBalances(
  facts: AccountFacts,
  chain: ChainFacts,
  incoming: IncomingRow[] | null,
  now: Date,
): WalletBalances {
  const { row, ratio } = { row: facts.row, ratio: chain.ratio };
  const hp = (vests: bigint) => amountOf(vestsToHp(vests, ratio), "HP");
  const liquid = (asset: Asset) => amountOf(unitsOf(asset), asset.symbol === "HBD" ? "HBD" : "HIVE");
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
          const vests = decimalTextToUnits(entry.vests, VESTS_PRECISION);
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
    estimatedValueMilliHbd: valueMilliHbd === null ? null : valueMilliHbd.toString(),
    feedPrice: chain.price ? amountOf((BigInt(1000) * BigInt(chain.price.baseUnits)) / BigInt(chain.price.quoteUnits), "HBD") : null,
    ratio,
    savingsRequestIds: facts.withdrawals.map((entry) => entry.request_id),
  };
}

/**
 * The wallet of `account` (public: balances are on chain), null when there is no such account, or
 * "unavailable" when the Hive API refused the reads now (the page shows its error notice; nothing
 * is thrown). Throws when no Hive API node answers; incoming delegations alone may be missing (null)
 * if HafSQL fails or refuses.
 */
export async function getWallet(account: string): Promise<WalletBalances | null | "unavailable"> {
  if (!isAccountName(account)) return null;
  const [facts, chain, incoming] = await Promise.all([
    getAccountFacts(account),
    getChainFacts(),
    getIncomingDelegations(account).catch(() => null),
  ]);
  if (facts === REFUSED || chain === REFUSED) return "unavailable";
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
async function readHistory(account: string, filter: HistoryFilter, cursor: string | null): Promise<HistoryPage | null> {
  "use cache";
  cacheLife(HISTORY_CACHE_LIFE);
  cacheTag(walletTag(account));
  return refusable("wallet.history", () => readHistoryPage(account, filter, cursor), null);
}

async function readHistoryPage(account: string, filter: HistoryFilter, cursor: string | null): Promise<HistoryPage> {
  const [{ value: rows, source }, chain] = await Promise.all([
    readWithFallback<HistoryQueryRow[]>({
      name: "wallet.history",
      budget: "history",
      primary: () =>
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
      fallback: () => chainHistoryRows(account, historyOpTypes(filter), cursor),
    }),
    chainFacts(),
  ]);
  shortenOnFallback(source);
  const kept = rows.slice(0, HISTORY_PAGE_SIZE);
  const context = { account, ratio: chain.ratio };
  return {
    entries: kept.flatMap((row) => {
      const entry = toHistoryEntry({ seq: row.seq, opTypeId: row.op_type_id, at: row.timestamp, body: row.body?.value }, context);
      return entry ? [entry] : [];
    }),
    cursor: rows.length > HISTORY_PAGE_SIZE ? (kept.at(-1)?.seq ?? null) : null,
    asOf: new Date().toISOString(),
  };
}

/** Operation type names as the account history API writes them, by HafSQL's op type id (HISTORY_FILTERS' ids). */
const OP_TYPE_NAMES: Readonly<Record<number, string>> = {
  2: "transfer_operation",
  3: "transfer_to_vesting_operation",
  4: "withdraw_vesting_operation",
  32: "transfer_to_savings_operation",
  33: "transfer_from_savings_operation",
  34: "cancel_transfer_from_savings_operation",
  39: "claim_reward_balance_operation",
  40: "delegate_vesting_shares_operation",
  51: "author_reward_operation",
  52: "curation_reward_operation",
  55: "interest_operation",
  56: "fill_vesting_withdraw_operation",
  59: "fill_transfer_from_savings_operation",
  62: "return_vesting_delegation_operation",
  63: "comment_benefactor_reward_operation",
  64: "producer_reward_operation",
};
const OP_TYPE_IDS = new Map(Object.entries(OP_TYPE_NAMES).map(([id, name]) => [name, Number(id)]));

/**
 * The account history API's operation filter for op type ids: bit n of `low` for ids below 64, of
 * `high` for the rest. Sent as decimal texts: the values exceed JavaScript's exact integers.
 */
export function historyOperationFilter(opTypes: readonly number[]): { operation_filter_low: string; operation_filter_high: string } {
  const bits = (ids: number[]) => ids.reduce((mask, id) => mask | (BigInt(1) << BigInt(id)), BigInt(0)).toString();
  return {
    operation_filter_low: bits(opTypes.filter((id) => id < 64)),
    operation_filter_high: bits(opTypes.filter((id) => id >= 64).map((id) => id - 64)),
  };
}

const accountHistorySchema = z.object({
  history: z.array(z.tuple([z.number().int(), z.object({ timestamp: chainTimeSchema, op: z.object({ type: z.string(), value: z.unknown() }) })])),
});

/**
 * One page of history from a Hive API node (the fallback): `account_history_api.get_account_history`
 * filtered to the same operation types, walked back from the cursor. Its index is the account's own
 * operation number, the same as HafSQL's `account_op_seq_no` (the account history API is served
 * from the same HAF tables), so cursors carry over. Bodies are `{ type, value }` with NAI amounts,
 * as in `hafsql.haf_operations`: the same mapper reads them. Newest first, as the HafSQL page.
 */
export async function chainHistoryRows(account: string, opTypes: readonly number[], cursor: string | null): Promise<HistoryQueryRow[]> {
  const start = cursor === null ? -1 : Number(cursor) - 1;
  if (start === -1 && cursor !== null) return [];
  const { history } = await hiveRpc.call(
    "account_history_api.get_account_history",
    // The API refuses a limit above start + 1 (it walks back from start).
    { account, start, limit: start === -1 ? HISTORY_PAGE_SIZE + 1 : Math.min(HISTORY_PAGE_SIZE + 1, start + 1), ...historyOperationFilter(opTypes) },
    accountHistorySchema,
    { timeoutMs: 6_000 },
  );
  return history
    .flatMap(([seq, { timestamp, op }]) => {
      const opTypeId = OP_TYPE_IDS.get(op.type);
      return opTypeId === undefined ? [] : [{ seq: String(seq), op_type_id: opTypeId, timestamp, body: { value: op.value } }];
    })
    .reverse();
}

/**
 * A page of history (public), or null when the reads were refused now (an anonymous reader and a
 * spent Hive API budget; the page shows its error notice). Throws when HafSQL is unavailable or too
 * slow and the fallback fails.
 */
export async function getWalletHistory(account: string, filter: HistoryFilter, cursor: string | null): Promise<HistoryPage | null> {
  if (!isAccountName(account)) return { entries: [], cursor: null, asOf: new Date().toISOString() };
  return readHistory(account, filter, cursor);
}
