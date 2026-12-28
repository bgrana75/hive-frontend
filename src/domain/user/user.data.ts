import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { z } from "zod";

import { assetSchema, unitsOf, vestsToHp } from "@/domain/asset/asset";
import { BRIDGE_OPTIONS, isUnknownOnChain } from "@/domain/content/bridge.data";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { avatarUrl } from "@/domain/media/media";
import type { PostingAuthority } from "@/domain/session/challenge";
import { shareRecentRead, shortenOnFallback } from "@/domain/source/source.data";
import { getVestingRatio } from "@/domain/wallet/wallet.data";
import { chainTimeSchema } from "@/lib/hive-time";
import { hafsql, readWithFallback } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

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

/** The ONE place a hivemind account row becomes a UserProfile: `toUser` plus the header's fields. */
export function toUserProfile(row: HafsqlProfileRow): UserProfile {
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
  };
}

/**
 * The profile header of `account`, or null when there is no such account. One query by unique
 * indexes (hive_accounts.name, account_reputations); the post count is hivemind's own count over
 * `hive_posts (author_id)` (20 ms for an account with 40,000 posts and comments, 2026-12-23).
 * Throws when HafSQL fails.
 */
export async function getUserProfile(account: string): Promise<UserProfile | null> {
  await connection();
  if (!isAccountName(account)) return null;
  return cachedUserProfile(account);
}

async function cachedUserProfile(account: string): Promise<UserProfile | null> {
  "use cache";
  cacheLife(PROFILE_CACHE_LIFE);
  cacheTag(userTag(account));
  const { value: row, source } = await readProfileRow(account);
  shortenOnFallback(source);
  return row ? toUserProfile(row) : null;
}

/**
 * Whether `account` exists, by the same read as its profile (hivemind, else `bridge.get_profile`),
 * uncached: for the proxy's existence check (src/domain/existence), which keeps its own memo.
 * `missing` only when both sources say so (`missConfirmed`); `unknown` when one could not answer.
 * Never throws.
 */
export async function accountPresence(account: string): Promise<"exists" | "missing" | "unknown"> {
  try {
    const { value, missConfirmed } = await readProfileRow(account);
    if (value) return "exists";
    return missConfirmed ? "missing" : "unknown";
  } catch {
    return "unknown";
  }
}

/** The profile row of `account`, or null when it does not exist: the ONE read behind getUserProfile and accountPresence. */
function readProfileRow(account: string) {
  // The proxy's check and the page's header read it moments apart: one HafSQL query for both.
  return shareRecentRead(`user.profile:${account}`, () => readProfileRowNow(account));
}

function readProfileRowNow(account: string) {
  return readWithFallback<HafsqlProfileRow | null>({
    name: "user.profile",
    budget: "lookup",
    primary: async () => {
      const [found] = await hafsql.query<HafsqlProfileRow>(
        `SELECT v.name, v.created_at, v.reputation, v.followers, v.following, v.posting_json_metadata, v.json_metadata
         FROM hivemind_app.hive_accounts_view v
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
 * not by date, and no further pages: the node's order and cursor are not ours). Throws when both
 * fail, or for a later page while HafSQL is down.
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
const keAccountsSchema = z.array(
  z.object({ name: z.string(), vesting_shares: assetSchema, posting_rewards: bigInteger, curation_rewards: bigInteger }),
);

/**
 * An account's KE ratio (`keRatio`), read when a reader opens its reputation badge, never while
 * rendering a list: one `condenser_api.get_accounts` (the lifetime rewards and own VESTS; HafSQL has
 * no lifetime totals) and the cached share price, cached an hour per account. Null for an unknown
 * account. Throws when no Hive API node answers.
 */
export async function getAuthorKe(account: string): Promise<AuthorKe | null> {
  "use cache";
  cacheLife(KE_CACHE_LIFE);
  cacheTag(userTag(account));
  if (!isAccountName(account)) return null;
  const [accounts, ratio] = await Promise.all([
    hiveRpc.call("condenser_api.get_accounts", [[account]], keAccountsSchema, { timeoutMs: 6_000 }),
    getVestingRatio(),
  ]);
  const row = accounts.find(({ name }) => name === account);
  if (!row || row.vesting_shares.symbol !== "VESTS") return null;
  const ownHp = vestsToHp(unitsOf(row.vesting_shares), ratio);
  return { ke: keRatio({ postingRewards: row.posting_rewards, curationRewards: row.curation_rewards }, ownHp) };
}
