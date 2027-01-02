import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { SNAP_CONTAINERS } from "@/domain/content/content";
import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { commitPage, finishRun, readStreamState } from "@/domain/ingest/ingest.data";
import { READING_COLUMNS } from "@/domain/reading/reading-columns.data";
import { SHARED_BY_OTHERS } from "@/domain/reblog/reblog.data";
import { getDb } from "@/server/db";
import { createLogger } from "@/server/logger";

import {
  buildInterestProfile,
  parseAffinityMap,
  PROFILE,
  type InterestProfile,
  type ProfileEvidence,
  type SeedKind,
} from "./interest-profile";
import { parseStoredNetwork } from "./network";
import { markNetworkDue } from "./network.data";

/**
 * The interest-profile DAL (docs/RECOMMENDER.md §2–§4, §12).
 *
 * - Interest signals from the user's posting actions (`interest_signal`): commenting on a post,
 *   following an author, joining a community, recorded after a broadcast from both signing routes.
 *   Votes are never recorded (CLAUDE.md §6).
 * - The precomputed profile (`interest_profile`): built from likes, saves, comments, reblogs,
 *   "Not interested" marks, reading and the account's own posts and comments (`buildInterestProfile`), stored as positive affinity maps. A change to anything it is
 *   built from marks the row dirty (`markProfileDirty`; the reblog index marks it when it indexes the
 *   account's reblog, src/domain/reblog/reblog.data.ts); the ingest's `profiles` stream rebuilds dirty
 *   rows within one light pass (30 s) and every row at least daily (decay, unlikes). The For-you
 *   feed reads the row by primary key and builds it in the request only the first time.
 *
 * Personal data: the account's own, never exposed. The account always comes from the session.
 */

/** Signal kinds: commenting on a post, following an author, joining a community. */
export type InterestSignalKind = "comment" | "follow" | "community";

const log = createLogger("interest-profile");

/** Records (or repeats) a signal: one row per account, kind and target; a repeat bumps `count` and `last_at`. */
export async function recordInterestSignal(account: string, kind: InterestSignalKind, target: string): Promise<void> {
  const now = new Date();
  await getDb().interestSignal.upsert({
    where: { account_kind_target: { account, kind, target } },
    create: { account, kind, target, count: 1, firstAt: now, lastAt: now },
    update: { count: { increment: 1 }, lastAt: now },
  });
  await markProfileDirty(account);
  if (kind === "follow") await markNetworkDue(account);
}

/** Removes a signal (unfollowing an author, leaving a community). */
export async function removeInterestSignal(account: string, kind: InterestSignalKind, target: string): Promise<void> {
  await getDb().interestSignal.deleteMany({ where: { account, kind, target } });
  await markProfileDirty(account);
  if (kind === "follow") await markNetworkDue(account);
}

/** Marks the account's profile for a rebuild (creating the row when there is none). */
export async function markProfileDirty(account: string, now: Date = new Date()): Promise<void> {
  // A hint for the next rebuild, never worth failing the caller (a save, a posting effect) for.
  try {
    await getDb().interestProfile.upsert({
      where: { account },
      create: { account, dirtyAt: now },
      update: { dirtyAt: now },
    });
  } catch (error) {
    log.info(`profile not marked for a rebuild: ${error instanceof Error ? error.name : "unknown"}`);
  }
}

/** Deletes the account's profile (with their reading history: Settings → Clear). It is rebuilt from likes and saves on next use. */
export async function deleteInterestProfile(account: string): Promise<void> {
  await getDb().interestProfile.deleteMany({ where: { account } });
}

/** A stored profile as read, or null when it was never built. */
export async function readInterestProfile(account: string): Promise<InterestProfile | null> {
  const row = await getDb().interestProfile.findUnique({
    where: { account },
    select: { authors: true, communities: true, tags: true, terms: true, fatigue: true, network: true, signals: true, computedAt: true },
  });
  if (!row || row.computedAt === null) return null;
  return {
    authors: parseAffinityMap(row.authors),
    communities: parseAffinityMap(row.communities),
    tags: parseAffinityMap(row.tags),
    terms: parseAffinityMap(row.terms),
    fatigue: parseAffinityMap(row.fatigue),
    network: parseStoredNetwork(row.network).authors,
    signals: row.signals,
  };
}

/** The stored profile, or one built (and stored) now when there is none yet. */
export async function ensureInterestProfile(account: string, now: Date = new Date()): Promise<InterestProfile> {
  return (await readInterestProfile(account)) ?? rebuildInterestProfile(account, now);
}

interface SignalRow {
  kind: "like" | "save" | "comment" | "reblog" | "notInterested";
  author: string;
  at: Date;
  community: string | null;
  tags: string[] | null;
  terms: string[] | null;
}

interface SeedRow {
  kind: SeedKind;
  at: Date;
  community: string | null;
  tags: string[] | null;
}

interface ReadingRow {
  author: string;
  at: Date;
  impressions: number;
  opened: boolean;
  dwell_ms: number;
  gallery_picture: number;
  word_count: number | null;
  image_count: number | null;
  community: string | null;
  tags: string[] | null;
  terms: string[] | null;
}

/** The post's stored words (`content_term`, the `terms` stream), for a row joined to `content c`. */
const TERMS_COLUMN = Prisma.sql`(SELECT t.terms FROM content_term t WHERE t.content_id = c.id) AS terms`;

/**
 * Everything the profile is built from, for one account, newer than PROFILE.lookbackDays: likes
 * (`like`, by its (account, …) primary key), saves (`bookmark`), comments (`interest_signal`),
 * reblogs (our reblog index, by (account, reblogged_at): made here or on any front-end), "Not
 * interested" marks (`not_interested`, by (account, created_at)), the account's own history for
 * seeding (PROFILE.seed: its root posts in our mirror, by `content (author, created_at)`, and the
 * posts it replied to, by `reply (author, created_at)`; replies under its own posts and under snaps
 * left out; the newest PROFILE.seed.maxRows of each), and reading per post (`reading_event`, by
 * (account, created_at)). Each joins our mirror for the post's
 * community, tags, length and stored words (`content_term`, by primary key); a post the mirror no
 * longer holds still gives its author.
 */
async function readEvidence(account: string, now: Date): Promise<ProfileEvidence[]> {
  const since = new Date(now.getTime() - PROFILE.lookbackDays * 86_400_000);
  const db = getDb();
  const [signals, seeds, reading] = await Promise.all([
    db.$queryRaw<SignalRow[]>`
      SELECT 'like' AS kind, l.author, l.liked_at AS at, c.community, c.tags[1:5] AS tags, ${TERMS_COLUMN}
      FROM "like" l LEFT JOIN content c ON c.author = l.author AND c.permlink = l.permlink
      WHERE l.account = ${account} AND l.liked_at > ${since}
      UNION ALL
      SELECT 'save', b.author, b.created_at, c.community, c.tags[1:5], ${TERMS_COLUMN}
      FROM bookmark b LEFT JOIN content c ON c.author = b.author AND c.permlink = b.permlink
      WHERE b.account = ${account} AND b.created_at > ${since}
      UNION ALL
      SELECT 'comment', split_part(s.target, '/', 1), s.last_at, c.community, c.tags[1:5], ${TERMS_COLUMN}
      FROM interest_signal s
      LEFT JOIN content c ON c.author = split_part(s.target, '/', 1) AND c.permlink = split_part(s.target, '/', 2)
      WHERE s.account = ${account} AND s.kind = 'comment' AND s.last_at > ${since}
      UNION ALL
      SELECT 'reblog', r.author, r.reblogged_at, c.community, c.tags[1:5], ${TERMS_COLUMN}
      FROM reblog r LEFT JOIN content c ON c.author = r.author AND c.permlink = r.permlink
      WHERE r.account = ${account} AND r.reblogged_at > ${since} AND ${SHARED_BY_OTHERS}
      UNION ALL
      SELECT 'notInterested', n.author, n.created_at, c.community, c.tags[1:5], ${TERMS_COLUMN}
      FROM not_interested n LEFT JOIN content c ON c.author = n.author AND c.permlink = n.permlink
      WHERE n.account = ${account} AND n.created_at > ${since}`,
    db.$queryRaw<SeedRow[]>`
      (SELECT 'ownPost' AS kind, c.created_at AS at, c.community, c.tags[1:5] AS tags
        FROM content c
        WHERE c.author = ${account} AND c.kind = 'POST' AND c.created_at > ${since}
        ORDER BY c.created_at DESC LIMIT ${PROFILE.seed.maxRows})
      UNION ALL
      (SELECT 'ownComment', r.created_at, c.community, c.tags[1:5]
        FROM reply r JOIN content c ON c.author = r.root_author AND c.permlink = r.root_permlink AND c.kind = 'POST'
        WHERE r.author = ${account} AND r.root_author <> ${account} AND r.root_author <> ALL(${[...SNAP_CONTAINERS]}::text[])
          AND r.created_at > ${since}
        ORDER BY r.created_at DESC LIMIT ${PROFILE.seed.maxRows})`,
    db.$queryRaw<ReadingRow[]>`
      SELECT r.author, r.at, r.impressions, r.opened, r.dwell_ms, r.gallery_picture, c.word_count, c.image_count, c.community, c.tags[1:5] AS tags, ${TERMS_COLUMN}
      FROM (
        SELECT e.author, e.permlink, max(e.created_at) AS at,
          (count(*) FILTER (WHERE e.kind = 'impression'))::int AS impressions,
          ${READING_COLUMNS.opened} AS opened,
          ${READING_COLUMNS.dwellMs}::int AS dwell_ms,
          ${READING_COLUMNS.galleryPicture}::int AS gallery_picture
        FROM reading_event e
        WHERE e.account = ${account} AND e.created_at > ${since}
        GROUP BY e.author, e.permlink
      ) r
      LEFT JOIN content c ON c.author = r.author AND c.permlink = r.permlink`,
  ]);
  return [
    ...signals.map((row): ProfileEvidence => ({ kind: row.kind, author: row.author, at: row.at, community: row.community, tags: row.tags ?? [], terms: row.terms ?? [] })),
    // Seeding: no author affinity is ever taken from these (the reader's own, or the post they answered).
    ...seeds.map((row): ProfileEvidence => ({ kind: row.kind, author: account, at: row.at, community: row.community, tags: row.tags ?? [] })),
    ...reading.map(
      (row): ProfileEvidence => ({
        kind: "reading",
        author: row.author,
        at: row.at,
        community: row.community,
        tags: row.tags ?? [],
        terms: row.terms ?? [],
        impressions: row.impressions,
        opened: row.opened,
        dwellMs: row.dwell_ms,
        galleryPicture: row.gallery_picture,
        wordCount: row.word_count,
        imageCount: row.image_count,
      }),
    ),
  ];
}

/**
 * Builds the account's profile from its evidence and stores it. `computed_at` is when the build
 * started, so a change that arrives during the build leaves the row dirty for the next pass. The
 * stored network (the `network` stream's) is left as it is; the returned profile does not carry it.
 */
export async function rebuildInterestProfile(account: string, now: Date = new Date()): Promise<InterestProfile> {
  const profile = buildInterestProfile(account, await readEvidence(account, now), now);
  const data = {
    authors: profile.authors,
    communities: profile.communities,
    tags: profile.tags,
    terms: profile.terms,
    fatigue: profile.fatigue,
    signals: profile.signals,
    computedAt: now,
  };
  await getDb().interestProfile.upsert({ where: { account }, create: { account, dirtyAt: now, ...data }, update: data });
  return profile;
}

/** Profiles rebuilt per pass at most; the rest wait for the next pass (30 s later). */
export const PROFILE_REBUILDS_PER_PASS = 50;
/** Every profile is rebuilt at least this often, so decay and unlikes (which leave no row) are applied. */
export const PROFILE_MAX_AGE_HOURS = 24;
/**
 * The ingest's `profiles` stream (light): marks profiles dirty whose account has likes the likes
 * stream indexed since the last pass (by operation id: the `profiles` cursor is the likes cursor it
 * last saw), then rebuilds dirty or day-old profiles of accounts with personalisation on, oldest
 * change first, at most PROFILE_REBUILDS_PER_PASS. Only accounts that already have a row: one is
 * created by a save, a reading report, a posting signal or the first visit to For you. An unlike
 * leaves no row to find; the daily rebuild applies it.
 */
export async function rebuildInterestProfiles(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const db = getDb();
  const [state, likes] = await Promise.all([readStreamState("profiles"), readStreamState("likes")]);
  let liked = 0;
  if (likes.cursor !== null && likes.cursor !== state.cursor) {
    const seenUpTo = state.cursor;
    liked = await commitPage("profiles", seenUpTo, likes.cursor, (tx) =>
      seenUpTo === null
        ? Promise.resolve(0)
        : tx.$executeRaw`
            UPDATE interest_profile p SET dirty_at = ${now}
            WHERE EXISTS (SELECT 1 FROM "like" l WHERE l.account = p.account AND l.op_id > ${seenUpTo}::bigint)`,
    );
  }
  const staleBefore = new Date(now.getTime() - PROFILE_MAX_AGE_HOURS * 3_600_000);
  const due = await db.$queryRaw<{ account: string }[]>`
    SELECT p.account FROM interest_profile p
    LEFT JOIN reading_preference r ON r.account = p.account
    WHERE r.personalise IS NOT FALSE
      AND (p.computed_at IS NULL OR p.dirty_at > p.computed_at OR p.computed_at < ${staleBefore})
    ORDER BY p.dirty_at
    LIMIT ${PROFILE_REBUILDS_PER_PASS}`;
  // One account failing (bad data, a lock) does not stop the others; it stays due for the next pass.
  let failed = 0;
  for (const { account } of due) {
    await rebuildInterestProfile(account, now).catch((error: unknown) => {
      failed += 1;
      log.info(`a profile rebuild failed: ${error instanceof Error ? error.name : "unknown"}`);
    });
  }
  const written = due.length - failed;
  const durationMs = Math.round(performance.now() - started);
  await finishRun("profiles", { completed: true, count: written, durationMs });
  return { stream: "profiles", read: 0, written, details: { likedDirty: liked, rebuildFailed: failed }, hafsql: emptyQueryStats() };
}
