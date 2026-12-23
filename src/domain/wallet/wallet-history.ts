import { z } from "zod";

import { routes } from "@/config/routes";
import { type Asset, assetSchema, unitsOf, type VestingRatio, vestsToHp } from "@/domain/asset/asset";
import { toUserRef } from "@/domain/user/user";

import { amountOf, memoOf, type HistoryAmount, type HistoryEntry, type HistoryKind } from "./wallet";

/**
 * One financial operation of an account → a HistoryEntry, seen from that account (a transfer is
 * "in" or "out", a delegation "given" or "received"). Pure and tested; the DAL validates nothing
 * else about the operation body (wallet.data.ts). Unknown or malformed bodies give null and are
 * left out. VESTS are shown as HP at today's share price (the usual front-end convention).
 */

const name = z.string().min(1);
const memo = z.string().catch("");

const SCHEMAS = {
  2: z.object({ from: name, to: name, amount: assetSchema, memo }),
  3: z.object({ from: name, to: name, amount: assetSchema }),
  4: z.object({ account: name, vesting_shares: assetSchema }),
  56: z.object({ from_account: name, to_account: name, withdrawn: assetSchema, deposited: assetSchema }),
  40: z.object({ delegator: name, delegatee: name, vesting_shares: assetSchema }),
  62: z.object({ account: name, vesting_shares: assetSchema }),
  32: z.object({ from: name, to: name, amount: assetSchema, memo }),
  33: z.object({ from: name, to: name, amount: assetSchema, memo, request_id: z.number().int() }),
  34: z.object({ from: name, request_id: z.number().int() }),
  59: z.object({ from: name, to: name, amount: assetSchema, memo, request_id: z.number().int() }),
  55: z.object({ owner: name, interest: assetSchema }),
  39: z.object({ account: name, reward_hive: assetSchema, reward_hbd: assetSchema, reward_vests: assetSchema }),
  51: z.object({ author: name, permlink: z.string(), hbd_payout: assetSchema, hive_payout: assetSchema, vesting_payout: assetSchema }),
  52: z.object({ curator: name, author: name, permlink: z.string(), reward: assetSchema }),
  63: z.object({ benefactor: name, author: name, permlink: z.string(), hbd_payout: assetSchema, hive_payout: assetSchema, vesting_payout: assetSchema }),
  64: z.object({ producer: name, vesting_shares: assetSchema }),
} as const;

type OpTypeId = keyof typeof SCHEMAS;
type Body<Id extends OpTypeId> = z.infer<(typeof SCHEMAS)[Id]>;

export interface HistoryRow {
  seq: string;
  opTypeId: number;
  at: Date;
  /** The operation body (`haf_operations.body.value`). */
  body: unknown;
}

interface Context {
  account: string;
  ratio: VestingRatio;
  locale: string;
}

const isOpType = (id: number): id is OpTypeId => Object.hasOwn(SCHEMAS, id);

/** An asset as a history amount: VESTS become HP; zero amounts are dropped by the caller. */
function historyAmount(asset: Asset, sign: HistoryAmount["sign"], context: Context): HistoryAmount {
  if (asset.symbol === "VESTS") {
    return { display: `${amountOf(vestsToHp(unitsOf(asset), context.ratio), "HP", context.locale).display} HP`, symbol: "HP", sign };
  }
  return { display: `${amountOf(unitsOf(asset), asset.symbol, context.locale).display} ${asset.symbol}`, symbol: asset.symbol, sign };
}

const nonZero = (assets: Asset[]) => assets.filter((asset) => unitsOf(asset) !== BigInt(0));

type Mapped = Pick<HistoryEntry, "kind" | "amounts"> & Partial<Pick<HistoryEntry, "counterpart" | "memo" | "postUrl">>;

const MAPPERS: { [Id in OpTypeId]: (body: Body<Id>, context: Context) => Mapped | null } = {
  2: (op, c) => {
    const out = op.from === c.account;
    return {
      kind: out ? "transfer-out" : "transfer-in",
      counterpart: toUserRef(out ? op.to : op.from),
      amounts: [historyAmount(op.amount, out ? "out" : "in", c)],
      memo: memoOf(op.memo),
    };
  },
  3: (op, c) => {
    if (op.from === op.to) return { kind: "power-up", amounts: [historyAmount(op.amount, "none", c)] };
    const sent = op.from === c.account;
    return {
      kind: sent ? "power-up-sent" : "power-up-received",
      counterpart: toUserRef(sent ? op.to : op.from),
      amounts: [historyAmount(op.amount, sent ? "out" : "in", c)],
    };
  },
  4: (op, c) =>
    unitsOf(op.vesting_shares) === BigInt(0)
      ? { kind: "power-down-cancel", amounts: [] }
      : { kind: "power-down-start", amounts: [historyAmount(op.vesting_shares, "none", c)] },
  56: (op, c) => {
    if (op.from_account === c.account && op.to_account === c.account) {
      return { kind: "power-down-payment", amounts: [historyAmount(op.deposited, "in", c)] };
    }
    const routedOut = op.from_account === c.account;
    return {
      kind: routedOut ? "power-down-routed" : "power-down-received",
      counterpart: toUserRef(routedOut ? op.to_account : op.from_account),
      amounts: [historyAmount(op.deposited, routedOut ? "out" : "in", c)],
    };
  },
  40: (op, c) => {
    const given = op.delegator === c.account;
    const removed = unitsOf(op.vesting_shares) === BigInt(0);
    const kind: HistoryKind = given ? (removed ? "delegate-remove" : "delegate") : removed ? "delegation-ended" : "delegation-received";
    return { kind, counterpart: toUserRef(given ? op.delegatee : op.delegator), amounts: removed ? [] : [historyAmount(op.vesting_shares, "none", c)] };
  },
  62: (op, c) => ({ kind: "delegation-returned", amounts: [historyAmount(op.vesting_shares, "in", c)] }),
  32: (op, c) => {
    const own = op.from === op.to;
    const received = op.to === c.account && !own;
    return {
      kind: received ? "savings-deposit-received" : "savings-deposit",
      counterpart: own ? null : toUserRef(received ? op.from : op.to),
      amounts: [historyAmount(op.amount, own ? "none" : received ? "in" : "out", c)],
      memo: memoOf(op.memo),
    };
  },
  33: (op, c) => ({
    kind: "savings-withdraw-request",
    counterpart: op.to === c.account ? null : toUserRef(op.to),
    amounts: [historyAmount(op.amount, "none", c)],
    memo: memoOf(op.memo),
  }),
  34: () => ({ kind: "savings-withdraw-cancel", amounts: [] }),
  59: (op, c) => {
    const toSelf = op.to === c.account;
    return {
      kind: "savings-withdraw-done",
      counterpart: op.from === op.to ? null : toUserRef(toSelf ? op.from : op.to),
      amounts: [historyAmount(op.amount, toSelf ? "in" : "out", c)],
      memo: memoOf(op.memo),
    };
  },
  55: (op, c) => ({ kind: "interest", amounts: [historyAmount(op.interest, "in", c)] }),
  39: (op, c) => ({
    kind: "claim",
    amounts: nonZero([op.reward_hive, op.reward_hbd, op.reward_vests]).map((asset) => historyAmount(asset, "in", c)),
  }),
  51: (op, c) => ({
    kind: "author-reward",
    amounts: nonZero([op.hbd_payout, op.hive_payout, op.vesting_payout]).map((asset) => historyAmount(asset, "none", c)),
    postUrl: routes.post(op.author, op.permlink),
  }),
  52: (op, c) => ({
    kind: "curation-reward",
    amounts: [historyAmount(op.reward, "none", c)],
    postUrl: routes.post(op.author, op.permlink),
  }),
  // The operation is also in the author's history (their post paid a beneficiary): only the beneficiary's entry is shown.
  63: (op, c) =>
    op.benefactor !== c.account
      ? null
      : {
          kind: "beneficiary-reward",
          counterpart: toUserRef(op.author),
          amounts: nonZero([op.hbd_payout, op.hive_payout, op.vesting_payout]).map((asset) => historyAmount(asset, "none", c)),
          postUrl: routes.post(op.author, op.permlink),
        },
  64: (op, c) => (op.producer === c.account ? { kind: "producer-reward", amounts: [historyAmount(op.vesting_shares, "none", c)] } : null),
};

/** The entry for one row of the account's history, or null to leave it out. */
export function toHistoryEntry(row: HistoryRow, context: Context): HistoryEntry | null {
  if (!isOpType(row.opTypeId)) return null;
  const parsed = SCHEMAS[row.opTypeId].safeParse(row.body);
  if (!parsed.success) return null;
  const mapper = MAPPERS[row.opTypeId] as (body: unknown, context: Context) => Mapped | null;
  const mapped = mapper(parsed.data, context);
  if (!mapped) return null;
  return {
    id: row.seq,
    at: row.at.toISOString(),
    counterpart: null,
    memo: { kind: "none" },
    postUrl: null,
    ...mapped,
  };
}
