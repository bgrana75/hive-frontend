-- For you discovery (docs/RECOMMENDER.md "Discovery"). Additive only: new nullable columns, new tables.

-- The authors' reputation, refreshed daily by the `account-ages` stream: For you's spam floor only.
ALTER TABLE "account_age" ADD COLUMN "reputation" BIGINT;
ALTER TABLE "account_age" ADD COLUMN "reputation_at" TIMESTAMPTZ(3);

-- Term affinities and the per-author response measure, in the profile row (personal data, same rules).
ALTER TABLE "interest_profile" ADD COLUMN "terms" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "interest_profile" ADD COLUMN "fatigue" JSONB NOT NULL DEFAULT '{}';

-- Document frequency of words in recent public posts (the `terms` stream, daily).
CREATE TABLE "term_frequency" (
    "term" TEXT NOT NULL,
    "docs" INTEGER NOT NULL,

    CONSTRAINT "term_frequency_pkey" PRIMARY KEY ("term")
);

-- Each recent post's distinctive words (the `terms` stream).
CREATE TABLE "content_term" (
    "content_id" INTEGER NOT NULL,
    "terms" TEXT[],
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_term_pkey" PRIMARY KEY ("content_id")
);

-- Anonymous per-post reading counts over the last 7 days (the `read-stats` stream).
CREATE TABLE "post_read_stats" (
    "content_id" INTEGER NOT NULL,
    "readers" INTEGER NOT NULL,
    "opens" INTEGER NOT NULL,
    "completion_sum" REAL NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "post_read_stats_pkey" PRIMARY KEY ("content_id")
);
