-- Reblogs: one row per account and post, filled by the ingest's `reblogs` stream (docs/INGEST.md §2, §7c).
-- Additive: one new table and its indexes; nothing else changes. Public chain data, kept 180 days.
CREATE TABLE "reblog" (
    "account" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "op_id" BIGINT NOT NULL,
    "reblogged_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reblog_pkey" PRIMARY KEY ("account","author","permlink")
);

-- A post's reblog count and who reblogged it.
CREATE INDEX "reblog_author_permlink_idx" ON "reblog"("author", "permlink");

-- An account's reblogs, newest first: the Following feed, the profile's Blog view, the interest profile.
CREATE INDEX "reblog_account_reblogged_at_idx" ON "reblog"("account", "reblogged_at" DESC);

-- Retention (older than 180 days).
CREATE INDEX "reblog_reblogged_at_idx" ON "reblog"("reblogged_at");
