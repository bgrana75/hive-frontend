import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { ACCOUNT_NAME_MIN_LENGTH, isAccountName } from "@/domain/content/hive-identifiers";
import { REFUSED, refusable, type Refused } from "@/domain/source/source.data";
import { getDb } from "@/server/db";
import { hafsql } from "@/server/hafsql";
import { ReadRefusedError } from "@/server/refusal";

import type { User } from "./user";
import { toUser } from "./user.data";
import { accountPrefixOf, personMatcher, type PersonResult } from "./user-directory";

/**
 * Finding people (docs/HAFSQL_NOTES.md §8). Every account becomes a `User` through the user
 * entity's one mapper (`toUser`), from `hive_accounts_view` rows. Two sources, merged:
 * - Authors known to our mirror (everyone who posted or snapped in the last RETENTION_DAYS, ~2,700
 *   on 2026-12-24): their post counts from our DB, and their profiles from hivemind in ONE query by
 *   the unique name index (`name = ANY`: 0.5 s warm, 1.2 s cold, ~700 kB), cached 6 hours.
 *   Display-name search runs over this list in memory: hivemind has no index on profile names, so a
 *   display-name search over every Hive account is not possible on the shared node. To keep that
 *   list small, the metadata is cut down in SQL to the two fields `toUser` reads (profile name and
 *   about, bounded); `toUser` applies the same rules to it as to a full row.
 * - Any Hive account by name prefix: hivemind's `hive_accounts` by its unique name index (C
 *   collation, so a `>= prefix AND < prefix || '~'` range is an index range), at most
 *   PREFIX_SCAN_LIMIT names, then their view rows by name, ordered by followers. 4.5 ms on the
 *   node for a 3-letter prefix (2026-12-24). Cached an hour per prefix. An exact `@name` is always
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

/** A metadata column cut down to what `toUser` reads: `{"profile": {"name", "about"}}`, bounded; null when not a JSON object. */
const slimMetadata = (column: string) => `CASE WHEN ${column} IS JSON OBJECT
  THEN jsonb_build_object('profile', jsonb_build_object(
    'name', left(${column}::jsonb #>> '{profile,name}', 64),
    'about', left(${column}::jsonb #>> '{profile,about}', 300)))::text END`;

/** What `toUser` needs, plus followers, from `hive_accounts_view v`. */
const PERSON_COLUMNS = `v.name, v.followers, v.reputation,
  ${slimMetadata("v.posting_json_metadata")} AS posting_json_metadata,
  ${slimMetadata("v.json_metadata")} AS json_metadata`;

interface PersonRow {
  name: string;
  followers: number | null;
  reputation: string;
  posting_json_metadata: string | null;
  json_metadata: string | null;
}

type Person = User & { followers: number | null };

const toPerson = (row: PersonRow): Person => ({ ...toUser(row), followers: row.followers });

/** Posts and snaps per author in our mirror. */
async function authorCounts(): Promise<Record<string, number>> {
  "use cache";
  cacheLife(AUTHOR_COUNTS_CACHE_LIFE);
  cacheTag("people");
  const rows = await getDb().$queryRaw<{ author: string; posts: bigint }[]>`
    SELECT author, count(*) AS posts FROM content WHERE NOT deleted GROUP BY author`;
  return Object.fromEntries(rows.map((row) => [row.author, Number(row.posts)]));
}

/**
 * Every author in our mirror as a User with followers, from hivemind. "refused" when HafSQL refused
 * the read now (cached briefly); throws when HafSQL fails (nothing cached then).
 */
async function knownAuthors(): Promise<Person[] | Refused> {
  "use cache";
  cacheLife(KNOWN_AUTHORS_CACHE_LIFE);
  cacheTag("people");
  const names = Object.keys(await authorCounts());
  if (names.length === 0) return [];
  return refusable("user.knownAuthors", () => readPeople(names), REFUSED);
}

async function readPeople(names: string[]): Promise<Person[]> {
  const rows = await hafsql.query<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM hivemind_app.hive_accounts_view v WHERE v.name = ANY($1::text[])`, [names], PROFILES_READ);
  return rows.map(toPerson);
}

/** Any Hive account whose name starts with `prefix`, the exact name first, then by followers; "refused" as above. */
async function accountsByPrefix(prefix: string): Promise<Person[] | Refused> {
  "use cache";
  cacheLife(PREFIX_CACHE_LIFE);
  cacheTag("people");
  return refusable("user.accountsByPrefix", () => readAccountsByPrefix(prefix), REFUSED);
}

async function readAccountsByPrefix(prefix: string): Promise<Person[]> {
  const rows = await hafsql.query<PersonRow>(
    `SELECT ${PERSON_COLUMNS}
     FROM (SELECT name FROM hivemind_app.hive_accounts
           WHERE name >= $1 AND name < $1 || '~' ORDER BY name LIMIT $2) s
     JOIN hivemind_app.hive_accounts_view v ON v.name = s.name
     ORDER BY (v.name = $1) DESC, v.followers DESC NULLS LAST, v.name
     LIMIT $3`,
    [prefix, PREFIX_SCAN_LIMIT, PREFIX_RESULT_LIMIT],
    PREFIX_READ,
  );
  return rows.map(toPerson);
}

/**
 * People matching a typed text (a name, "@name", the start of a name, or part of a display name),
 * best first: the exact account; then mirror authors whose name starts with it, then whose display
 * name contains it (most active here first); then other Hive accounts by name prefix (most
 * followed first). At most `limit`. When hivemind cannot be read, mirror authors still match by
 * name (without display names); it throws only when that leaves nothing to show (`ReadRefusedError`
 * when the reads were refused, an expected refusal).
 */
export async function findPeople(text: string, limit: number = PEOPLE_RESULT_LIMIT): Promise<PersonResult[]> {
  await connection();
  const prefix = accountPrefixOf(text);
  const lookup = prefix !== null && prefix.length >= ACCOUNT_NAME_MIN_LENGTH;
  const [counts, profilesRead, prefixRead] = await Promise.all([
    authorCounts(),
    knownAuthors().catch(() => null),
    lookup ? accountsByPrefix(prefix).catch(() => null) : Promise.resolve([] as Person[]),
  ]);
  const refused = profilesRead === REFUSED || prefixRead === REFUSED;
  const profiles = profilesRead === REFUSED ? null : profilesRead;
  const byPrefix = prefixRead === REFUSED ? null : prefixRead;

  // Without hivemind, mirror authors still match by name, as Users with nothing but the name.
  const known: Person[] = profiles ?? Object.keys(counts).map((name) => ({ ...toUser({ name, reputation: "0", posting_json_metadata: null, json_metadata: null }), followers: null }));
  const recent = (name: string) => counts[name] ?? 0;
  const byActivity = (a: Person, b: Person) => recent(b.name) - recent(a.name) || a.name.localeCompare(b.name);
  const matches = personMatcher(text);
  const kinds = new Map(known.map((person) => [person.name, matches(person)]));
  const nameMatches = known.filter((person) => kinds.get(person.name) === "name").sort(byActivity);
  const displayMatches = known.filter((person) => kinds.get(person.name) === "display").sort(byActivity);

  const ordered: Person[] = [];
  const exact = prefix !== null && isAccountName(prefix) ? [...(byPrefix ?? []), ...known].find((person) => person.name === prefix) : undefined;
  if (exact) ordered.push(exact);
  ordered.push(...nameMatches, ...displayMatches, ...(byPrefix ?? []));

  const seen = new Set<string>();
  const people: PersonResult[] = [];
  for (const person of ordered) {
    if (seen.has(person.name)) continue;
    seen.add(person.name);
    people.push({ ...person, recentPosts: recent(person.name) });
    if (people.length === limit) break;
  }
  if (people.length === 0 && (byPrefix === null || (profiles === null && !lookup))) {
    throw refused ? new ReadRefusedError("user.people", "busy") : new Error("people-unavailable");
  }
  return people;
}
