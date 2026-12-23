-- Post cards that lead with a video (src/domain/post): the source URL of the first picture-or-player
-- in the body when it is a video we play in place (`leadVideoOf` in src/domain/content/content.ts,
-- over the renderer's `embedOf`), "" when the body leads with no video, NULL until derived.
-- And the excerpt rule change of the same day: lines that only link to the video ("▶ Watch on
-- 3speak.tv") are left out of excerpts, so the excerpts of the rows that may hold one go back to
-- NULL and the `derived` stream writes them again from the stored body. Additive only.
--
-- Applied on a live database while the web app and the 30-second ingest run:
-- - ADD COLUMN without a default is metadata only (milliseconds), but takes ACCESS EXCLUSIVE on
--   content for that instant; lock_timeout bounds the wait behind a long transaction.
-- - The UPDATE is one scan of the mirror's bodies (about 0.4 s on ~19,000 rows, measured
--   2026-12-23) and rewrites about 1,100 rows; feeds read a NULL excerpt as "derive it from the
--   body now" (`toPostSummary`), so cards stay right until the `derived` stream has run.
-- No index: the column is only read with the row.
-- Nothing else is backfilled here: the `video-embeds` stream fills the column from the stored body
-- (no HafSQL, 500 a batch, at most 10,000 rows a pass), and new or edited rows get it from the mapper.
-- Idempotent: after a failure, `prisma migrate resolve --rolled-back <name>` and deploy again.
SET lock_timeout = '15s';

ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "video_embed" TEXT;

UPDATE "content" SET "excerpt" = NULL
WHERE "excerpt" IS NOT NULL
  AND "body" ~* '\]\(\s*<?https?://([a-z]+\.)?(3speak\.(tv|online|co)|media\.liketu\.social|ipfs\.skatehive\.app|ipfs\.hivetasks\.com|youtube\.com|youtu\.be)/';

RESET lock_timeout;
