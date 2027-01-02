import "server-only";

import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { finishRun, inTransaction } from "@/domain/ingest/ingest.data";
import { HOT_WINDOW_DAYS } from "@/domain/post/post";
import { READING_COLUMNS, READING_SQL } from "@/domain/reading/reading-columns.data";
import { Prisma } from "@/generated/prisma/client";

import { countedReaderSql } from "./counted-reader.data";

/**
 * The ingest's `read-stats` stream (docs/RECOMMENDER.md "Read quality", docs/INGEST.md): rebuilds
 * `post_read_stats` from scratch every full pass from `reading_event` over the last HOT_WINDOW_DAYS:
 * per root post, distinct readers shown or opening it, readers who opened it, and the sum of their
 * reading completion (`READING_SQL.completion`, the one SQL twin of `readingCompletion`,
 * interest-profile.ts: the same READING constants, the same floor on the expected time). The author's
 * own events are left out, and so are those of accounts with personalisation off and of accounts that
 * were not counted readers at their first event on the post (COUNTED_READER, feed.ts: their reading
 * still shapes their own profile, it just raises no post for others). Only counts are
 * written: no account leaves the aggregate, and a cleared history (its events are deleted) or
 * personalisation turned off drops out of the counts at the next full pass (within 5 minutes).
 * Every numeric parameter carries an explicit cast: Postgres types a bare parameter from its
 * neighbour (an integer column), and 60,000 ÷ 230 ms per word is not an integer.
 */
export async function rebuildReadStats(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const since = new Date(now.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const written = await inTransaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM post_read_stats`;
    return tx.$executeRaw`
      INSERT INTO post_read_stats (content_id, readers, opens, completion_sum, updated_at)
      SELECT c.id, count(*)::int, (count(*) FILTER (WHERE r.opened))::int,
        COALESCE(sum(${READING_SQL.completion(Prisma.sql`r.dwell`, Prisma.sql`c.word_count`, Prisma.sql`c.image_count`)}) FILTER (WHERE r.opened), 0)::real,
        ${now}::timestamptz
      FROM (
        SELECT e.author, e.permlink, e.account,
          ${READING_COLUMNS.opened} AS opened,
          (${READING_COLUMNS.dwellMs})::float8 AS dwell,
          min(e.created_at) AS first_at
        FROM reading_event e
        WHERE e.created_at > ${since} AND e.account <> e.author
          AND NOT EXISTS (SELECT 1 FROM reading_preference p WHERE p.account = e.account AND NOT p.personalise)
        GROUP BY e.author, e.permlink, e.account
      ) r
      JOIN content c ON c.author = r.author AND c.permlink = r.permlink AND c.kind = 'POST'
      WHERE ${countedReaderSql(Prisma.sql`r.account`, Prisma.sql`r.first_at`)}
      GROUP BY c.id`;
  });
  const durationMs = Math.round(performance.now() - started);
  await finishRun("read-stats", { completed: true, count: written, durationMs });
  return { stream: "read-stats", read: 0, written, hafsql: emptyQueryStats() };
}
