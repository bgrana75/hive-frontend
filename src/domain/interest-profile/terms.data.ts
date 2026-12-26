import "server-only";

import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { finishRun, inTransaction, readStreamState } from "@/domain/ingest/ingest.data";
import { getDb } from "@/server/db";

import { TERM_TOTAL_KEY, TERMS, topPostTerms, type PostLexeme } from "./terms";

/**
 * The ingest's `terms` stream (docs/INGEST.md "terms"): our database only, no HafSQL.
 * 1. At most once per TERMS.dfMaxAgeHours: recounts `term_frequency`, how many root posts of the
 *    last TERMS.dfWindowDays contain each word (`ts_stat` over `content.search_vector`, about 1 s for
 *    30 days on 2026-12-25), keeping words in at least TERMS.minDocs posts, plus the total under
 *    TERM_TOTAL_KEY. The time of the last recount is the stream's cursor.
 * 2. Every pass: the best words (`topPostTerms`) of at most TERMS.postsPerPass posts of the last
 *    TERMS.windowDays that have none yet or were edited since, newest first, into `content_term`
 *    (every post gets a row, empty when nothing qualifies, so it is not read again).
 * 3. Drops rows of posts that left the window.
 * Public data only.
 */

interface LexemeRow {
  id: number;
  word: string;
  count: number;
  in_title: boolean;
  docs: number | null;
}

async function recountFrequencies(now: Date): Promise<number> {
  const since = new Date(now.getTime() - TERMS.dfWindowDays * 86_400_000);
  // ts_stat takes the query as text: the bound is a literal of our own making (an ISO timestamp).
  const query = `SELECT search_vector FROM content WHERE kind = 'POST' AND NOT deleted AND cross_post_author IS NULL AND created_at > '${since.toISOString()}'::timestamptz`;
  return inTransaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM term_frequency`;
    const words = await tx.$executeRaw`
      INSERT INTO term_frequency (term, docs)
      SELECT word, ndoc FROM ts_stat(${query}::text) WHERE ndoc >= ${TERMS.minDocs}::int`;
    await tx.$executeRaw`
      INSERT INTO term_frequency (term, docs)
      SELECT ${TERM_TOTAL_KEY}::text, count(*)::int FROM content
      WHERE kind = 'POST' AND NOT deleted AND cross_post_author IS NULL AND created_at > ${since}`;
    return words;
  });
}

async function computePostTerms(now: Date): Promise<{ posts: number; written: number }> {
  const db = getDb();
  const total = (await db.termFrequency.findUnique({ where: { term: TERM_TOTAL_KEY } }))?.docs ?? 0;
  if (total <= 0) return { posts: 0, written: 0 };
  const since = new Date(now.getTime() - TERMS.windowDays * 86_400_000);
  const maxDocs = Math.floor(total * TERMS.maxDocShare);
  const rows = await db.$queryRaw<LexemeRow[]>`
    WITH due AS (
      SELECT c.id, c.search_vector FROM content c
      WHERE c.kind = 'POST' AND NOT c.deleted AND c.created_at > ${since} AND c.search_vector IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM content_term t WHERE t.content_id = c.id AND t.computed_at >= COALESCE(c.edited_at, c.created_at))
      ORDER BY c.created_at DESC
      LIMIT ${TERMS.postsPerPass}
    )
    SELECT d.id, l.lexeme AS word, cardinality(l.positions)::int AS count, 'A' = ANY(l.weights) AS in_title, f.docs
    FROM due d
    CROSS JOIN LATERAL unnest(d.search_vector) l
    LEFT JOIN term_frequency f ON f.term = l.lexeme
    WHERE f.docs IS NULL OR f.docs <= ${maxDocs}
    UNION ALL
    SELECT d.id, '', 0, false, NULL FROM due d`;
  const byPost = new Map<number, PostLexeme[]>();
  for (const row of rows) {
    const list = byPost.get(row.id) ?? [];
    if (row.word) list.push({ word: row.word, count: row.count, inTitle: row.in_title, docs: row.docs });
    byPost.set(row.id, list);
  }
  const written = await inTransaction(async (tx) => {
    let count = 0;
    for (const [id, lexemes] of byPost) {
      const terms = topPostTerms(lexemes, total);
      await tx.contentTerm.upsert({ where: { contentId: id }, create: { contentId: id, terms, computedAt: now }, update: { terms, computedAt: now } });
      count += 1;
    }
    return count;
  });
  return { posts: byPost.size, written };
}

export async function computeTerms(now: Date = new Date()): Promise<StreamResult> {
  const started = performance.now();
  const state = await readStreamState("terms");
  const last = state.cursor ? new Date(state.cursor) : null;
  let recounted = 0;
  if (!last || Number.isNaN(last.getTime()) || now.getTime() - last.getTime() >= TERMS.dfMaxAgeHours * 3_600_000) {
    recounted = await recountFrequencies(now);
    await getDb().ingestState.update({ where: { stream: "terms" }, data: { cursor: now.toISOString() } });
  }
  const { posts, written } = await computePostTerms(now);
  const since = new Date(now.getTime() - TERMS.windowDays * 86_400_000);
  const dropped = await getDb().$executeRaw`
    DELETE FROM content_term t
    WHERE NOT EXISTS (SELECT 1 FROM content c WHERE c.id = t.content_id AND c.created_at > ${since})`;
  const durationMs = Math.round(performance.now() - started);
  await finishRun("terms", { completed: posts < TERMS.postsPerPass, count: written, durationMs });
  return { stream: "terms", read: 0, written: written + dropped, details: { recountedWords: recounted, posts, dropped }, hafsql: emptyQueryStats() };
}
