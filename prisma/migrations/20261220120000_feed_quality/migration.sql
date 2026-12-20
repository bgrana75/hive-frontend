-- Feed quality (feature/feed-quality): moderation, reply stats from our own reply mirror,
-- recurring-series and template counts, the reply mirror and the automated accounts.
-- Additive only: every new content column is nullable and NULL means "not computed yet", which the
-- feed treats as before (no filter, no penalty, legacy human_replier_count). Ingest code from before
-- this migration neither reads nor writes any of it. IF NOT EXISTS keeps a re-run harmless.

ALTER TABLE "content"
  ADD COLUMN IF NOT EXISTS "human_repliers" INTEGER,
  ADD COLUMN IF NOT EXISTS "engaged_repliers" INTEGER,
  ADD COLUMN IF NOT EXISTS "human_replies" INTEGER,
  ADD COLUMN IF NOT EXISTS "one_liner_replies" INTEGER,
  ADD COLUMN IF NOT EXISTS "moderation" INTEGER,
  ADD COLUMN IF NOT EXISTS "title_fingerprint" TEXT,
  ADD COLUMN IF NOT EXISTS "series_count" INTEGER,
  ADD COLUMN IF NOT EXISTS "template_count" INTEGER;

CREATE TABLE IF NOT EXISTS "reply" (
    "source_id" INTEGER NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "parent_author" TEXT NOT NULL,
    "parent_permlink" TEXT NOT NULL,
    "root_author" TEXT NOT NULL,
    "root_permlink" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "word_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reply_pkey" PRIMARY KEY ("source_id")
);

CREATE TABLE IF NOT EXISTS "automated_account" (
    "account" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "replies" INTEGER,
    "roots" INTEGER,
    "templates" INTEGER,
    "top_template" TEXT,
    "top_template_count" INTEGER,
    "detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automated_account_pkey" PRIMARY KEY ("account")
);

CREATE INDEX IF NOT EXISTS "reply_root_author_root_permlink_idx" ON "reply"("root_author", "root_permlink");
CREATE INDEX IF NOT EXISTS "reply_parent_author_parent_permlink_idx" ON "reply"("parent_author", "parent_permlink");
CREATE INDEX IF NOT EXISTS "reply_created_at_idx" ON "reply"("created_at");
