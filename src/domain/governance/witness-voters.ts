import { z } from "zod";

import { vestsToHp, type VestingRatio } from "@/domain/asset/asset";
import { toUserRef, type UserRef } from "@/domain/user/user";
import { amountOf, type Amount } from "@/domain/wallet/wallet";

/**
 * Who votes for a witness, with weight. Read by the reader's browser from the HAF block explorer's
 * REST API (`GET /hafbe-api/witnesses/{witness}/voters`, docs/HAFSQL_NOTES.md §19), which keeps the
 * chain's current witness votes with each voter's governance stake. A voter's weight is what counts
 * toward the witness: its own VESTS plus the VESTS proxied to it (`vests` = `account_vests` +
 * `proxied_vests`). Accounts that vote through a proxy are not listed: their stake is inside their
 * proxy's `proxied_vests`, so nothing is counted twice. Pure: the schema, the sorts and the mapper.
 */

export const WITNESS_VOTER_SORTS = ["weight", "newest"] as const;
export type WitnessVoterSort = (typeof WITNESS_VOTER_SORTS)[number];

/** The block explorer's sort for ours. */
export const HAFBE_VOTER_SORT: Record<WitnessVoterSort, "vests" | "timestamp"> = { weight: "vests", newest: "timestamp" };

/** Voters per page ("Show more"). */
export const WITNESS_VOTERS_PAGE_SIZE = 50;

export interface WitnessVoter {
  voter: UserRef;
  /** What counts toward the witness: own stake plus stake proxied to the voter, in HP (milli-HP). */
  weightHp: Amount;
  /** The part of it proxied to the voter by others. */
  proxiedHp: Amount;
  /** When the vote was cast (ISO). */
  votedAt: string;
}

export interface WitnessVotersPage {
  voters: WitnessVoter[];
  /** The next page's number (as text), null at the end. */
  next: string | null;
  /** Direct voters in all. */
  total: number;
  /** When it was read (ISO): the reference for relative times. */
  asOf: string;
}

const units = z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]).transform(String);

/** A voter row's time: the explorer writes ISO with or without a zone mark; read as UTC. */
const voteTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  .transform((text) => new Date(/Z|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text}Z`).toISOString());

/** `GET /witnesses/{witness}/voters`: VESTS as integer micro-VESTS. Exported for tests. */
export const hafbeVotersSchema = z.object({
  total_votes: z.number().int().nonnegative(),
  total_pages: z.number().int().nonnegative(),
  voters: z.array(z.object({ voter_name: z.string(), vests: units, proxied_vests: units.catch("0"), timestamp: voteTime })),
});
export type HafbeVoters = z.infer<typeof hafbeVotersSchema>;

/** The ONE place a block explorer voters page becomes a `WitnessVotersPage`. */
export function toWitnessVotersPage(body: HafbeVoters, page: number, ratio: VestingRatio, asOf: string): WitnessVotersPage {
  return {
    voters: body.voters.map((row) => ({
      voter: toUserRef(row.voter_name),
      weightHp: amountOf(vestsToHp(BigInt(row.vests), ratio), "HP"),
      proxiedHp: amountOf(vestsToHp(BigInt(row.proxied_vests), ratio), "HP"),
      votedAt: row.timestamp,
    })),
    next: page < body.total_pages ? String(page + 1) : null,
    total: body.total_votes,
    asOf,
  };
}

/** A page cursor ("1", "2", …) as a number; 1 for none or anything else. */
export const voterPageOf = (cursor: string | null): number => {
  const page = cursor && /^\d{1,5}$/.test(cursor) ? Number(cursor) : 1;
  return page >= 1 ? page : 1;
};
