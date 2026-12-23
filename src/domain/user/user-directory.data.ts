import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { ACCOUNT_NAME_MIN_LENGTH, isAccountName } from "@/domain/content/hive-identifiers";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";

import { toUserRef } from "./user";
import { accountPrefixOf, cleanDisplayName, personMatcher, type PersonResult } from "./user-directory";

/**
 * Finding people (docs/HAFSQL_NOTES.md "Account search"). Two sources, merged:
 * - Authors known to our mirror (everyone who posted or snapped in the last RETENTION_DAYS, ~2,700
 *   on 2026-12-22): their post counts from our DB, and their display names and follower counts from
 *   hivemind in ONE query by the unique name index (`name = ANY`, 0.5–0.8 s for 2,676 names, 23 kB),
 *   cached 6 hours. Display-name search runs over this list in memory: hivemind has no index on
 *   profile names, so a display-name search over every Hive account is not possible on the shared node.
 * - Any Hive account by name prefix: hivemind's `hive_accounts` by its unique name index (C
 *   collation, so a `>= prefix AND < prefix || '~'` range is an index range), at most
 *   PREFIX_SCAN_LIMIT names, ordered by followers. Measured 0.5–1 ms for a 6-letter prefix, ~100 ms
 *   cold for a 3-letter one (2,000 names). Cached an hour per prefix. An exact `@name` is always
 *   first in the range, so it is always found when it exists.
 */

const KNOWN_AUTHORS_CACHE_LIFE = { stale: 300, revalidate: 6 * 3_600, expire: 24 * 3_600 } as const;
const AUTHOR_COUNTS_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 3_600 } as const;
const PREFIX_CACHE_LIFE = { stale: 300, revalidate: 3_600, expire: 3_600 } as const;
/** Names read from the prefix range before ordering by followers: bounds the scan for short prefixes. */
const PREFIX_SCAN_LIMIT = 500;
/** Accounts kept per prefix lookup. */
const PREFIX_RESULT_LIMIT = 20;
/** Most people any one search returns (the results page pages through them). */
export const PEOPLE_RESULT_LIMIT = 40;
const PREFIX_READ = { timeoutMs: 3_000, maxAttempts: 1 } as const;
const PROFILES_READ = { timeoutMs: 10_000, maxAttempts: 1 } as const;

/** Display name (bounded, only when posting_json_metadata is a JSON object) and followers, as hivemind has them. */
const PROFILE_COLUMNS = `name, followers,
  CASE WHEN posting_json_metadata IS JSON OBJECT
       THEN left(posting_json_metadata::jsonb #>> '{profile,name}', 64) END AS display_name`;

interface ProfileRow {
  name: string;
  followers: number | null;
  display_name: string | null;
}

interface Profile {
  name: string;
  displayName: string | null;
  followers: number | null;
}

const toProfile = (row: ProfileRow): Profile => ({
  name: row.name,
  displayName: cleanDisplayName(row.display_name, row.name),
  followers: row.followers,
});

/** Posts and snaps per author in our mirror. */
async function authorCounts(): Promise<Record<string, number>> {
  "use cache";
  cacheLife(AUTHOR_COUNTS_CACHE_LIFE);
  cacheTag("people");
  const rows = await getDb().$queryRaw<{ author: string; posts: bigint }[]>`
    SELECT author, count(*) AS posts FROM content WHERE NOT deleted GROUP BY author`;
  return Object.fromEntries(rows.map((row) => [row.author, Number(row.posts)]));
}

/** Display names and followers of every author in our mirror, from hivemind. Throws when HafSQL fails (nothing cached then). */
async function knownAuthorProfiles(): Promise<Profile[]> {
  "use cache";
  cacheLife(KNOWN_AUTHORS_CACHE_LIFE);
  cacheTag("people");
  const names = Object.keys(await authorCounts());
  if (names.length === 0) return [];
  const rows = await hafsql.query<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS} FROM hivemind_app.hive_accounts WHERE name = ANY($1::text[])`,
    [names],
    PROFILES_READ,
  );
  return rows.map(toProfile);
}

/** Any Hive account whose name starts with `prefix`, the exact name first, then by followers. */
async function accountsByPrefix(prefix: string): Promise<Profile[]> {
  "use cache";
  cacheLife(PREFIX_CACHE_LIFE);
  cacheTag("people");
  const rows = await hafsql.query<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS}
     FROM (SELECT name, followers, posting_json_metadata FROM hivemind_app.hive_accounts
           WHERE name >= $1 AND name < $1 || '~' ORDER BY name LIMIT $2) s
     ORDER BY (name = $1) DESC, followers DESC NULLS LAST, name
     LIMIT $3`,
    [prefix, PREFIX_SCAN_LIMIT, PREFIX_RESULT_LIMIT],
    PREFIX_READ,
  );
  return rows.map(toProfile);
}

/**
 * People matching a typed text (a name, "@name", the start of a name, or part of a display name),
 * best first: the exact account; then mirror authors whose name starts with it, then whose display
 * name contains it (most active here first); then other Hive accounts by name prefix (most
 * followed first). At most `limit`. When hivemind cannot be read, mirror authors still match by
 * name (without display names); it throws only when that leaves nothing to show.
 */
export async function findPeople(text: string, limit: number = PEOPLE_RESULT_LIMIT): Promise<PersonResult[]> {
  await connection();
  const prefix = accountPrefixOf(text);
  const lookup = prefix !== null && prefix.length >= ACCOUNT_NAME_MIN_LENGTH;
  const [counts, profiles, byPrefix] = await Promise.all([
    authorCounts(),
    knownAuthorProfiles().catch(() => null),
    lookup ? accountsByPrefix(prefix).catch(() => null) : Promise.resolve([] as Profile[]),
  ]);

  const known: Profile[] = profiles ?? Object.keys(counts).map((name) => ({ name, displayName: null, followers: null }));
  const recent = (name: string) => counts[name] ?? 0;
  const byActivity = (a: Profile, b: Profile) => recent(b.name) - recent(a.name) || a.name.localeCompare(b.name);
  const matches = personMatcher(text);
  const kinds = new Map(known.map((person) => [person.name, matches(person)]));
  const nameMatches = known.filter((person) => kinds.get(person.name) === "name").sort(byActivity);
  const displayMatches = known.filter((person) => kinds.get(person.name) === "display").sort(byActivity);

  const ordered: Profile[] = [];
  const exact = prefix !== null && isAccountName(prefix) ? [...(byPrefix ?? []), ...known].find((person) => person.name === prefix) : undefined;
  if (exact) ordered.push(exact);
  ordered.push(...nameMatches, ...displayMatches, ...(byPrefix ?? []));

  const seen = new Set<string>();
  const people: PersonResult[] = [];
  for (const person of ordered) {
    if (seen.has(person.name)) continue;
    seen.add(person.name);
    people.push({ user: toUserRef(person.name), displayName: person.displayName, followers: person.followers, recentPosts: recent(person.name) });
    if (people.length === limit) break;
  }
  if (people.length === 0 && (byPrefix === null || (profiles === null && !lookup))) throw new Error("people-unavailable");
  return people;
}
