-- Notifications: the per-account read marker and kind settings (private, off-chain). Additive only: one new table.
-- CreateTable
CREATE TABLE "notification_state" (
    "account" TEXT NOT NULL,
    "last_read_at" TIMESTAMPTZ(3),
    "settings" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_state_pkey" PRIMARY KEY ("account")
);
