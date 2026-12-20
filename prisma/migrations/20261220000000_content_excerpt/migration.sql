-- Plain-text excerpt of a post or snap, derived by the ingest (excerptOf in
-- src/domain/content/content.ts). Nullable: existing rows are filled by the `excerpts` ingest
-- stream from the stored body, and the feed derives it on read until then.
ALTER TABLE "content" ADD COLUMN IF NOT EXISTS "excerpt" TEXT;
