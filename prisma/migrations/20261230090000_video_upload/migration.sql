-- Video uploads to 3Speak (docs/AUTH.md §9 "Video uploads", feature/video-upload). Additive: one new
-- table and its indexes; nothing existing changes. Nothing writes to it until VIDEO_UPLOAD_ENABLED is
-- true and THREESPEAK_API_KEY is set.

CREATE TABLE IF NOT EXISTS "video_upload" (
    "id" BIGSERIAL NOT NULL,
    "account" TEXT NOT NULL,
    "asset" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "embed_url" TEXT NOT NULL,
    "short" BOOLEAN NOT NULL,
    "state" TEXT NOT NULL,
    "hive_permlink" TEXT,
    "failure_reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploaded_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "linked_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_upload_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "video_upload_state_check" CHECK ("state" IN ('token-issued', 'uploaded', 'published-on-hive', 'linked', 'failed'))
);

-- One row per asset: 3Speak mints a new asset name with every token.
CREATE UNIQUE INDEX IF NOT EXISTS "video_upload_asset_key" ON "video_upload"("asset");
-- A user's uploads (the per-account audit), and the bridge's queue (due published-on-hive rows).
CREATE INDEX IF NOT EXISTS "video_upload_account_created_at_idx" ON "video_upload"("account", "created_at");
CREATE INDEX IF NOT EXISTS "video_upload_state_next_attempt_at_idx" ON "video_upload"("state", "next_attempt_at");
