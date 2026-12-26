/**
 * Read quality (docs/RECOMMENDER.md "Read quality"): how readers who were shown a post responded to
 * it, from anonymous counts (`post_read_stats`: distinct readers shown it, readers who opened it, the
 * sum of their reading completion). A popularity-independent quality signal: a post nobody liked
 * but that most readers who saw it opened and read through is good; one most readers scrolled past,
 * or opened and left at once, is not. Hive votes and payout are not part of it. Pure.
 *
 *   open rate  = (opens + n·p₀) ÷ (readers + n)           smoothed toward the site's open rate p₀
 *   completion = (completion sum + n·c₀) ÷ (opens + n)     smoothed toward the site's completion c₀
 *   quality    = √((open rate ÷ p₀) × (completion ÷ c₀)), clamped to [min, max]
 *
 * With no data it is exactly 1; with a few readers it barely moves (n = READ_QUALITY.priorReaders
 * pseudo-readers at the site average); with many it says what readers did.
 */

export const READ_QUALITY = {
  /** Pseudo-readers at the site average every post starts with (the minimum sample, smoothly). */
  priorReaders: 10,
  /** Bounds of the factor: a post readers ignore loses at most half, one they love gains at most double. */
  min: 0.5,
  max: 2,
} as const;

/** One post's anonymous counts. */
export interface ReadCounts {
  readers: number;
  opens: number;
  completionSum: number;
}

/** The site's averages the smoothing pulls toward; null when there is no reading data at all. */
export interface ReadPriors {
  openRate: number;
  completion: number;
}

/** The averages over a set of posts (the feed's candidates): Σ opens ÷ Σ readers, Σ completion ÷ Σ opens. */
export function readPriors(posts: readonly Partial<ReadCounts>[]): ReadPriors | null {
  let readers = 0;
  let opens = 0;
  let completion = 0;
  for (const post of posts) {
    readers += Math.max(0, post.readers ?? 0);
    opens += Math.max(0, post.opens ?? 0);
    completion += Math.max(0, post.completionSum ?? 0);
  }
  if (readers <= 0 || opens <= 0 || completion <= 0) return null;
  return { openRate: Math.min(1, opens / readers), completion: Math.min(1, completion / opens) };
}

/** The factor for one post (1 without priors or counts). */
export function readQuality(counts: Partial<ReadCounts>, priors: ReadPriors | null): number {
  if (!priors) return 1;
  const n = READ_QUALITY.priorReaders;
  const readers = Math.max(0, counts.readers ?? 0);
  const opens = Math.min(readers, Math.max(0, counts.opens ?? 0));
  const completionSum = Math.min(opens, Math.max(0, counts.completionSum ?? 0));
  const openRate = (opens + n * priors.openRate) / (readers + n);
  const completion = (completionSum + n * priors.completion) / (opens + n);
  const factor = Math.sqrt((openRate / priors.openRate) * (completion / priors.completion));
  return Math.min(READ_QUALITY.max, Math.max(READ_QUALITY.min, factor));
}
