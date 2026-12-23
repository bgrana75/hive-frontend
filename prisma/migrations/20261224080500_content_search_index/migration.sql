-- Search, last step (see 20261224080000_content_search): any rows still without a vector
-- (normally none: the four backfill steps cover 20,000 rows and new rows get theirs from the
-- trigger), then the GIN index. CREATE INDEX CONCURRENTLY cannot run inside a migration's
-- transaction, so this is a plain CREATE INDEX: it holds a SHARE lock on content while it builds
-- (reads go on; inserts and updates wait), a few seconds at this size.
SET lock_timeout = '15s';

UPDATE "content" SET search_vector = content_search_document(title, tags, body) WHERE search_vector IS NULL;

CREATE INDEX IF NOT EXISTS "content_search_vector_idx" ON "content" USING gin ("search_vector");

RESET lock_timeout;
