-- A user's choices about what content they see (Settings → Content). Additive: one new table, one row per
-- account that changed a choice; no row = the defaults (automated comments and snaps hidden).
CREATE TABLE "content_preference" (
    "account" TEXT NOT NULL,
    "hide_automated" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_preference_pkey" PRIMARY KEY ("account")
);
