-- Image uploads from the composer, one row per attempt (docs/AUTH.md §9 "Image uploads").
-- Additive only: a new table and its indexes.
CREATE TABLE IF NOT EXISTS "image_upload_audit" (
    "id" BIGSERIAL NOT NULL,
    "account" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "content_type" TEXT,
    "url" TEXT,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "image_upload_audit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "image_upload_audit_account_created_at_idx" ON "image_upload_audit"("account", "created_at");
CREATE INDEX IF NOT EXISTS "image_upload_audit_created_at_idx" ON "image_upload_audit"("created_at");
