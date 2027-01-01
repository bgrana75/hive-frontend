import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { z } from "zod";

import { assetSchema, unitsOf, vestsToHp } from "@/domain/asset/asset";
import { BRIDGE_OPTIONS, isUnknownOnChain } from "@/domain/content/bridge.data";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { avatarUrl } from "@/domain/media/media";
import type { PostingAuthority } from "@/domain/session/challenge";
import { REFUSED, refusable, shareRecentRead, shortenOnFallback, unlessRefused, type Refused } from "@/domain/source/source.data";
import { amountOf } from "@/domain/wallet/wallet";
import { getVestingRatio } from "@/domain/wallet/wallet.data";
import { chainTimeSchema } from "@/lib/hive-time";
import { createLastGood } from "@/lib/last-good";
import { hafsql, hafsqlOutageOf, readWithFallback, type Sourced } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";
import { singleton } from "@/server/singleton";

import type { ProfileList } from "./profile-tabs";
import {
  encodeUserListCursor,
  keRatio,
  profileMetadata,
  rawReputationOf,
  reputationScore,
  toUserRef,
  USER_LIST_PAGE_SIZE,
  type AuthorKe,
  type User,
  type UserListCursor,
  type UserListPage,
  type UserProfile,
} from "./user";

/**
 * The users DAL: an account's profile and its followers / following lists from hivemind (HafSQL),
 * and its current posting authority from a Hive API node (login).
 *
 * Caching (CLAUDE.md §4): profiles and list pages are public and change slowly (a profile edit, a
 * new follower), so they are cached across requests per account (`userTag`): profile 10 minutes,
 * list pages 5 minutes. A busy profile costs the shared node one profile query per 10 minutes.
 * A profile header is kept for a day after its last read (stale-while-revalidate): the first
 * visitor after a quiet spell sees it at once, possibly up to a day old (follower counts), while
 * it is read again in the background; the account's own edits expire it at once
 * (`invalidateUserProfile`). Unknown accounts are cached too (as null), so junk URLs cannot turn
 * into a stream of lookups.
 */

const PROFILE_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 86_400 } as const;
const LIST_CACHE_LIFE = { stale: 60, revalidate: 300, expire: 1_800 } as const;
/** An account's KE moves slowly (rewards pay out weekly, stake changes rarely): an hour per account. */
const KE_CACHE_LIFE = { stale: 300, revalidate: 3_600, expire: 7_200 } as const;
/** A page waits at most this long on the shared node; then the view shows its error state. */
const READ_OPTIONS = { timeoutMs: 5_000, maxAttempts: 2 } as const;
/** A big list (33,000 followers) reads every follow row of the account once: about 0.1 s warm, 1.1 s cold. */
const LIST_READ_OPTIONS = { timeoutMs: 8_000, maxAttempts: 1 } as const;

/** Tag of everything cached about one account (its profile and lists). */
export const userTag = (account: string) => `user:${account}`;

/** hivemind's account row: `hive_accounts_view` (reputation) plus the lite info view's post count. */
interface HafsqlProfileRow {
  name: string;
  created_at: Date;
  reputation: string;
  followers: number;
  following: number;
  /** Posts and comments (`hive_accounts_info_view_lite`; bigint, so text). Absent from list rows. */
  post_count?: string | number | null;
  posting_json_metadata: string | null;
  json_metadata: string | null;
}

/** The ONE place a hivemind account row becomes a User. */
export function toUser(row: Pick<HafsqlProfileRow, "name" | "reputation" | "posting_json_metadata" | "json_metadata">): User {
  const metadata = profileMetadata(row.posting_json_metadata, row.json_metadata);
  return {
    ...toUserRef(row.name),
    displayName: metadata.displayName ?? row.name,
    reputation: reputationScore(row.reputation),
    about: metadata.about,
  };
}

/** A row's post count as a number; null when missing or not a whole non-negative number. */
function postCountOf(value: HafsqlProfileRow["post_count"]): number | null {
  if (value === null || value === undefined) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

/**
 * The ONE place a hivemind account row becomes a UserProfile: `toUser` plus the header's fields.
 * `ownHp`: the account's own Hive Power in milli-HP (`vestsToHp` of its own VESTS), or null when
 * it could not be read.
 */
export function toUserProfile(row: HafsqlProfileRow, ownHp: bigint | null = null): UserProfile {
  const metadata = profileMetadata(row.posting_json_metadata, row.json_metadata);
  return {
    ...toUser(row),
    // The header shows it at 64px and more: the 128px picture, sharp on dense screens.
    avatarUrl: avatarUrl(row.name, "medium"),
    coverUrl: metadata.coverUrl,
    location: metadata.location,
    website: metadata.website,
    joinedAt: row.created_at.toISOString(),
    followers: row.followers,
    following: row.following,
    postCount: postCountOf(row.post_count),
    ownHp: ownHp === null ? null : amountOf(ownHp, "HP"),
  };
}

/**
 * The profile header of `account`, or null when there is no such account. One query by unique
 * indexes (hive_accounts.name, account_reputations); the post count is hivemind's own count over
 * `hive_posts (author_id)` (20 ms for an account with 40,000 posts and comments, 2026-12-23).
 * Throws `ProfileUnavailableError` when no source can read it now and no last good row is kept
 * (`isProfileUnavailable`); other errors as they are.
 */
export async function getUserProfile(account: string): Promise<UserProfile | null> {
  await connection();
  if (!isAccountName(account)) return null;
  const profile = await cachedUserProfile(account);
  if (profile === "unavailable") throw new ProfileUnavailableError(account);
  return profile;
}

/** No source can read the profile now (HafSQL reserved or down, and the Hive API refusing or failing). */
export class ProfileUnavailableError extends Error {
  constructor(account: string) {
    super(`The profile of ${account} cannot be read now`);
    this.name = "ProfileUnavailableError";
  }
}

async function cachedUserProfile(account: string): Promise<UserProfile | null | "unavailable"> {
  "use cache";
  cacheLife(PROFILE_CACHE_LIFE);
  cacheTag(userTag(account));
  let read: [Sourced<HafsqlProfileRow | null>, Awaited<ReturnType<typeof readOwnHp>>];
  try {
    read = await Promise.all([readProfileRow(account), readOwnHp(account)]);
  } catch (error) {
    if (hafsqlOutageOf(error) === null) throw error;
    // An expected failure is an answer, kept as briefly as a fallback answer (repeats are cheap), so
    // nothing is thrown out of the cache and logged as a render error.
    shortenOnFallback("fallback");
    return "unavailable";
  }
  const [{ value: row, source }, ownHp] = read;
  // A profile whose Hive Power could not be read is kept only as long as a fallback answer, so the
  // number comes back soon instead of after the full cache life.
  shortenOnFallback(source, row && ownHp === null ? "fallback" : undefined);
  return row ? toUserProfile(row, ownHp) : null;
}

/**
 * Whether `account` exists, by the same read as its profile (hivemind, else `bridge.get_profile`),
 * uncached: for the proxy's existence check (src/domain/existence), which keeps its own memo.
 * `missing` only when both sources say so (`missConfirmed`); `unknown` when one could not answer;
 * `unavailable` when none could and no last good row is kept. Never throws.
 */
export async function accountPresence(account: string): Promise<"exists" | "missing" | "unknown" | "unavailable"> {
  try {
    const { value, missConfirmed } = await readProfileRow(account);
    if (value) return "exists";
    return missConfirmed ? "missing" : "unknown";
  } catch (error) {
    return hafsqlOutageOf(error) === null ? "unknown" : "unavailable";
  }
}

/** Whether getUserProfile failed because no source can answer now (`ProfileUnavailableError`, or an outage error). */
export function isProfileUnavailable(error: unknown): boolean {
  return error instanceof ProfileUnavailableError || hafsqlOutageOf(error) !== null;
}

/** The profile row of `account`, or null when it does not exist: the ONE read behind getUserProfile and accountPresence. */
function readProfileRow(account: string) {
  // The proxy's check and the page's header read it moments apart: one HafSQL query for both.
  return shareRecentRead(`user.profile:${account}`, () => readProfileRowNow(account));
}

/**
 * The last profile row read per account: when HafSQL may not or cannot answer and the Hive API fails
 * too, the header still renders from it (marked as a fallback answer, so it is cached briefly).
 */
const lastGoodProfiles = singleton("user.profile.last-good", () => createLastGood<HafsqlProfileRow>({ max: 2_000 }));

async function readProfileRowNow(account: string): Promise<Sourced<HafsqlProfileRow | null>> {
  try {
    const read = await readProfileRowFromSources(account);
    if (read.value) lastGoodProfiles.set(account, read.value);
    return read;
  } catch (error) {
    const kept = hafsqlOutageOf(error) !== null ? lastGoodProfiles.get(account) : undefined;
    if (kept) return { value: kept, source: "fallback" };
    throw error;
  }
}

function readProfileRowFromSources(account: string) {
  return readWithFallback<HafsqlProfileRow | null>({
    name: "user.profile",
    budget: "lookup",
    primary: async () => {
      const [found] = await hafsql.query<HafsqlProfileRow>(
        `SELECT v.name, v.created_at, v.reputation, v.followers, v.following, l.post_count, v.posting_json_metadata, v.json_metadata
         FROM hivemind_app.hive_accounts_view v
         LEFT JOIN hivemind_app.hive_accounts_info_view_lite l ON l.id = v.id
         WHERE v.name = $1`,
        [account],
        READ_OPTIONS,
      );
      return found ?? null;
    },
    fallback: async () => {
      try {
        const profile = await hiveRpc.call("bridge.get_profile", { account }, bridgeProfileSchema, BRIDGE_OPTIONS);
        return bridgeProfileRow(profile);
      } catch (error) {
        if (isUnknownOnChain(error)) return null;
        throw error;
      }
    },
    // An account created a moment ago is on chain before hivemind has it; an unknown one is a
    // 404 only when the Hive API does not know it either.
    isMiss: (row) => row === null,
  });
}

/** What we read of `bridge.get_profile` / `get_profiles`: hivemind's account row as JSON. */
const bridgeProfileSchema = z.object({
  name: z.string(),
  created: chainTimeSchema,
  reputation: z.number().catch(25),
  stats: z.object({ followers: z.number().int().catch(0), following: z.number().int().catch(0) }),
  post_count: z.number().int().nonnegative().nullable().catch(null),
  /** The profile metadata, already parsed (posting metadata, else the older account metadata). */
  metadata: z.unknown(),
});

/**
 * A bridge profile (the Hive API fallback) as the row hivemind's view gives, so the same mappers
 * build the User: the metadata as the posting metadata text, the display score back to a raw
 * reputation (`rawReputationOf`).
 */
export function bridgeProfileRow(profile: z.infer<typeof bridgeProfileSchema>): HafsqlProfileRow {
  return {
    name: profile.name,
    created_at: profile.created,
    reputation: rawReputationOf(profile.reputation),
    followers: profile.stats.followers,
    following: profile.stats.following,
    post_count: profile.post_count,
    posting_json_metadata: JSON.stringify(profile.metadata ?? {}),
    json_metadata: null,
  };
}

interface HafsqlListRow extends Pick<HafsqlProfileRow, "name" | "reputation" | "posting_json_metadata" | "json_metadata"> {
  id: number;
  block_num: number;
}

/**
 * Who follows `account` (`followers`) or whom it follows (`following`), newest follows first, one
 * page after `cursor`. `hivemind_app.follows` by its `(following)` or `(follower, following)` index,
 * sorted by the follow's block, with each account's profile from `hive_accounts_view` by primary
 * key. When HafSQL is unavailable, the first page comes from a Hive API node, degraded (by name,
 * not by date, and no further pages: the node's order and cursor are not ours). An empty page
 * degraded "refused" when the reads were refused now. Throws when both fail, or for a later page
 * while HafSQL is down.
 */
export async function getUserList(account: string, list: ProfileList, cursor: UserListCursor | null): Promise<UserListPage> {
  await connection();
  if (!isAccountName(account)) return { users: [], nextCursor: null };
  return cachedUserList(account, list, cursor?.blockNum ?? null, cursor?.id ?? null);
}

const followListSchema = z.array(z.object({ follower: z.string(), following: z.string() }));

async function cachedUserList(account: string, list: ProfileList, blockNum: number | null, id: number | null): Promise<UserListPage> {
  "use cache";
  cacheLife(LIST_CACHE_LIFE);
  cacheTag(userTag(account));
  const refused: UserListPage = { users: [], nextCursor: null, degraded: "refused" };
  return refusable("user.list", () => readUserList(account, list, blockNum, id), refused);
}

async function readUserList(account: string, list: ProfileList, blockNum: number | null, id: number | null): Promise<UserListPage> {
  const [self, other] = list === "followers" ? ["following", "follower"] : ["follower", "following"];
  const { value: page, source } = await readWithFallback<UserListPage>({
    name: "user.list",
    budget: "list",
    primary: async () => {
      const rows = await hafsql.query<HafsqlListRow>(
        `WITH page AS (
           SELECT f.${other} AS id, f.block_num FROM hivemind_app.follows f
           WHERE f.${self} = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
             AND ($2::int IS NULL OR (f.block_num, f.${other}) < ($2::int, $3::int))
           ORDER BY f.block_num DESC, f.${other} DESC LIMIT $4)
         SELECT p.id, p.block_num, v.name, v.reputation, v.posting_json_metadata, v.json_metadata
         FROM page p JOIN hivemind_app.hive_accounts_view v ON v.id = p.id
         ORDER BY p.block_num DESC, p.id DESC`,
        [account, blockNum, id, USER_LIST_PAGE_SIZE + 1],
        LIST_READ_OPTIONS,
      );
      const shown = rows.slice(0, USER_LIST_PAGE_SIZE);
      const last = shown.at(-1);
      return {
        users: shown.map(toUser),
        nextCursor: rows.length > USER_LIST_PAGE_SIZE && last ? encodeUserListCursor({ blockNum: last.block_num, id: last.id }) : null,
      };
    },
    fallback: async () => {
      if (blockNum !== null) throw new Error("user.list: later pages need HafSQL");
      const method = list === "followers" ? "condenser_api.get_followers" : "condenser_api.get_following";
      const follows = await hiveRpc.call(method, [account, "", "blog", USER_LIST_PAGE_SIZE], followListSchema, BRIDGE_OPTIONS);
      const names = follows.map((row) => (list === "followers" ? row.follower : row.following));
      if (names.length === 0) return { users: [], nextCursor: null };
      const profiles = await hiveRpc.call("bridge.get_profiles", { accounts: names }, z.array(bridgeProfileSchema), BRIDGE_OPTIONS);
      return { users: profiles.map((profile) => toUser(bridgeProfileRow(profile))), nextCursor: null, degraded: true };
    },
  });
  shortenOnFallback(source);
  return page;
}

// ---------------------------------------------------------------------------------------------
// Login

const authoritySchema = z.object({
  weight_threshold: z.number().int().nonnegative(),
  account_auths: z.array(z.tuple([z.string(), z.number().int()])),
  key_auths: z.array(z.tuple([z.string(), z.number().int()])),
});

const accountsSchema = z.array(z.object({ name: z.string(), posting: authoritySchema }));

/**
 * The account's posting authority, or null when there is no such account. Read fresh from a Hive
 * API node, never cached (a key change or a revoked authority must apply at once). Throws when no
 * node answers.
 */
export async function getPostingAuthority(account: string): Promise<PostingAuthority | null> {
  if (!isAccountName(account)) return null;
  const [found] = await hiveRpc.call("condenser_api.get_accounts", [[account]], accountsSchema, { timeoutMs: 6_000 });
  if (!found || found.name !== account) return null;
  return {
    weightThreshold: found.posting.weight_threshold,
    keyAuths: found.posting.key_auths,
    accountAuths: found.posting.account_auths,
  };
}

// ---------------------------------------------------------------------------------------------
// KE ratio (the reputation badge's popover)

const bigInteger = z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]).transform((value) => BigInt(value));
const stakeAccountsSchema = z.array(
  z.object({ name: z.string(), vesting_shares: assetSchema, posting_rewards: bigInteger, curation_rewards: bigInteger }),
);
/** The KE popover waits for its answer; the profile header waits at most this long for its Hive Power, then shows without it. */
const KE_READ_TIMEOUT_MS = 6_000;
const PROFILE_HP_TIMEOUT_MS = 2_500;

/**
 * An account's own stake and lifetime rewards from `condenser_api.get_accounts` (HafSQL has no
 * lifetime totals and hivemind no stake), with the share price: the ONE read behind the profile's
 * Hive Power and the KE ratio. Null for an unknown account or a non-VESTS answer. Throws when no
 * Hive API node answers.
 */
async function readAccountStake(account: string, timeoutMs: number): Promise<{ ownHp: bigint; postingRewards: bigint; curationRewards: bigint } | null> {
  const [accounts, ratio] = await Promise.all([
    hiveRpc.call("condenser_api.get_accounts", [[account]], stakeAccountsSchema, { timeoutMs }),
    getVestingRatio(),
  ]);
  const row = accounts.find(({ name }) => name === account);
  if (!row || row.vesting_shares.symbol !== "VESTS") return null;
  return { ownHp: vestsToHp(unitsOf(row.vesting_shares), ratio), postingRewards: row.posting_rewards, curationRewards: row.curation_rewards };
}

/** The profile's own Hive Power in milli-HP, or null when it cannot be read now (never throws). */
async function readOwnHp(account: string): Promise<bigint | null> {
  try {
    return (await readAccountStake(account, PROFILE_HP_TIMEOUT_MS))?.ownHp ?? null;
  } catch {
    return null;
  }
}

/**
 * An account's KE ratio (`keRatio`), read when a reader opens its reputation badge, never while
 * rendering a list: one `condenser_api.get_accounts` (the lifetime rewards and own VESTS; HafSQL has
 * no lifetime totals) and the cached share price, cached an hour per account. Null for an unknown
 * account. `ReadRefusedError` when the Hive API refused the read now (the popover shows no KE).
 * Throws when no Hive API node answers.
 */
export async function getAuthorKe(account: string): Promise<AuthorKe | null> {
  if (!isAccountName(account)) return null;
  return unlessRefused("user.ke", await cachedAuthorKe(account));
}

async function cachedAuthorKe(account: string): Promise<AuthorKe | null | Refused> {
  "use cache";
  cacheLife(KE_CACHE_LIFE);
  cacheTag(userTag(account));
  return refusable("user.ke", () => readAuthorKe(account), REFUSED);
}

async function readAuthorKe(account: string): Promise<AuthorKe | null> {
  const stake = await readAccountStake(account, KE_READ_TIMEOUT_MS);
  return stake ? { ke: keRatio({ postingRewards: stake.postingRewards, curationRewards: stake.curationRewards }, stake.ownHp) } : null;
}
