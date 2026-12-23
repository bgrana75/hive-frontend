-- Posting actions (votes, comments, follows, community joins): the viewer's pending actions and the
-- recommender's interest signals. Additive only: two new tables, nothing existing changes.
-- CreateTable
CREATE TABLE "pending_action" (
    "account" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "tx_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pending_action_pkey" PRIMARY KEY ("account","kind","target")
);

-- CreateTable
CREATE TABLE "interest_signal" (
    "account" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "first_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interest_signal_pkey" PRIMARY KEY ("account","kind","target")
);

-- CreateIndex
CREATE INDEX "pending_action_expires_at_idx" ON "pending_action"("expires_at");

-- CreateIndex
CREATE INDEX "interest_signal_account_last_at_idx" ON "interest_signal"("account", "last_at" DESC);
