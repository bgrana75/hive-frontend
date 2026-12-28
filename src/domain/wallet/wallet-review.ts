import { parseAsset, unitsOf, type VestingRatio, vestsToHp } from "@/domain/asset/asset";
import type { MoneyOperation } from "@/lib/hive-operations";

import { amountOf, DELEGATION_RETURN_DAYS, formatAmountWithSymbol, POWER_DOWN_WEEKS, powerDownInstalments, SAVINGS_WITHDRAW_DAYS } from "./wallet";

/**
 * The review step of every money action, read from the operation that will be signed (not from the
 * form), so what the user confirms is exactly what their wallet is asked to send. Pure and tested.
 * Governance votes share the shape (`governanceReviewOf`, src/domain/governance/governance-review.ts).
 * Labels and notes are message keys (`WalletActions.review.*`); values are plain text.
 */

export type ReviewAction =
  | "transfer"
  | "power-up"
  | "power-down"
  | "power-down-cancel"
  | "delegate"
  | "delegate-remove"
  | "savings-deposit"
  | "savings-withdraw"
  | "savings-cancel"
  // Governance (src/domain/governance/governance-review.ts):
  | "witness-vote"
  | "witness-unvote"
  | "witness-proxy"
  | "witness-proxy-clear"
  | "proposal-vote"
  | "proposal-unvote";

export type ReviewRowLabel =
  | "from"
  | "to"
  | "account"
  | "amount"
  | "vests"
  | "memo"
  | "weekly"
  | "delegatee"
  | "request"
  | "witness"
  | "proxy"
  | "proposal";

export interface ReviewRow {
  label: ReviewRowLabel;
  value: string;
}

/** What the user must know before signing; each is a sentence in the messages. */
export type ReviewNote =
  | "irreversible"
  | "memo-public"
  | "power-up-locked"
  | "power-down-weeks"
  | "power-down-replaces"
  | "power-down-cancel"
  | "delegation-total"
  | "delegation-return"
  | "savings-delay"
  | "savings-cancel"
  | "witness-vote"
  | "witness-unvote"
  | "proxy-set"
  | "proxy-clear"
  | "proposal-vote"
  | "proposal-unvote"
  | "active-key";

export interface Review {
  action: ReviewAction;
  rows: ReviewRow[];
  notes: ReviewNote[];
  /** Numbers for the notes' placeholders. */
  values: { weeks: number; days: number };
}

/** The notes' placeholders when a review has nothing of its own to fill in. */
export const REVIEW_VALUES = { weeks: POWER_DOWN_WEEKS, days: 0 };
const VALUES = REVIEW_VALUES;

/** "1,234.567 HIVE" from an operation's asset text (VESTS become HP at `ratio`). */
function shown(assetText: string, ratio: VestingRatio, locale: string): string {
  const asset = parseAsset(assetText);
  if (asset.symbol === "VESTS") return formatAmountWithSymbol(amountOf(vestsToHp(unitsOf(asset), ratio), "HP"), locale);
  return formatAmountWithSymbol(amountOf(unitsOf(asset), asset.symbol), locale);
}

const memoRow = (memo: string): ReviewRow[] => (memo === "" ? [] : [{ label: "memo", value: memo }]);

/**
 * The review of one money operation. `context.poweringDown`: a power-down is running (a new one
 * replaces it). `context.currentDelegationVests`: the delegation to this delegatee now, if any.
 */
export function reviewOf(
  operation: MoneyOperation,
  ratio: VestingRatio,
  locale: string,
  context: { poweringDown?: boolean; currentDelegationVests?: string | null } = {},
): Review {
  const [name, op] = operation;
  switch (name) {
    case "transfer":
      return {
        action: "transfer",
        rows: [
          { label: "from", value: `@${op.from}` },
          { label: "to", value: `@${op.to}` },
          { label: "amount", value: shown(op.amount, ratio, locale) },
          ...memoRow(op.memo),
        ],
        notes: [...(op.memo === "" ? [] : (["memo-public"] as const)), "irreversible", "active-key"],
        values: VALUES,
      };
    case "transfer_to_vesting":
      return {
        action: "power-up",
        rows: [
          { label: "from", value: `@${op.from}` },
          { label: "to", value: `@${op.to}` },
          { label: "amount", value: shown(op.amount, ratio, locale) },
        ],
        notes: ["power-up-locked", ...(op.from === op.to ? [] : (["irreversible"] as const)), "active-key"],
        values: VALUES,
      };
    case "withdraw_vesting": {
      const vests = unitsOf(parseAsset(op.vesting_shares));
      if (vests === BigInt(0)) {
        return { action: "power-down-cancel", rows: [{ label: "account", value: `@${op.account}` }], notes: ["power-down-cancel", "active-key"], values: VALUES };
      }
      const instalments = powerDownInstalments(vests);
      const weekly = instalments[0];
      return {
        action: "power-down",
        rows: [
          { label: "account", value: `@${op.account}` },
          { label: "amount", value: shown(op.vesting_shares, ratio, locale) },
          { label: "weekly", value: formatAmountWithSymbol(amountOf(vestsToHp(weekly, ratio), "HP"), locale) },
          { label: "vests", value: op.vesting_shares },
        ],
        notes: ["power-down-weeks", ...(context.poweringDown ? (["power-down-replaces"] as const) : []), "active-key"],
        values: { ...VALUES, weeks: instalments.length },
      };
    }
    case "delegate_vesting_shares": {
      const vests = unitsOf(parseAsset(op.vesting_shares));
      const current = context.currentDelegationVests ? BigInt(context.currentDelegationVests) : BigInt(0);
      if (vests === BigInt(0)) {
        return {
          action: "delegate-remove",
          rows: [
            { label: "from", value: `@${op.delegator}` },
            { label: "delegatee", value: `@${op.delegatee}` },
          ],
          notes: ["delegation-return", "active-key"],
          values: { ...VALUES, days: DELEGATION_RETURN_DAYS },
        };
      }
      return {
        action: "delegate",
        rows: [
          { label: "from", value: `@${op.delegator}` },
          { label: "delegatee", value: `@${op.delegatee}` },
          { label: "amount", value: shown(op.vesting_shares, ratio, locale) },
          { label: "vests", value: op.vesting_shares },
        ],
        notes: ["delegation-total", ...(vests < current ? (["delegation-return"] as const) : []), "active-key"],
        values: { ...VALUES, days: DELEGATION_RETURN_DAYS },
      };
    }
    case "transfer_to_savings":
      return {
        action: "savings-deposit",
        rows: [
          { label: "from", value: `@${op.from}` },
          { label: "to", value: `@${op.to}` },
          { label: "amount", value: shown(op.amount, ratio, locale) },
          ...memoRow(op.memo),
        ],
        notes: ["savings-delay", ...(op.memo === "" ? [] : (["memo-public"] as const)), ...(op.from === op.to ? [] : (["irreversible"] as const)), "active-key"],
        values: { ...VALUES, days: SAVINGS_WITHDRAW_DAYS },
      };
    case "transfer_from_savings":
      return {
        action: "savings-withdraw",
        rows: [
          { label: "from", value: `@${op.from}` },
          { label: "to", value: `@${op.to}` },
          { label: "amount", value: shown(op.amount, ratio, locale) },
          ...memoRow(op.memo),
        ],
        notes: ["savings-delay", ...(op.memo === "" ? [] : (["memo-public"] as const)), ...(op.from === op.to ? [] : (["irreversible"] as const)), "active-key"],
        values: { ...VALUES, days: SAVINGS_WITHDRAW_DAYS },
      };
    case "cancel_transfer_from_savings":
      return {
        action: "savings-cancel",
        rows: [
          { label: "account", value: `@${op.from}` },
          { label: "request", value: String(op.request_id) },
        ],
        notes: ["savings-cancel", "active-key"],
        values: VALUES,
      };
  }
}
