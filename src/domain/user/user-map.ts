import { z } from "zod";

import { avatarUrl } from "@/domain/media/media";
import { amountOf } from "@/domain/wallet/wallet";
import { chainTimeSchema } from "@/lib/hive-time";

import { profileMetadata, rawReputationOf, reputationScore, toUserRef, type User, type UserProfile } from "./user";

/**
 * An account as hivemind's row gives it (or `bridge.get_profile` as the same row) and the ONE
 * mappers to `User` and `UserProfile`. Pure: the DAL (user.data.ts) and the browser's chain reads
 * (src/client-chain) share them.
 */

/** hivemind's account row: `hive_accounts_view` (reputation) plus the lite info view's post count. */
export interface HafsqlProfileRow {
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

/** What we read of `bridge.get_profile` / `get_profiles`: hivemind's account row as JSON. */
export const bridgeProfileSchema = z.object({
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

/** Rows of `condenser_api.get_followers` / `get_following`. */
export const followListSchema = z.array(z.object({ follower: z.string(), following: z.string() }));

/** The Hive API method of a followers or following list. */
export const followListMethod = (list: "followers" | "following") => (list === "followers" ? "condenser_api.get_followers" : "condenser_api.get_following");

/** The ONE mapping of a follow list's rows to the listed accounts' names (the server's fallback and the reader's browser). */
export const followNamesOf = (rows: z.infer<typeof followListSchema>, list: "followers" | "following"): string[] =>
  rows.map((row) => (list === "followers" ? row.follower : row.following));
