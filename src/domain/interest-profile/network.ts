import { parseAffinityMap, type AffinityMap } from "./interest-profile";

/**
 * The reader's network: authors they do not follow who are followed by several accounts they do
 * follow (docs/RECOMMENDER.md "Network"). Derived from public follow data only, per reader, by the
 * ingest's `network` stream (network.data.ts) at most once a day; stored with the profile
 * (`interest_profile.network`), cleared with it, unused when personalisation is off. Pure.
 *
 * Guards, each a named constant below:
 * - fan-out: only the reader's NETWORK.maxFollowsUsed most recent follows vote, and a followed
 *   account that itself follows more than NETWORK.hubFollowing accounts does not vote (a
 *   follow-everyone hub says nothing about taste);
 * - noise: an author needs NETWORK.minOverlap of the reader's follows;
 * - popularity: overlap is weighed against the author's own follower count (cosine), so an account
 *   everyone follows scores low; tiny accounts are held to NETWORK.followerFloor followers so three
 *   overlaps on a 20-follower account do not top the list;
 * - automated accounts are dropped; the reputation floor applies at request time (For you).
 */
export const NETWORK = {
  /** The reader's follows that vote, newest first (hivemind's follow `block_num`). */
  maxFollowsUsed: 500,
  /** Follows (and mutes) read per reader at most: the exclusion list; more than any real reader has. */
  maxFollowsScanned: 5_000,
  /** A followed account following more than this many accounts does not vote. */
  hubFollowing: 2_000,
  /** An author needs at least this many of the reader's (voting) follows following them. */
  minOverlap: 3,
  /** Follower count used for authors with fewer followers than this (cosine damping for tiny accounts). */
  followerFloor: 200,
  /** Rows the HafSQL aggregate returns at most, by overlap. */
  maxCandidates: 500,
  /** Authors kept in the profile, strongest first. */
  maxAuthors: 100,
  /** Each reader's network is refreshed at most this often. */
  maxAgeHours: 24,
  /** A reader counts as active (and gets refreshes) while their profile changed in the last this many days. */
  activeDays: 30,
  /** Readers refreshed per ingest pass at most (about 1 s of HafSQL each). */
  readersPerPass: 10,
  /** Per-query HafSQL timeout; a slower read leaves the reader without a network term until the next refresh. */
  timeoutMs: 10_000,
} as const;

/** One author the HafSQL aggregate returned: how many of the reader's voting follows follow them, and their follower count. */
export interface NetworkCandidate {
  name: string;
  overlap: number;
  followers: number;
}

/** What the stream stores in `interest_profile.network`: strengths (0–1, the strongest 1), raw overlaps, voting follows. */
export interface StoredNetwork {
  authors: AffinityMap;
  overlap: Record<string, number>;
  used: number;
}

export const EMPTY_NETWORK: StoredNetwork = { authors: {}, overlap: {}, used: 0 };

/** Cosine of the reader's follows and the author's followers: overlap ÷ √(follows used × followers). */
export const networkStrength = (overlap: number, used: number, followers: number): number =>
  used > 0 && overlap > 0 ? overlap / Math.sqrt(used * Math.max(NETWORK.followerFloor, followers)) : 0;

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * The reader's stored network from the aggregate's rows: excluded names (the reader, accounts they
 * follow or mute, automated accounts) and authors under the overlap floor dropped; strengths scaled
 * so the strongest is 1, the NETWORK.maxAuthors strongest kept.
 */
export function buildNetwork(
  candidates: readonly NetworkCandidate[],
  used: number,
  excluded: (name: string) => boolean,
): StoredNetwork {
  const scored = candidates
    .filter(({ name, overlap }) => overlap >= NETWORK.minOverlap && !excluded(name))
    .map((candidate) => ({ ...candidate, strength: networkStrength(candidate.overlap, used, candidate.followers) }))
    .filter(({ strength }) => strength > 0)
    .sort((a, b) => b.strength - a.strength || b.overlap - a.overlap || a.name.localeCompare(b.name))
    .slice(0, NETWORK.maxAuthors);
  const max = scored[0]?.strength ?? 0;
  if (max === 0) return { ...EMPTY_NETWORK, used };
  return {
    authors: Object.fromEntries(scored.map(({ name, strength }) => [name, Math.max(0.001, round(strength / max))])),
    overlap: Object.fromEntries(scored.map(({ name, overlap }) => [name, overlap])),
    used,
  };
}

/** The stored column read back; anything malformed reads as no network. */
export function parseStoredNetwork(value: unknown): StoredNetwork {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return EMPTY_NETWORK;
  const record = value as Record<string, unknown>;
  const used = typeof record.used === "number" && Number.isFinite(record.used) && record.used > 0 ? Math.floor(record.used) : 0;
  return { authors: parseAffinityMap(record.authors), overlap: parseAffinityMap(record.overlap), used };
}
