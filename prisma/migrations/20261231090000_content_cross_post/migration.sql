-- Cross-posts (src/domain/cross-post, feature/cross-post): the post a mirrored root post cross-posts,
-- from `crossPostOf` (json_metadata `original_author` / `original_permlink` with the `cross-post` tag,
-- else the body's lead line "This is a cross post of [@author/permlink]…"). NULL for every other row.
-- Feeds show the original in its place and keep cross-posts out of the global feeds and the sitemap.
-- Additive only.
--
-- Applied on a live database while the web app and the 30-second ingest run:
-- - ADD COLUMN without a default is metadata only (milliseconds), but takes ACCESS EXCLUSIVE on
--   content for that instant; lock_timeout bounds the wait behind a long transaction.
-- - The UPDATE fills the rows already mirrored from their stored body (the mirror keeps no
--   json_metadata; every cross-post sampled carries the lead line, 2026-12-25): a LIKE prefilter, one
--   scan of the root posts, about 150 rows to write (389 cross-posts in 80 days; 30 days mirrored).
--   New and edited rows get the columns from the ingest mapper.
-- No index: the columns are read with the row, and the feeds' filter is `cross_post_author IS NULL`.
-- Idempotent: after a failure, `prisma migrate resolve --rolled-back <name>` and deploy again.
SET lock_timeout = '15s';

ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "cross_post_author" TEXT;
ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "cross_post_permlink" TEXT;

UPDATE "content" AS c
SET "cross_post_author" = s.lead[1], "cross_post_permlink" = s.lead[2]
FROM (
  SELECT "id", regexp_match("body", '^This is a cross post of \[@([a-z0-9.-]+)/([a-z0-9._-]+)\]') AS lead
  FROM "content"
  WHERE "kind" = 'POST' AND "cross_post_author" IS NULL AND "body" LIKE 'This is a cross post of [@%'
) AS s
WHERE c."id" = s."id" AND s.lead IS NOT NULL;

RESET lock_timeout;
