-- The per-account default vote weights (upvote, downvote). Additive only: one new table.
-- CreateTable
CREATE TABLE "vote_preference" (
    "account" TEXT NOT NULL,
    "up_percent" INTEGER NOT NULL,
    "down_percent" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vote_preference_pkey" PRIMARY KEY ("account")
);
