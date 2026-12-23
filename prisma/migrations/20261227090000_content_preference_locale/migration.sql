-- The language a user chose (Settings → Language; docs/I18N.md §2), beside their other display choices.
-- Additive: one nullable column; null = never chosen (the browser's language decides). Existing rows keep it null.
ALTER TABLE "content_preference" ADD COLUMN "locale" TEXT;
