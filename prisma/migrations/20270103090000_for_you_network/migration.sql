-- For you's network term (docs/RECOMMENDER.md "Network"): authors followed by several accounts the
-- reader follows, refreshed daily per reader by the `network` ingest stream. Additive.
ALTER TABLE "interest_profile" ADD COLUMN "network" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "interest_profile" ADD COLUMN "network_at" TIMESTAMPTZ(3);
