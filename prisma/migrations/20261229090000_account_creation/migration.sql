-- Account creation for Google users without a Hive account (docs/AUTH.md §10, feature/account-creation).
-- Additive: three new tables and their indexes; nothing existing changes. The deployed code never reads
-- them. Nothing works until ACCOUNT_CREATION_ENABLED is true and the secrets are set.

CREATE TABLE IF NOT EXISTS "account_creation_request" (
    "id" BIGSERIAL NOT NULL,
    "google_sub" TEXT NOT NULL,
    "email_key" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "failure_reason" TEXT,
    "broadcasts" INTEGER NOT NULL DEFAULT 0,
    "last_broadcast_at" TIMESTAMPTZ(3),
    "tx_id" TEXT,
    "lease_until" TIMESTAMPTZ(3),
    "linked_at" TIMESTAMPTZ(3),
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_on_chain_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_creation_request_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_creation_request_state_check" CHECK ("state" IN ('waiting', 'creating', 'created', 'failed', 'cancelled'))
);

-- The queue, first come first served: the oldest waiting or creating request.
CREATE INDEX IF NOT EXISTS "account_creation_request_state_id_idx" ON "account_creation_request"("state", "id");
CREATE INDEX IF NOT EXISTS "account_creation_request_google_sub_idx" ON "account_creation_request"("google_sub");
CREATE INDEX IF NOT EXISTS "account_creation_request_account_idx" ON "account_creation_request"("account");

-- One creation per Google account, per mailbox and per name, for ever: a holding request (waiting,
-- creating, created) blocks another. Failed and cancelled requests do not hold anything.
CREATE UNIQUE INDEX IF NOT EXISTS "account_creation_request_holding_sub_key"
    ON "account_creation_request"("google_sub") WHERE "state" IN ('waiting', 'creating', 'created');
CREATE UNIQUE INDEX IF NOT EXISTS "account_creation_request_holding_email_key"
    ON "account_creation_request"("email_key") WHERE "state" IN ('waiting', 'creating', 'created');
CREATE UNIQUE INDEX IF NOT EXISTS "account_creation_request_holding_account_key"
    ON "account_creation_request"("account") WHERE "state" IN ('waiting', 'creating', 'created');

CREATE TABLE IF NOT EXISTS "custody_key" (
    "request_id" BIGINT NOT NULL,
    "account" TEXT NOT NULL,
    "owner_public_key" TEXT NOT NULL,
    "active_public_key" TEXT NOT NULL,
    "posting_public_key" TEXT NOT NULL,
    "memo_public_key" TEXT NOT NULL,
    "key_version" INTEGER,
    "nonce" BYTEA,
    "ciphertext" BYTEA,
    "auth_tag" BYTEA,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_at" TIMESTAMPTZ(3),

    CONSTRAINT "custody_key_pkey" PRIMARY KEY ("request_id"),
    CONSTRAINT "custody_key_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "account_creation_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    -- The sealed record is whole (all four set) or gone (all NULL, after a claim).
    CONSTRAINT "custody_key_sealed_check" CHECK (
        ("key_version" IS NULL AND "nonce" IS NULL AND "ciphertext" IS NULL AND "auth_tag" IS NULL)
        OR ("key_version" IS NOT NULL AND "nonce" IS NOT NULL AND "ciphertext" IS NOT NULL AND "auth_tag" IS NOT NULL
            AND octet_length("nonce") = 12 AND octet_length("auth_tag") = 16)
    ),
    -- Unclaimed records keep their sealed key; claimed ones have none.
    CONSTRAINT "custody_key_claim_check" CHECK (("claimed_at" IS NULL) = ("ciphertext" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "custody_key_account_idx" ON "custody_key"("account");

CREATE TABLE IF NOT EXISTS "account_creation_audit" (
    "id" BIGSERIAL NOT NULL,
    "request_id" BIGINT NOT NULL,
    "account" TEXT NOT NULL,
    "from_state" TEXT,
    "to_state" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "reason" TEXT,
    "tx_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_creation_audit_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_creation_audit_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "account_creation_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "account_creation_audit_request_id_idx" ON "account_creation_audit"("request_id");
CREATE INDEX IF NOT EXISTS "account_creation_audit_created_at_idx" ON "account_creation_audit"("created_at");
