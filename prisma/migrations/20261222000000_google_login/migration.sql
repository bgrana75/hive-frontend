-- Google login, account links and the server signer's audit (feature/google-login).
-- Backward compatible with the deployed code: three new tables, and on `session` a new nullable
-- google_sub column while `account` stops being NOT NULL. The deployed code always writes
-- `account` and never reads google_sub, so it behaves exactly as before. IF NOT EXISTS keeps a
-- re-run harmless.

CREATE TABLE IF NOT EXISTS "google_identity" (
    "sub" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_normalised" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_sign_in_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "google_identity_pkey" PRIMARY KEY ("sub")
);

CREATE TABLE IF NOT EXISTS "account_link" (
    "google_sub" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "email_normalised" TEXT NOT NULL,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_link_pkey" PRIMARY KEY ("google_sub"),
    CONSTRAINT "account_link_google_sub_fkey" FOREIGN KEY ("google_sub") REFERENCES "google_identity"("sub") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "account_link_account_key" ON "account_link"("account");
CREATE UNIQUE INDEX IF NOT EXISTS "account_link_email_normalised_key" ON "account_link"("email_normalised");

CREATE TABLE IF NOT EXISTS "signing_audit" (
    "id" BIGSERIAL NOT NULL,
    "account" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "tx_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signing_audit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "signing_audit_account_created_at_idx" ON "signing_audit"("account", "created_at");
CREATE INDEX IF NOT EXISTS "signing_audit_created_at_idx" ON "signing_audit"("created_at");

ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "google_sub" TEXT;
ALTER TABLE "session" ALTER COLUMN "account" DROP NOT NULL;
CREATE INDEX IF NOT EXISTS "session_google_sub_idx" ON "session"("google_sub");
DO $$ BEGIN
    ALTER TABLE "session" ADD CONSTRAINT "session_google_sub_fkey" FOREIGN KEY ("google_sub") REFERENCES "google_identity"("sub") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
