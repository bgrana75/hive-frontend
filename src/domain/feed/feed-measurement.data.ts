import "server-only";

import { REPLY_RETENTION_DAYS } from "@/domain/ingest/ingest";
import { READING_COLUMNS, READING_SQL } from "@/domain/reading/reading-columns.data";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

import { measurementDays, toMeasurementDay, type MeasurementCounts, type MeasurementDay, type MeasurementSource } from "./feed-measurement";

interface MeasurementRow {
  day: Date;
  source: MeasurementSource;
  readers: number;
  impressions: number;
  opens: number;
  completion_sum: number | null;
  completion_count: number;
  likes: number;
  comments: number;
  follows: number;
  new_author: number;
}

/**
 * The measurement report's one query (MEASUREMENT, feed-measurement.ts): per UTC day and source over
 * the last `days`, from what we record, aggregated in the database so no account leaves it.
 * - Units: `reading_event` grouped by (reader, post, day) with an impression (by `reading_event
 *   (created_at)`); the author's own left out. A unit's source is the list of its first impression
 *   that day (`READING_COLUMNS.firstSource`; 'unknown' before sources were stored), so a post shown in
 *   two lists counts once, for the first, and its open, reading, like, comment and follow go with it.
 * - Open and completion: the same day's open and reading time, completion by the one SQL rule
 *   (`READING_SQL.completion`, as the profile and the read counts).
 * - Like (`like`), comment (`reply`, the reply mirror: null for days it no longer keeps,
 *   REPLY_RETENTION_DAYS), follow of the post's author made here (`interest_signal`): on the same day.
 * - New author: no like, open, save, comment or follow of that author by that reader before the day,
 *   as far as our data goes back (reading events 90 days; likes, saves, comments and follows made here).
 * Every account counts here, counted reader or not: this measures what readers get, not shared quality.
 * Reading history is personal data: the rows are aggregates only and nothing here is logged.
 */
export async function readFeedMeasurement(asked: number | null, now: Date = new Date()): Promise<MeasurementDay[]> {
  const days = measurementDays(asked);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const since = new Date(today - (days - 1) * 86_400_000);
  const repliesSince = new Date(now.getTime() - REPLY_RETENTION_DAYS * 86_400_000);
  const completion = READING_SQL.completion(Prisma.sql`u.dwell`, Prisma.sql`c.word_count`, Prisma.sql`c.image_count`);
  const rows = await getDb().$queryRaw<MeasurementRow[]>`
    WITH units AS (
      SELECT e.account, e.author, e.permlink, date_trunc('day', e.created_at, 'UTC') AS day,
        ${READING_COLUMNS.firstSource} AS source,
        bool_or(e.kind IN ('open', 'dwell')) AS opened,
        (COALESCE(sum(e.dwell_ms) FILTER (WHERE e.kind = 'dwell'), 0))::float8 AS dwell
      FROM reading_event e
      WHERE e.created_at >= ${since} AND e.account <> e.author
      GROUP BY 1, 2, 3, 4
      HAVING bool_or(e.kind = 'impression')
    ), facts AS (
      SELECT u.day, u.account, u.opened, u.source,
        CASE WHEN u.opened THEN ${completion} END AS completion,
        EXISTS (SELECT 1 FROM "like" k WHERE k.account = u.account AND k.author = u.author AND k.permlink = u.permlink
          AND k.liked_at >= u.day AND k.liked_at < u.day + interval '1 day') AS liked,
        EXISTS (SELECT 1 FROM reply r WHERE r.author = u.account AND r.root_author = u.author AND r.root_permlink = u.permlink
          AND r.created_at >= u.day AND r.created_at < u.day + interval '1 day') AS commented,
        EXISTS (SELECT 1 FROM interest_signal f WHERE f.account = u.account AND f.kind = 'follow' AND f.target = u.author
          AND f.first_at >= u.day AND f.first_at < u.day + interval '1 day') AS followed,
        NOT (
          EXISTS (SELECT 1 FROM "like" k WHERE k.account = u.account AND k.author = u.author AND k.liked_at < u.day)
          OR EXISTS (SELECT 1 FROM reading_event p WHERE p.account = u.account AND p.author = u.author
            AND p.kind IN ('open', 'dwell', 'gallery') AND p.created_at < u.day)
          OR EXISTS (SELECT 1 FROM bookmark b WHERE b.account = u.account AND b.author = u.author AND b.created_at < u.day)
          OR EXISTS (SELECT 1 FROM interest_signal s WHERE s.account = u.account
            AND ((s.kind = 'follow' AND s.target = u.author) OR (s.kind = 'comment' AND split_part(s.target, '/', 1) = u.author))
            AND s.first_at < u.day)
        ) AS new_author
      FROM units u
      LEFT JOIN content c ON c.author = u.author AND c.permlink = u.permlink
    )
    SELECT day, source, count(DISTINCT account)::int AS readers, count(*)::int AS impressions,
      (count(*) FILTER (WHERE opened))::int AS opens,
      sum(completion)::float8 AS completion_sum, count(completion)::int AS completion_count,
      (count(*) FILTER (WHERE liked))::int AS likes,
      (count(*) FILTER (WHERE commented))::int AS comments,
      (count(*) FILTER (WHERE followed))::int AS follows,
      (count(*) FILTER (WHERE new_author))::int AS new_author
    FROM facts
    GROUP BY day, source
    ORDER BY day DESC, source`;
  return rows.map((row) => toMeasurementDay(toCounts(row, repliesSince)));
}

/** A row's counts; comments only for a day the reply mirror still holds whole. */
function toCounts(row: MeasurementRow, repliesSince: Date): MeasurementCounts {
  return {
    day: row.day,
    source: row.source,
    readers: row.readers,
    impressions: row.impressions,
    opens: row.opens,
    completionSum: row.completion_sum ?? 0,
    completionCount: row.completion_count,
    likes: row.likes,
    comments: row.day.getTime() >= repliesSince.getTime() ? row.comments : null,
    follows: row.follows,
    newAuthor: row.new_author,
  };
}
