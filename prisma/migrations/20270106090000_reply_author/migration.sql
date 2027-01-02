-- One account's replies, newest first, for the interest profile's seeding from the account's own
-- comments (PROFILE.seed, src/domain/interest-profile). Additive: one index, nothing else changes.
-- The reply mirror keeps REPLY_RETENTION_DAYS (8) of replies, so the index stays small.
CREATE INDEX "reply_author_created_at_idx" ON "reply"("author", "created_at" DESC);
