-- Wallet login and likes from the app (feature/wallet-login): sessions, one-time auth challenges,
-- pending likes and rate-limit counters. Additive only: four new tables, nothing existing changes,
-- so the deployed code is unaffected. IF NOT EXISTS keeps a re-run harmless.

CREATE TABLE IF NOT EXISTS "session" (
    "id" TEXT NOT NULL,
    "previous_id" TEXT,
    "account" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "signing" TEXT NOT NULL,
    "provider" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "session_previous_id_key" ON "session"("previous_id");
CREATE INDEX IF NOT EXISTS "session_account_idx" ON "session"("account");
CREATE INDEX IF NOT EXISTS "session_expires_at_idx" ON "session"("expires_at");

CREATE TABLE IF NOT EXISTS "auth_challenge" (
    "id" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "subject" TEXT,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "auth_challenge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "auth_challenge_expires_at_idx" ON "auth_challenge"("expires_at");

CREATE TABLE IF NOT EXISTS "pending_like" (
    "account" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "permlink" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "tx_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pending_like_pkey" PRIMARY KEY ("account","author","permlink")
);
CREATE INDEX IF NOT EXISTS "pending_like_expires_at_idx" ON "pending_like"("expires_at");

CREATE TABLE IF NOT EXISTS "rate_limit" (
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "rate_limit_pkey" PRIMARY KEY ("key")
);
CREATE INDEX IF NOT EXISTS "rate_limit_window_start_idx" ON "rate_limit"("window_start");
