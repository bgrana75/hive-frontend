-- When each author we mirror created their Hive account (the New users feed, docs/RECOMMENDER.md §12).
-- Additive: one new table, filled by the ingest's `account-ages` stream. Public chain data; it never changes.
CREATE TABLE "account_age" (
    "account" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_age_pkey" PRIMARY KEY ("account")
);

-- The feed asks "accounts created since X": the young ones are few, so this index finds them directly.
CREATE INDEX "account_age_created_at_idx" ON "account_age"("created_at" DESC);
