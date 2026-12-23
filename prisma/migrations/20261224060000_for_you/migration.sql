-- "For you" v1: reading events, bookmarks, the precomputed interest profile and the reading privacy
-- preference (docs/RECOMMENDER.md §12). Additive only: four new tables, no change to existing ones.

-- CreateTable
CREATE TABLE "reading_event" (
    "id" BIGSERIAL NOT NULL,
    "account" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "dwell_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reading_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookmark" (
    "account" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookmark_pkey" PRIMARY KEY ("account","author","permlink")
);

-- CreateTable
CREATE TABLE "interest_profile" (
    "account" TEXT NOT NULL,
    "authors" JSONB NOT NULL DEFAULT '{}',
    "communities" JSONB NOT NULL DEFAULT '{}',
    "tags" JSONB NOT NULL DEFAULT '{}',
    "signals" INTEGER NOT NULL DEFAULT 0,
    "computed_at" TIMESTAMPTZ(3),
    "dirty_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interest_profile_pkey" PRIMARY KEY ("account")
);

-- CreateTable
CREATE TABLE "reading_preference" (
    "account" TEXT NOT NULL,
    "personalise" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reading_preference_pkey" PRIMARY KEY ("account")
);

-- CreateIndex
CREATE INDEX "reading_event_account_created_at_idx" ON "reading_event"("account", "created_at" DESC);

-- CreateIndex
CREATE INDEX "reading_event_created_at_idx" ON "reading_event"("created_at");

-- CreateIndex
CREATE INDEX "bookmark_account_created_at_idx" ON "bookmark"("account", "created_at" DESC);
