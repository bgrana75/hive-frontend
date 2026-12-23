import "server-only";

import { getDb } from "@/server/db";

import { LONGEST_WINDOW_MS, RATE_LIMITS, retryAfterSeconds, windowStart, type RateLimitBucket } from "./rate-limit";

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** How often (per hit, on average) stale counters are swept. */
const SWEEP_PROBABILITY = 0.01;

/**
 * Counts one hit for `subject` in `bucket` and says whether it is within the bucket's limit. One
 * atomic upsert: a new window resets the count. The subject must not be sensitive (an IP address or
 * an account name; never a token).
 */
export async function hitRateLimit(bucket: RateLimitBucket, subject: string, now = new Date()): Promise<RateLimitResult> {
  const { limit, windowMs } = RATE_LIMITS[bucket];
  const start = windowStart(now, windowMs);
  const key = `${bucket}:${subject}`;
  const [row] = await getDb().$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limit AS r (key, window_start, count) VALUES (${key}, ${start}, 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN r.window_start = EXCLUDED.window_start THEN r.count + 1 ELSE 1 END,
      window_start = EXCLUDED.window_start
    RETURNING count`;
  if (Math.random() < SWEEP_PROBABILITY) await sweepRateLimits(now);
  return row.count <= limit ? { allowed: true } : { allowed: false, retryAfterSeconds: retryAfterSeconds(now, windowMs) };
}

/** Deletes counters whose window started longer ago than the longest policy window (so it has ended). */
async function sweepRateLimits(now: Date) {
  await getDb().rateLimit.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - LONGEST_WINDOW_MS) } } });
}
