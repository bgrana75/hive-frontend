-- "Not interested" (src/domain/not-interested, a post's menu): private, off-chain, one row per
-- account and post. Additive: a new table, nothing else changes.
CREATE TABLE "not_interested" (
    "account" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "not_interested_pkey" PRIMARY KEY ("account","author","permlink")
);

-- The Not interested page, the profile rebuild and For you's window: one account's rows, newest first.
CREATE INDEX "not_interested_account_created_at_idx" ON "not_interested"("account", "created_at" DESC);
