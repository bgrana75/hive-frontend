-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "content_kind" AS ENUM ('POST', 'SNAP');

-- CreateTable
CREATE TABLE "content" (
    "id" SERIAL NOT NULL,
    "kind" "content_kind" NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "source_id" INTEGER NOT NULL,
    "parent_author" TEXT,
    "parent_permlink" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "community" TEXT,
    "tags" TEXT[],
    "app" TEXT,
    "app_name" TEXT,
    "images" TEXT[],
    "image_count" INTEGER NOT NULL,
    "word_count" INTEGER NOT NULL,
    "body_fingerprint" TEXT NOT NULL,
    "language" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "edited_at" TIMESTAMPTZ(3),
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "reply_count" INTEGER NOT NULL DEFAULT 0,
    "human_replier_count" INTEGER NOT NULL DEFAULT 0,
    "pending_payout_hbd" BIGINT NOT NULL DEFAULT 0,
    "payout_hbd" BIGINT NOT NULL DEFAULT 0,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community" (
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "lang" TEXT,
    "is_nsfw" BOOLEAN NOT NULL,
    "subscribers" INTEGER NOT NULL,
    "num_authors" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "like" (
    "account" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "op_id" BIGINT NOT NULL,
    "liked_at" TIMESTAMPTZ(3) NOT NULL,
    "app" TEXT,

    CONSTRAINT "like_pkey" PRIMARY KEY ("account","author","permlink")
);

-- CreateTable
CREATE TABLE "like_count" (
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "like_count_pkey" PRIMARY KEY ("author","permlink")
);

-- CreateTable
CREATE TABLE "ingest_state" (
    "stream" TEXT NOT NULL,
    "cursor" TEXT,
    "completed_at" TIMESTAMPTZ(3),
    "last_count" INTEGER,
    "last_duration_ms" INTEGER,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingest_state_pkey" PRIMARY KEY ("stream")
);

-- CreateIndex
CREATE INDEX "content_kind_created_at_idx" ON "content"("kind", "created_at" DESC);

-- CreateIndex
CREATE INDEX "content_community_created_at_idx" ON "content"("community", "created_at" DESC);

-- CreateIndex
CREATE INDEX "content_author_created_at_idx" ON "content"("author", "created_at" DESC);

-- CreateIndex
CREATE INDEX "content_tags_idx" ON "content" USING GIN ("tags");

-- CreateIndex
CREATE UNIQUE INDEX "content_author_permlink_key" ON "content"("author", "permlink");

-- CreateIndex
CREATE INDEX "community_rank_idx" ON "community"("rank");

-- CreateIndex
CREATE INDEX "like_author_permlink_idx" ON "like"("author", "permlink");
