-- Which list showed a post card (the impression's `source`, FEED_SOURCES in src/domain/reading/reading.ts),
-- for the feed measurement report only (docs/RECOMMENDER.md "Measurement report"). Additive: one nullable
-- column, no default, no index; rows stored before it stay null (unknown).
ALTER TABLE "reading_event" ADD COLUMN "source" TEXT;
