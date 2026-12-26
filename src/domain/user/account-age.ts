/**
 * When an account was created on Hive, as our database keeps it for the authors we mirror (table
 * `account_age`, filled by the ingest's `account-ages` stream). Pure; runs on the server and in the
 * browser. The DAL is `account-age.data.ts`.
 */

/** How many authors one pass looks up at most, and how many names go in one query or API call. */
export const ACCOUNT_AGE_INGEST = {
  /** Authors per pass: the backlog of a fresh table (about 3,000 authors) clears in two passes. */
  maxPerPass: 2_000,
  /** Names per HafSQL query (`= ANY`, by hive_accounts' unique name index: ~190 ms for 1,000). */
  hafsqlBatch: 1_000,
  /** Names per `condenser_api.get_accounts` call on a chain pass. */
  rpcBatch: 100,
} as const;

/** One author's creation time, as written to `account_age`. The ONE shape both ingest paths produce. */
export interface AccountAgeRow {
  account: string;
  created_at: Date;
}

/**
 * The rows to store for the names asked about, from what a source answered (name → creation time).
 * Names the source did not know are left out, so a pass after hivemind catches up (it trails the
 * chain by a few blocks) finds them again; answers for names not asked about are ignored.
 */
export function toAccountAgeRows(asked: readonly string[], answered: ReadonlyMap<string, Date>): AccountAgeRow[] {
  return asked.flatMap((account) => {
    const created = answered.get(account);
    return created && !Number.isNaN(created.getTime()) ? [{ account, created_at: created }] : [];
  });
}

/** Whole days between an account's creation and `asOf` (0 on the first day). */
export function accountAgeDays(createdAt: Date, asOf: Date): number {
  return Math.max(0, Math.floor((asOf.getTime() - createdAt.getTime()) / 86_400_000));
}

/** The `reputations` stream (author-reputation.data.ts): For you's spam floor, never a ranking term. */
export const AUTHOR_REPUTATION_INGEST = {
  /** A stored reputation is read again after this long (it moves slowly; a flag shows within a day). */
  maxAgeHours: 24,
  /** Authors per pass. */
  maxPerPass: 2_000,
  hafsqlBatch: 1_000,
  rpcBatch: 100,
} as const;

/** One author's reputation as written to `account_age`. */
export interface ReputationRow {
  account: string;
  reputation: string;
  reputation_at: Date;
}

/** The rows for the names asked about: integral raw values only; names the source did not know are left out. */
export function toReputationRows(asked: readonly string[], answered: ReadonlyMap<string, string>, at: Date): ReputationRow[] {
  return asked.flatMap((account) => {
    const raw = answered.get(account)?.trim();
    return raw !== undefined && /^-?\d+$/.test(raw) ? [{ account, reputation: raw, reputation_at: at }] : [];
  });
}
