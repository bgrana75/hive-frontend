/**
 * Feed rules: the Hot score, its penalties, the per-author and per-community caps, and the
 * automated-replier rule that decides who counts as a human replier. Pure; runs anywhere.
 *
 * EVERY weight and threshold of the public feed is a named constant in this file, so tuning is a
 * one-file edit (docs/RECOMMENDER.md §6–7 says what each rule is for). Never payout, votes,
 * reputation or stake: reputation is used only as a spam filter, by the moderation mask
 * (`MODERATION` in src/domain/content/content.ts), never as quality.
 */

// ---------------------------------------------------------------------------------------------
// Tuning

/** Hot = quality × penalty × freshness. */
export const HOT_WEIGHTS = {
  /** Points per like from another account (RECOMMENDER §2: +3). */
  like: 3,
  /** Points per distinct human replier who wrote at least one substantive reply (RECOMMENDER §2: +3). */
  engagedReplier: 3,
  /** Points per distinct human replier whose replies were all one-liners ("!PIZZA", "nice"). */
  oneLinerReplier: 1,
  /** freshness = 0.5 ^ (age_hours / halfLifeHours) (RECOMMENDER §6). */
  halfLifeHours: 36,
} as const;

/** A reply with fewer words than this (`wordCount`) is a one-liner; with this many, substantive. */
export const SUBSTANTIVE_REPLY_WORDS = 8;

/**
 * Quality multipliers for low-effort and repetitive posts (RECOMMENDER §6). They multiply, except
 * that series and templated are one fact seen two ways (a daily post repeats its title and its
 * body), so only the stronger of those two applies.
 */
export const PENALTY = {
  /** The author posts this title (dates and numbers blanked) again and again: a daily thread or report. */
  series: 0.5,
  /** The author posts this body template again (same `body_fingerprint`). */
  templated: 0.5,
  /** The author is an automated account (AUTOMATED_REPLIER) posting too. */
  automatedAuthor: 0.3,
  /** Most replies are one-liners in a busy thread: a chat room, not a discussion. */
  chat: 0.6,
} as const;

/** When a post belongs to a recurring series (`content.series_count`). */
export const SERIES = {
  /** The window the ingest counts same-title posts by the same author in, ending at the post. */
  windowDays: 7,
  /** That many posts (this one included) in the window make a series: more than twice a week. */
  minPosts: 3,
} as const;

/** When a post is templated (`content.template_count`). */
export const TEMPLATE = {
  /** Posts by the same author with the same body fingerprint in the SERIES window, this one included. */
  minPosts: 2,
  /** Bodies with fewer words are not compared: image-only posts all share one skeleton. */
  minWords: 20,
} as const;

/** When a thread is a chat room (`content.human_replies`, `content.short_replies`). */
export const CHAT = {
  /** Only busy threads: at least this many human replies. */
  minHumanReplies: 30,
  /** And at least this share of them one-liners (under SUBSTANTIVE_REPLY_WORDS words). */
  minOneLinerShare: 0.6,
} as const;

/**
 * The popularity-independent floors a quiet post must clear before a feed gives it attention it has
 * not earned from readers yet (New users, For you's discovery). Shared so both feeds agree.
 */
export const CONTENT_FLOOR = {
  /**
   * A post with fewer words than this AND no image is an empty shell: it says nothing about its
   * author (measured 2026-12-23: 3.8 % of the New users 1-month window; 38 of 7,159 public posts of 7
   * days on 2026-12-25). Image posts and short introductions stay.
   */
  minWordsWithoutImage: 10,
  /**
   * Hive accounts start at display reputation 25 and only downvotes push one below it. An author
   * under this floor has been flagged by the community: a spam EXCLUSION only, never a ranking term
   * (reputation is built from votes, which are not an interest or quality signal here). Measured
   * 2026-12-25: of 2,030 authors of public posts in 7 days, 146 sit at exactly 25 (most of them
   * newcomers: 132 of the 276 accounts under 30 days old), 34 are below 25 (73 posts, 1 %), none
   * below 0 (hivemind's grey line already hides those, MODERATION.lowReputation).
   */
  minReputation: 25,
} as const;

/**
 * Who counts toward what one account's actions say to everyone else (docs/RECOMMENDER.md "Counted
 * readers"): the likes in Hot's quality, the anonymous read counts (`post_read_stats`: read quality and
 * For you's discovery reader budget). An account that is not a counted reader still likes, reads and
 * is personalised normally: its own profile, its own like on the post and the public like count are
 * untouched; it only does not raise a post for others. Against cheap farms of fresh accounts.
 * - minAccountAgeDays: the account was at least this old when it acted (the like's or the first
 *   event's time, so a farm has to age its accounts before they count, and a real newcomer counts
 *   after a week). A week: Hot's window (HOT_WINDOW_DAYS), so an account made for one post's push
 *   never counts while that post is ranked.
 * - minReputation: CONTENT_FLOOR.minReputation, the same spam floor as for authors (flagged accounts
 *   only; a new account is at 25 and passes). An account whose reputation is not read yet passes
 *   (it is what hivemind gives a new account); the age has to be known.
 * - not automated (`automated_account`).
 * The SQL twin is `countedReaderSql` in counted-reader.data.ts, over the same constants (the floor
 * turned into hivemind's raw value by `minRawReputation`, src/domain/user/user.ts).
 */
export const COUNTED_READER = {
  minAccountAgeDays: 7,
  minReputation: CONTENT_FLOOR.minReputation,
} as const;

/** What the counted-reader rule reads about one account. `reputation` is the display score (`reputationScore`), null when not read yet. */
export interface ReaderFacts {
  createdAt: Date | null;
  reputation: number | null;
  automated: boolean;
}

/** COUNTED_READER: true when an action the account took at `at` may count for others. Unknown age = not counted. */
export function isCountedReader(reader: ReaderFacts, at: Date): boolean {
  if (reader.automated || reader.createdAt === null) return false;
  if (at.getTime() - reader.createdAt.getTime() < COUNTED_READER.minAccountAgeDays * 86_400_000) return false;
  return reader.reputation === null || reader.reputation >= COUNTED_READER.minReputation;
}

/** An empty shell: under CONTENT_FLOOR.minWordsWithoutImage words and no image. */
export const isEmptyShell = (wordCount: number | null, imageCount: number | null): boolean =>
  (wordCount ?? 0) < CONTENT_FLOOR.minWordsWithoutImage && (imageCount ?? 0) === 0;

/** RECOMMENDER §7: at most `perAuthor` posts per author and `perCommunity` per community in any `window`. */
export const CAPS = {
  window: 20,
  perAuthor: 2,
  perCommunity: 3,
  /**
   * Posts held back by a cap wait in the cursor. Past this many, the best waiting post is shown
   * even if it breaks a cap, which keeps the cursor small (it travels with "load more").
   */
  maxDeferred: 60,
} as const;

/**
 * When an account counts as automated for reply counting: in the last `windowDays` of replies
 * (its replies in its own threads left out), at least `minReplies` replies on `minRoots` different
 * posts, and either few distinct openings (`replyFingerprint`) per reply or one opening dominating.
 * Measured on 2026-12-20 (docs/INGEST.md §5): templated bots sit at a ratio of 0.00–0.14, people at 0.30 and above.
 */
export const AUTOMATED_REPLIER = {
  windowDays: 7,
  minReplies: 20,
  minRoots: 5,
  /** distinct openings ÷ replies at or below this = templated. */
  maxTemplateRatio: 0.15,
  /** or the most common opening's share of replies at or above this. */
  minTopTemplateShare: 0.8,
} as const;

/**
 * Manual corrections to the detector, the ONE place to keep them. `automated`: always automated
 * (a bot the rule misses); `human`: never automated (a person the rule flags). Each with a reason.
 */
export const AUTOMATED_ACCOUNT_OVERRIDES: { automated: readonly string[]; human: readonly string[] } = {
  automated: [
    // Mining-game bot: each reply opens with the replier's name, so openings differ (2026-12-20).
    "hivebits",
    // Pastes the same few walls of text under many posts (1,720 replies on 235 posts in a week,
    // 2026-12-20), just above the ratio line because the walls are rotated and edited.
    "kgakakillerg",
  ],
  human: [],
};

// ---------------------------------------------------------------------------------------------
// Automated repliers

/** What the ingest measured about one account's recent replies. */
export interface ReplierEvidence {
  replies: number;
  /** Distinct root posts replied to. */
  roots: number;
  /** Distinct reply openings (`replyFingerprint`). */
  templates: number;
  /** Replies with the most common opening. */
  topTemplateCount: number;
}

/** Whether the evidence shows a templated replier (AUTOMATED_REPLIER), before overrides. */
export function isTemplatedReplier(evidence: ReplierEvidence): boolean {
  const { replies, roots, templates, topTemplateCount } = evidence;
  if (replies < AUTOMATED_REPLIER.minReplies || roots < AUTOMATED_REPLIER.minRoots) return false;
  return (
    templates / replies <= AUTOMATED_REPLIER.maxTemplateRatio ||
    topTemplateCount / replies >= AUTOMATED_REPLIER.minTopTemplateShare
  );
}

export type AutomatedSource = "detected" | "manual";

/** Why an account is automated, or null when it is not: overrides first, then the rule. */
export function automatedSource(account: string, evidence: ReplierEvidence | null): AutomatedSource | null {
  if (AUTOMATED_ACCOUNT_OVERRIDES.human.includes(account)) return null;
  if (AUTOMATED_ACCOUNT_OVERRIDES.automated.includes(account)) return "manual";
  return evidence !== null && isTemplatedReplier(evidence) ? "detected" : null;
}

// ---------------------------------------------------------------------------------------------
// Hot score

export interface HotInputs {
  /** Likes from accounts other than the author (LIKES_SPEC §7). */
  likes: number;
  /** Distinct repliers other than the author and automated accounts. */
  humanRepliers: number;
  /** Of those, how many wrote a substantive reply. Null = not measured yet: all count as engaged. */
  engagedRepliers: number | null;
  /** Replies by human repliers, and how many of them were one-liners. Null = not measured yet. */
  humanReplies: number | null;
  oneLinerReplies: number | null;
  /** `content.series_count` / `template_count`; null = not computed yet (no penalty). */
  seriesCount: number | null;
  templateCount: number | null;
  automatedAuthor: boolean;
  createdAt: Date;
}

export interface HotFlags {
  series: boolean;
  templated: boolean;
  automatedAuthor: boolean;
  chat: boolean;
}

export interface HotBreakdown {
  engagement: number;
  quality: number;
  flags: HotFlags;
  penalty: number;
  freshness: number;
  score: number;
}

const nonNegative = (value: number) => Math.max(0, value);

/** Which penalties apply to a post. */
export function hotFlags(inputs: HotInputs): HotFlags {
  const replies = inputs.humanReplies ?? 0;
  return {
    series: (inputs.seriesCount ?? 0) >= SERIES.minPosts,
    templated: (inputs.templateCount ?? 0) >= TEMPLATE.minPosts,
    automatedAuthor: inputs.automatedAuthor,
    chat:
      replies >= CHAT.minHumanReplies && (inputs.oneLinerReplies ?? 0) / replies >= CHAT.minOneLinerShare,
  };
}

/**
 * The Hot score with its parts. engagement = 3·likes + 3·engaged repliers + 1·one-liner repliers;
 * quality = 1 + ln(1 + engagement): log-scaled, so the hundredth reaction counts less than the
 * first, and 1 for a post nobody has reacted to yet, so new posts still order by age. Then the
 * PENALTY factors that apply, and freshness halving every `halfLifeHours` (HOT_WEIGHTS.halfLifeHours
 * for posts; a feed of faster content, Shorts, passes its own: src/domain/feed/shorts.ts).
 */
export function explainHot(inputs: HotInputs, asOf: Date, halfLifeHours: number = HOT_WEIGHTS.halfLifeHours): HotBreakdown {
  const humans = nonNegative(inputs.humanRepliers);
  const engaged = Math.min(humans, nonNegative(inputs.engagedRepliers ?? humans));
  const engagement =
    HOT_WEIGHTS.like * nonNegative(inputs.likes) +
    HOT_WEIGHTS.engagedReplier * engaged +
    HOT_WEIGHTS.oneLinerReplier * (humans - engaged);
  const quality = 1 + Math.log1p(engagement);
  const flags = hotFlags(inputs);
  const penalty =
    Math.min(flags.series ? PENALTY.series : 1, flags.templated ? PENALTY.templated : 1) *
    (flags.automatedAuthor ? PENALTY.automatedAuthor : 1) *
    (flags.chat ? PENALTY.chat : 1);
  const ageHours = nonNegative((asOf.getTime() - inputs.createdAt.getTime()) / 3_600_000);
  const freshness = 0.5 ** (ageHours / halfLifeHours);
  return { engagement, quality, flags, penalty, freshness, score: quality * penalty * freshness };
}

export const hotScore = (inputs: HotInputs, asOf: Date): number => explainHot(inputs, asOf).score;

export interface Ranked {
  id: number;
  score: number;
}

/** Hot order: highest score first, newer id first on ties. Deterministic for a given `asOf`. */
export function rankHot(candidates: readonly (HotInputs & { id: number })[], asOf: Date): Ranked[] {
  return candidates
    .map((candidate) => ({ id: candidate.id, score: hotScore(candidate, asOf) }))
    .sort(compareRanked);
}

const compareRanked = (a: Ranked, b: Ranked) => b.score - a.score || b.id - a.id;

/** The ranked items after a keyset position (score, id), in order. */
export const rankedAfter = (ranked: readonly Ranked[], after: Ranked | null): Ranked[] =>
  after === null ? [...ranked] : ranked.filter((item) => compareRanked(item, after) > 0);

// ---------------------------------------------------------------------------------------------
// Caps (RECOMMENDER §7)

/** Who a candidate counts against: its author and community (null = in no community, not capped). */
export interface CapKey {
  author: string;
  community: string | null;
}

/**
 * Where a capped feed stands between pages, carried in the cursor: the keyset of the last ranked
 * item consumed (shown or deferred), the ids held back by a cap and not shown yet (best first),
 * and the ids of the last CAPS.window − 1 shown (oldest first), which the caps count against.
 */
export interface CapCursor {
  after: Ranked | null;
  deferred: number[];
  recent: number[];
}

export const START_CAP_CURSOR: CapCursor = { after: null, deferred: [], recent: [] };

export interface CappedItem extends Ranked {
  /** Held back by a cap at least once, so it shows lower than its score. */
  deferred: boolean;
  /** Shown although it breaks a cap: nothing that fits was left, or too many were waiting. */
  forced: boolean;
}

export interface CappedPage {
  items: CappedItem[];
  cursor: CapCursor;
  hasMore: boolean;
}

/**
 * The next `count` items of the capped Hot feed. Greedy: at each slot, the best waiting
 * (deferred) post that fits the caps, else the next ranked post that fits; a ranked post that
 * does not fit waits. When nothing fits (or CAPS.maxDeferred are waiting) the best waiting post
 * is shown anyway, so every candidate is shown exactly once. The whole state is in the cursor,
 * so pages of any size give the same sequence as one long page: no duplicates, no gaps.
 * `keys` gives each candidate's author and community; a cursor id no longer in it is skipped.
 */
export function capPage(
  ranked: readonly Ranked[],
  keys: ReadonlyMap<number, CapKey>,
  cursor: CapCursor,
  count: number,
): CappedPage {
  const scores = new Map(ranked.map((item) => [item.id, item.score]));
  const deferred: Ranked[] = cursor.deferred.flatMap((id) => {
    const score = scores.get(id);
    return score === undefined ? [] : [{ id, score }];
  });
  const recent = cursor.recent.filter((id) => keys.has(id));
  const base = rankedAfter(ranked, cursor.after);
  const wasDeferred = new Set(deferred.map(({ id }) => id));
  let after = cursor.after;
  let next = 0;
  const items: CappedItem[] = [];

  const fits = (id: number) => {
    const key = keys.get(id);
    if (!key) return true;
    let byAuthor = 0;
    let byCommunity = 0;
    for (const other of recent) {
      const otherKey = keys.get(other);
      if (!otherKey) continue;
      if (otherKey.author === key.author) byAuthor += 1;
      if (key.community !== null && otherKey.community === key.community) byCommunity += 1;
    }
    return byAuthor < CAPS.perAuthor && byCommunity < CAPS.perCommunity;
  };
  const show = (item: Ranked, forced: boolean) => {
    items.push({ ...item, deferred: wasDeferred.has(item.id), forced });
    recent.push(item.id);
    if (recent.length > CAPS.window - 1) recent.shift();
  };

  while (items.length < count) {
    const waiting = deferred.findIndex(({ id }) => fits(id));
    if (waiting >= 0) {
      show(deferred.splice(waiting, 1)[0], false);
      continue;
    }
    if (next < base.length && (fits(base[next].id) || deferred.length < CAPS.maxDeferred)) {
      const item = base[next];
      next += 1;
      after = item;
      if (fits(item.id)) {
        show(item, false);
      } else {
        deferred.push(item);
        wasDeferred.add(item.id);
      }
      continue;
    }
    const best = deferred.shift();
    if (!best) break;
    show(best, true);
  }

  return {
    items,
    cursor: { after, deferred: deferred.map(({ id }) => id), recent },
    hasMore: next < base.length || deferred.length > 0,
  };
}
