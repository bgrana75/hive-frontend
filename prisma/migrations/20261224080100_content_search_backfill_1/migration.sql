-- Search backfill, step 1 of 4 (see 20261224080000_content_search): 5,000 rows without a
-- vector, by id. Names only search_vector in SET, so the update trigger (OF title, tags, body) does
-- not fire and nothing is computed twice. Row locks on these rows only; inserts never wait.
UPDATE "content" SET search_vector = content_search_document(title, tags, body)
WHERE id IN (SELECT id FROM "content" WHERE search_vector IS NULL ORDER BY id LIMIT 5000);
