import { z } from "zod";

import { formatAsset, parseAmountInput, type AmountInputError } from "@/domain/asset/asset";
import { isAccountName } from "@/domain/content/hive-identifiers";
import type {
  CancelTransferFromSavingsOperation,
  ClaimRewardBalanceOperation,
  DelegateVestingSharesOperation,
  TransferFromSavingsOperation,
  TransferOperation,
  TransferToSavingsOperation,
  TransferToVestingOperation,
  WithdrawVestingOperation,
} from "@/lib/hive-operations";

import { hpToVests, LIQUID_PRECISION, type VestingRatio } from "./wallet";

/**
 * The wallet's money operations: the ONE builder of each, and the checks a form runs before the
 * review step. Pure and exhaustively tested (wallet-operation.test.ts). These operations need the
 * ACTIVE key and are only ever signed in the user's own wallet (`broadcastWithActiveKey` in
 * src/chain); the server never signs them and they are not in the signing registry or the server
 * signer's allow-list (docs/AUTH.md §2, owner's rule).
 *
 * Amounts are integer units (bigint): milli-HIVE / milli-HBD, micro-VESTS. Asset texts come from
 * `formatAsset` only ("1.000 HIVE", "0.000001 VESTS").
 */

export type LiquidSymbol = "HIVE" | "HBD";

/** The longest memo the chain accepts (HIVE_MAX_MEMO_SIZE is 2048 bytes). */
export const MAX_MEMO_BYTES = 2047;

/**
 * Exchange deposit accounts: a transfer to one without a memo is usually lost (the memo identifies
 * the customer), so the form warns. Not exhaustive; a warning, never a block.
 */
export const KNOWN_EXCHANGES: ReadonlySet<string> = new Set([
  "bdhivesteem",
  "binance-hot",
  "bittrex",
  "blocktrades",
  "changelly",
  "deepcrypto8",
  "gateiodeposit",
  "hitbtc-exchange",
  "huobi-pro",
  "ionomy",
  "mxchive",
  "orinoco",
  "poloniex",
  "probithive",
  "upbit-exchange",
  "user.dunamu",
]);

/** The quick amounts a tip offers (in the chosen asset); any other amount can be typed. */
export const TIP_PRESETS: readonly string[] = ["0.100", "0.500", "1.000", "5.000"];

/**
 * Claiming rewards: the account's own unclaimed rewards into its balances. The ONE money-adjacent
 * action the server may sign (posting authority suffices on chain, and nothing leaves the account):
 * a registry action (`claimRewards`, src/domain/signing/signing.ts) with its exact shape in the
 * signer's allow-list. Amounts are the exact asset texts of the wallet DTO (`rewards.claim`).
 */
export const claimRewardsInputSchema = z
  .object({
    rewardHive: z.string().regex(/^\d{1,15}\.\d{3} HIVE$/),
    rewardHbd: z.string().regex(/^\d{1,15}\.\d{3} HBD$/),
    rewardVests: z.string().regex(/^\d{1,15}\.\d{6} VESTS$/),
  })
  .strict()
  .refine((input) => [input.rewardHive, input.rewardHbd, input.rewardVests].some((text) => /[1-9]/.test(text.split(" ")[0])), "nothing to claim");
export type ClaimRewardsInput = z.infer<typeof claimRewardsInputSchema>;

export function claimRewardsOperation(account: string, input: ClaimRewardsInput): ClaimRewardBalanceOperation {
  return ["claim_reward_balance", { account, reward_hive: input.rewardHive, reward_hbd: input.rewardHbd, reward_vests: input.rewardVests }];
}

export const isKnownExchange = (account: string) => KNOWN_EXCHANGES.has(account);

// ---------------------------------------------------------------------------------------------
// Builders (exact operation JSON)

export function transferOperation(from: string, to: string, units: bigint, symbol: LiquidSymbol, memo: string): TransferOperation {
  return ["transfer", { from, to, amount: formatAsset(units, symbol), memo }];
}

/** Power up: HIVE becomes Hive Power of `to` (the sender's own account, or another). */
export function powerUpOperation(from: string, to: string, units: bigint): TransferToVestingOperation {
  return ["transfer_to_vesting", { from, to, amount: formatAsset(units, "HIVE") }];
}

/** Start (replacing any running one) or, with 0, cancel a power-down. */
export function powerDownOperation(account: string, vests: bigint): WithdrawVestingOperation {
  return ["withdraw_vesting", { account, vesting_shares: formatAsset(vests, "VESTS") }];
}

/** Sets the delegation to `delegatee` to exactly `vests` (0 removes it). Not a delta: the new total. */
export function delegateOperation(delegator: string, delegatee: string, vests: bigint): DelegateVestingSharesOperation {
  return ["delegate_vesting_shares", { delegator, delegatee, vesting_shares: formatAsset(vests, "VESTS") }];
}

export function savingsDepositOperation(from: string, to: string, units: bigint, symbol: LiquidSymbol, memo: string): TransferToSavingsOperation {
  return ["transfer_to_savings", { from, to, amount: formatAsset(units, symbol), memo }];
}

export function savingsWithdrawOperation(
  from: string,
  to: string,
  units: bigint,
  symbol: LiquidSymbol,
  requestId: number,
  memo: string,
): TransferFromSavingsOperation {
  return ["transfer_from_savings", { from, request_id: requestId, to, amount: formatAsset(units, symbol), memo }];
}

export function cancelSavingsWithdrawOperation(from: string, requestId: number): CancelTransferFromSavingsOperation {
  return ["cancel_transfer_from_savings", { from, request_id: requestId }];
}

const UINT32_MAX = 0xffff_ffff;

/**
 * A request id for a new savings withdrawal: unique among the account's pending ones (the chain
 * refuses a duplicate). The current time in seconds, stepped past any id in use.
 */
export function nextSavingsRequestId(pending: readonly number[], now: Date): number {
  const used = new Set(pending);
  let id = Math.floor(now.getTime() / 1000) % UINT32_MAX;
  while (used.has(id)) id = (id + 1) % UINT32_MAX;
  return id;
}

// ---------------------------------------------------------------------------------------------
// Form checks: each returns the parsed values or the first problem per field (message keys)

export type AmountError = AmountInputError | "exceeds";
export type RecipientError = "empty" | "invalid" | "self";
export type MemoError = "too-long";

const memoBytes = (memo: string) => new TextEncoder().encode(memo).length;

/** A recipient name as typed ("@Alice " → "alice"): its problem, or null. Whether it exists is asked of the chain separately. */
export function checkRecipient(input: string, from: string, { allowSelf }: { allowSelf: boolean }): { name: string; error: RecipientError | null } {
  const name = input.trim().replace(/^@/, "").toLowerCase();
  if (name === "") return { name, error: "empty" };
  if (!isAccountName(name)) return { name, error: "invalid" };
  if (!allowSelf && name === from) return { name, error: "self" };
  return { name, error: null };
}

/** An amount typed in a field with 3 places, at most `maxUnits`. */
export function checkAmount(input: string, maxUnits: bigint): { units: bigint | null; error: AmountError | null } {
  const parsed = parseAmountInput(input, LIQUID_PRECISION);
  if (!parsed.ok) return { units: null, error: parsed.error };
  if (parsed.units > maxUnits) return { units: parsed.units, error: "exceeds" };
  return { units: parsed.units, error: null };
}

export const checkMemo = (memo: string): MemoError | null => (memoBytes(memo) > MAX_MEMO_BYTES ? "too-long" : null);

/**
 * An HP amount for a delegation or power-down, converted to micro-VESTS (floored) and checked
 * against `maxVests`. The check is on VESTS, the unit the chain checks.
 */
export function checkHpAmount(input: string, ratio: VestingRatio, maxVests: bigint): { vests: bigint | null; hp: bigint | null; error: AmountError | null } {
  const parsed = parseAmountInput(input, LIQUID_PRECISION);
  if (!parsed.ok) return { vests: null, hp: null, error: parsed.error };
  const vests = hpToVests(parsed.units, ratio);
  if (vests <= BigInt(0)) return { vests, hp: parsed.units, error: "zero" };
  if (vests > maxVests) return { vests, hp: parsed.units, error: "exceeds" };
  return { vests, hp: parsed.units, error: null };
}

/** Whether to warn: a transfer to a known exchange without a memo. */
export const needsExchangeMemoWarning = (to: string, memo: string) => isKnownExchange(to) && memo.trim() === "";
