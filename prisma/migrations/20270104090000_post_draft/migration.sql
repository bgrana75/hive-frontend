-- Drafts and templates of posts (src/domain/draft, Create post): private, off-chain, one row per
-- account and draft. Additive: a new table, nothing else changes.
CREATE TABLE "post_draft" (
    "account" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tags" TEXT[],
    "community_name" TEXT,
    "community_title" TEXT,
    "cover" TEXT,
    "show_on_blog" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "post_draft_pkey" PRIMARY KEY ("account","id")
);

-- The drafts list and the per-account caps: one account's drafts (or templates), newest first.
CREATE INDEX "post_draft_account_kind_updated_at_idx" ON "post_draft"("account", "kind", "updated_at" DESC);
