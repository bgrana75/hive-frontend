-- Snaps by community (the Snaps timeline's community filter, src/domain/snap): the community a
-- snap names in its json_metadata tags (`taggedCommunityOf` in src/domain/content/content.ts).
-- Additive only.
--
-- Applied on a live database while the web app and the 30-second ingest run:
-- - ADD COLUMN without a default is metadata only (milliseconds), but takes ACCESS EXCLUSIVE on
--   content for that instant; lock_timeout bounds the wait behind a long transaction.
-- - The index is a plain CREATE INDEX (CONCURRENTLY cannot run inside a migration's transaction):
--   a SHARE lock while it builds, reads go on, writes to content wait. Every row's new column is
--   null at this point, so the build is a scan of ~25,000 rows: about a second.
-- Nothing is backfilled here: the marker is in json_metadata, which the mirror does not keep. The
-- ingest's `snap-communities` stream fills existing snaps from HafSQL by key (500 a batch, about
-- 15 keyed queries for the whole 30-day mirror) and every newly ingested snap gets it from the mapper.
-- Idempotent (IF NOT EXISTS): after a failure, `prisma migrate resolve --rolled-back <name>` and
-- deploy again.
SET lock_timeout = '15s';

ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "snap_community" TEXT;

CREATE INDEX IF NOT EXISTS "content_snap_community_created_at_idx" ON "content" ("snap_community", "created_at" DESC);

RESET lock_timeout;
