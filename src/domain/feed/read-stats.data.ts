import "server-only";

import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { finishRun, inTransaction } from "@/domain/ingest/ingest.data";
import { READING } from "@/domain/interest-profile/interest-profile";
import { HOT_WINDOW_DAYS } from "@/domain/post/post";
import { READING_COLUMNS } from "@/domain/reading/reading-columns.data";

/**
 * The ingest's `read-stats` stream (docs/RECOMMENDER.md "Read quality", docs/INGEST.md): rebuilds
 * `post_read_stats` from scratch every full pass from `reading_event` over the last HOT_WINDOW_DAYS:
 * per root post, distinct readers shown or opening it, readers who opened it, and the sum of their
 * reading completion (each reader's dwell ÷ the post's expected reading time, capped at 1: the SQL
 * twin of `readingCompletion`, interest-profile.ts, with the same READING constants). The author's
 * own events are left out, and so are those of accounts with personalisation off. Only counts are
 * written: no account leaves the aggregate, and a cleared history (its events are deleted) or
 * personalisation turned off drops out of the counts at the next full pass (within 5 minutes).
 * Every numeric parameter carries an explicit cast: Postgres types a bare parameter from its
 * neighbour (an integer column), and 60,000 ÷ 230 ms per word is not an integer.
 */
export async function rebuildReadStats(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const since = new Date(now.getTime() - HOT_WINDOW_DAYS * 86_400_000);
  const msPerWord = 60_000 / READING.wordsPerMinute;
  const msPerImage = READING.secondsPerImage * 1_000;
  const written = await inTransaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM post_read_stats`;
    return tx.$executeRaw`
      INSERT INTO post_read_stats (content_id, readers, opens, completion_sum, updated_at)
      SELECT c.id, count(*)::int, (count(*) FILTER (WHERE r.opened))::int,
        COALESCE(sum(LEAST(1, r.dwell / NULLIF(GREATEST(0, c.word_count) * ${msPerWord}::float8 + GREATEST(0, c.image_count) * ${msPerImage}::float8, 0)))
          FILTER (WHERE r.opened), 0)::real,
        ${now}::timestamptz
      FROM (
        SELECT e.author, e.permlink, e.account,
          ${READING_COLUMNS.opened} AS opened,
          LEAST(${READING_COLUMNS.dwellMs}, ${READING.maxDwellMs}::bigint)::float8 AS dwell
        FROM reading_event e
        WHERE e.created_at > ${since} AND e.account <> e.author
          AND NOT EXISTS (SELECT 1 FROM reading_preference p WHERE p.account = e.account AND NOT p.personalise)
        GROUP BY e.author, e.permlink, e.account
      ) r
      JOIN content c ON c.author = r.author AND c.permlink = r.permlink AND c.kind = 'POST'
      GROUP BY c.id`;
  });
  const durationMs = Math.round(performance.now() - started);
  await finishRun("read-stats", { completed: true, count: written, durationMs });
  return { stream: "read-stats", read: 0, written, hafsql: emptyQueryStats() };
}
