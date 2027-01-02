import { READING_EVENT_RETENTION_DAYS } from "@/domain/reading/reading";

/**
 * The feed measurement report (`pnpm feed:report --measure [days]`, docs/RECOMMENDER.md §11 and
 * "Measurement report"): per UTC day and surface, aggregates of what we already record. Pure; the
 * query is feed-measurement.data.ts. Aggregates only: a row is one day and one surface over every
 * reader, never a reader, and a row with fewer than `minReaders` readers is printed without its numbers.
 *
 * The unit is one reader shown one post on one day (an impression, the author's own left out). Open,
 * completion, like, comment and follow are counted on that unit the same UTC day.
 */
export const MEASUREMENT = {
  /** Days reported when none are asked for. */
  defaultDays: 14,
  /** At most as far back as reading events are kept. */
  maxDays: READING_EVENT_RETENTION_DAYS,
  /** A day and surface with fewer distinct readers is shown without numbers: too few to be an aggregate. */
  minReaders: 5,
  /** Likes, comments and follows are given per this many impressions. */
  perImpressions: 100,
} as const;

/** Where the post was shown from, as far as events tell: the content kind (they do not record the feed or tab). */
export type MeasurementSurface = "post" | "snap" | "unmirrored";

/** One day and surface as the query returns it: counts only. `comments` is null for days older than the reply mirror keeps. */
export interface MeasurementCounts {
  day: Date;
  surface: MeasurementSurface;
  readers: number;
  impressions: number;
  opens: number;
  /** Sum and count of the reading completion of opened units with a known length. */
  completionSum: number;
  completionCount: number;
  likes: number;
  comments: number | null;
  follows: number;
  /** Units whose author the reader had never responded to before that day (like, open, save, comment, follow). */
  newAuthor: number;
}

export type MeasurementDay =
  | {
      day: string;
      surface: MeasurementSurface;
      suppressed: false;
      readers: number;
      impressions: number;
      openRate: number;
      averageCompletion: number | null;
      likesPer100: number;
      commentsPer100: number | null;
      followsPer100: number;
      newAuthorShare: number;
    }
  | { day: string; surface: MeasurementSurface; suppressed: true };

/** The days to report: the asked number, else the default, within [1, maxDays]. */
export function measurementDays(asked: number | null): number {
  if (asked === null || !Number.isFinite(asked)) return MEASUREMENT.defaultDays;
  return Math.min(MEASUREMENT.maxDays, Math.max(1, Math.floor(asked)));
}

/** The rates of one day and surface, or only its key when it has too few readers to be an aggregate. */
export function toMeasurementDay(counts: MeasurementCounts): MeasurementDay {
  const day = counts.day.toISOString().slice(0, 10);
  if (counts.readers < MEASUREMENT.minReaders || counts.impressions === 0) return { day, surface: counts.surface, suppressed: true };
  const per = (value: number) => (value * MEASUREMENT.perImpressions) / counts.impressions;
  return {
    day,
    surface: counts.surface,
    suppressed: false,
    readers: counts.readers,
    impressions: counts.impressions,
    openRate: counts.opens / counts.impressions,
    averageCompletion: counts.completionCount > 0 ? counts.completionSum / counts.completionCount : null,
    likesPer100: per(counts.likes),
    commentsPer100: counts.comments === null ? null : per(counts.comments),
    followsPer100: per(counts.follows),
    newAuthorShare: counts.newAuthor / counts.impressions,
  };
}
