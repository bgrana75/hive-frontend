-- An account's likes, newest first (the profile's Likes tab, src/domain/like/liked.data.ts).
-- Without it a page reads every like of the account through the primary key's account prefix and
-- sorts them; with it a page is a keyset range of 21 index entries however many likes the account
-- has. Additive only: one new index.
-- CreateIndex
CREATE INDEX "like_account_liked_at_idx" ON "like"("account", "liked_at" DESC);
