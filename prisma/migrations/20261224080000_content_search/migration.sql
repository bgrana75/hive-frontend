-- Full-text search over the mirror (posts and snaps): docs/INGEST.md §1 "Search column",
-- src/domain/search. Additive only; needs NO extension (no unaccent, no pg_trgm) and no superuser.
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

ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "search_vector" tsvector;

CREATE OR REPLACE FUNCTION content_search_vector_update() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT'
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.tags IS DISTINCT FROM OLD.tags
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.search_vector IS NULL THEN
    NEW.search_vector := content_search_document(NEW.title, NEW.tags, NEW.body);
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS content_search_vector ON "content";
CREATE TRIGGER content_search_vector
  BEFORE INSERT OR UPDATE OF title, tags, body ON "content"
  FOR EACH ROW EXECUTE FUNCTION content_search_vector_update();

-- Backfill the rows already mirrored (measured 2026-12-22: ~3.3 s of vector computation for
-- 11.5k posts + 6.5k snaps, plus the row writes; see docs/INGEST.md).
UPDATE "content" SET search_vector = content_search_document(title, tags, body) WHERE search_vector IS NULL;

CREATE INDEX IF NOT EXISTS "content_search_vector_idx" ON "content" USING gin ("search_vector");
