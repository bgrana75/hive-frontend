-- Full-text search over the mirror (posts and snaps): docs/INGEST.md §7, src/domain/search.
-- Additive only; needs NO extension (no unaccent, no pg_trgm) and no superuser.
--
-- Applied on a live database while the web app and the 30-second ingest run, so it is split in
-- steps, each its own migration (each file is one transaction):
--   20261224080000 (this file) functions, the column and the triggers: metadata only, milliseconds;
--     takes ACCESS EXCLUSIVE on content for that instant (lock_timeout bounds the wait);
--   20261224080100..080400 backfill 5,000 rows each (row locks on those rows only, ~1-3 s each;
--     inserts never wait, an ingest update of one of those rows waits at most that long);
--   20261224080500 backfill whatever is left (normally nothing), then the GIN index (SHARE lock:
--     reads go on, writes to content wait for the build, ~2-5 s at ~20,000 rows).
-- Every step is idempotent (IF NOT EXISTS, OR REPLACE, WHERE search_vector IS NULL): after a failure,
-- mark it rolled back (`prisma migrate resolve --rolled-back <name>`) and deploy again.
--
-- Design:
-- - Language-agnostic: the built-in `simple` configuration (no stemming, no stop words), because
--   the mirror is English, Portuguese, Spanish and more in one table.
-- - Accents folded by `search_fold` (lower case + a fixed Latin accent map with translate()), the
--   same function on the document and on the query, so "cafe" finds "café" and "eleicao"
--   finds "eleição". Pure built-ins, IMMUTABLE, so it may be used in the vector and index.
-- - The document: the title (weight A), the tags (B) and the first 10,000 characters of the body
--   with HTML tags, URLs and HTML entities blanked (D).
-- - Kept in a column by a trigger that recomputes it only when the title, tags or body change
--   (an INSERT, or an edit picked up by the refresh): updates of counts, payouts and moderation
--   flags never pay for it. A stored generated column would be recomputed on every UPDATE.
-- - A GIN index on the column answers `search_vector @@ websearch_to_tsquery('simple', search_fold($1))`.

-- Lower case, Latin accents removed. Keep the two strings the same length (57 characters).
CREATE OR REPLACE FUNCTION search_fold(value text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  RETURN translate(lower(value),
    'áàâãäåāăąçćčďéèêëēėęěíìîïīįłñńňóòôõöøōőřśšşťúùûüūůűųýÿźżž',
    'aaaaaaaaacccdeeeeeeeeiiiiiilnnnoooooooorssstuuuuuuuuyyzzz');

-- The searchable document of one mirrored post or snap.
CREATE OR REPLACE FUNCTION content_search_document(title text, tags text[], body text) RETURNS tsvector
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN setweight(to_tsvector('simple'::regconfig, search_fold(coalesce(title, ''))), 'A')
      || setweight(to_tsvector('simple'::regconfig, search_fold(coalesce(array_to_string(tags, ' '), ''))), 'B')
      || setweight(to_tsvector('simple'::regconfig, search_fold(left(
           regexp_replace(coalesce(body, ''), '<[^>]*>|https?://[^\s)\]"''<>]+|&[a-z]+;', ' ', 'gi'),
           10000))), 'D');

-- Fail fast rather than queue behind a long transaction (a queued ACCESS EXCLUSIVE request would
-- hold up every read of content behind it).
SET lock_timeout = '15s';

ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "search_vector" tsvector;

-- Fills NEW.search_vector. The conditions are on the triggers, so updates that do not change the
-- text never call it.
CREATE OR REPLACE FUNCTION content_search_vector_update() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector := content_search_document(NEW.title, NEW.tags, NEW.body);
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS content_search_vector ON "content";

DROP TRIGGER IF EXISTS content_search_vector_insert ON "content";
CREATE TRIGGER content_search_vector_insert
  BEFORE INSERT ON "content"
  FOR EACH ROW EXECUTE FUNCTION content_search_vector_update();

-- `UPDATE OF` fires whenever a column is named in SET, and the ingest's content upsert names title,
-- tags and body together with payouts (when any column differs), so the WHEN clause is what keeps
-- payout, count and moderation updates free. A row the backfill has not reached yet (vector null)
-- gets its vector on its next text update.
DROP TRIGGER IF EXISTS content_search_vector_update ON "content";
CREATE TRIGGER content_search_vector_update
  BEFORE UPDATE OF title, tags, body ON "content"
  FOR EACH ROW
  WHEN (OLD.title IS DISTINCT FROM NEW.title
     OR OLD.tags IS DISTINCT FROM NEW.tags
     OR OLD.body IS DISTINCT FROM NEW.body
     OR NEW.search_vector IS NULL)
  EXECUTE FUNCTION content_search_vector_update();

RESET lock_timeout;
