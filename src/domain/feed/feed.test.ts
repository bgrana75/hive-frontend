import { describe, expect, it } from "vitest";

import {
  AUTOMATED_ACCOUNT_OVERRIDES,
  COUNTED_READER,
  isCountedReader,
  automatedSource,
  CAPS,
  capPage,
  explainHot,
  hotScore,
  isTemplatedReplier,
  PENALTY,
  rankedAfter,
  rankHot,
  START_CAP_CURSOR,
  type CapCursor,
  type CapKey,
  type CappedItem,
  type HotInputs,
  type Ranked,
} from "./feed";

const asOf = new Date("2026-12-19T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);

const post = (overrides: Partial<HotInputs> = {}): HotInputs => ({
  likes: 0,
  humanRepliers: 0,
  engagedRepliers: null,
  humanReplies: null,
  oneLinerReplies: null,
  seriesCount: null,
  templateCount: null,
  automatedAuthor: false,
  createdAt: asOf,
  ...overrides,
});

describe("hotScore", () => {
  it("is 1 for a brand-new post nobody reacted to", () => {
    expect(hotScore(post(), asOf)).toBe(1);
  });

  it("halves every 36 hours", () => {
    const fresh = hotScore(post({ likes: 2, humanRepliers: 1 }), asOf);
    const older = hotScore(post({ likes: 2, humanRepliers: 1, createdAt: hoursAgo(36) }), asOf);
    expect(older).toBeCloseTo(fresh / 2, 10);
  });

  it("grows with likes and repliers, log-scaled", () => {
    const score = (likes: number, humanRepliers: number) => hotScore(post({ likes, humanRepliers }), asOf);
    expect(score(1, 0)).toBeGreaterThan(score(0, 0));
    expect(score(0, 1)).toBe(score(1, 0));
    expect(score(10, 0) - score(9, 0)).toBeLessThan(score(1, 0) - score(0, 0));
  });

  it("weighs a replier who only wrote one-liners a third of an engaged one", () => {
    const allEngaged = explainHot(post({ humanRepliers: 6, engagedRepliers: 6 }), asOf);
    const oneLiners = explainHot(post({ humanRepliers: 6, engagedRepliers: 0 }), asOf);
    expect(allEngaged.engagement).toBe(18);
    expect(oneLiners.engagement).toBe(6);
  });

  it("counts every replier as engaged while replies are not measured (null)", () => {
    expect(hotScore(post({ humanRepliers: 4, engagedRepliers: null }), asOf)).toBe(
      hotScore(post({ humanRepliers: 4, engagedRepliers: 4 }), asOf),
    );
  });

  it("ignores negative inputs and future dates", () => {
    expect(hotScore(post({ likes: -5, humanRepliers: -1, createdAt: new Date(asOf.getTime() + 60_000) }), asOf)).toBe(1);
  });

  it("lets a discussed post outrank a newer silent one for a while", () => {
    expect(hotScore(post({ humanRepliers: 6, createdAt: hoursAgo(24) }), asOf)).toBeGreaterThan(
      hotScore(post({ createdAt: hoursAgo(1) }), asOf),
    );
  });
});

describe("penalties", () => {
  it("apply nothing while the facts are unknown", () => {
    const { flags, penalty } = explainHot(post({ humanRepliers: 3 }), asOf);
    expect(flags).toEqual({ series: false, templated: false, automatedAuthor: false, chat: false });
    expect(penalty).toBe(1);
  });

  it("flag a series from the third post with the same title in the window", () => {
    expect(explainHot(post({ seriesCount: 2 }), asOf).flags.series).toBe(false);
    expect(explainHot(post({ seriesCount: 3 }), asOf).flags.series).toBe(true);
  });

  it("flag a template from the second post with the same body", () => {
    expect(explainHot(post({ templateCount: 1 }), asOf).flags.templated).toBe(false);
    expect(explainHot(post({ templateCount: 2 }), asOf).flags.templated).toBe(true);
  });

  it("flag a chat room: a busy thread of mostly one-liners", () => {
    const chat = (humanReplies: number, oneLinerReplies: number) =>
      explainHot(post({ humanRepliers: 10, humanReplies, oneLinerReplies }), asOf).flags.chat;
    expect(chat(700, 500)).toBe(true);
    expect(chat(700, 300)).toBe(false);
    expect(chat(20, 20)).toBe(false);
  });

  it("multiply, with series and templated counted once", () => {
    const all = explainHot(
      post({ seriesCount: 7, templateCount: 3, automatedAuthor: true, humanReplies: 100, oneLinerReplies: 90 }),
      asOf,
    );
    expect(all.penalty).toBeCloseTo(
      Math.min(PENALTY.series, PENALTY.templated) * PENALTY.automatedAuthor * PENALTY.chat,
      10,
    );
    expect(all.score).toBeCloseTo(all.quality * all.penalty * all.freshness, 10);
  });

  it("put a daily chat thread with many one-liners below a fresh post many people discussed", () => {
    // Shapes measured on 2026-12-20: the daily Campfire (64 repliers, 739 replies, median 3 words)
    // against a post 10 people replied to properly.
    const campfire = hotScore(
      post({ humanRepliers: 64, engagedRepliers: 58, humanReplies: 739, oneLinerReplies: 520, seriesCount: 7, createdAt: hoursAgo(16) }),
      asOf,
    );
    const discussed = hotScore(post({ humanRepliers: 10, engagedRepliers: 10, createdAt: hoursAgo(5) }), asOf);
    expect(discussed).toBeGreaterThan(campfire);
  });
});

describe("rankHot and rankedAfter", () => {
  const candidates = [
    { id: 1, ...post({ createdAt: hoursAgo(2) }) },
    { id: 2, ...post({ humanRepliers: 5, createdAt: hoursAgo(10) }) },
    { id: 3, ...post({ createdAt: hoursAgo(2) }) },
    { id: 4, ...post({ createdAt: hoursAgo(100) }) },
  ];

  it("orders by score, newer id first on ties", () => {
    expect(rankHot(candidates, asOf).map(({ id }) => id)).toEqual([2, 3, 1, 4]);
  });

  it("continues after a keyset position", () => {
    const ranked = rankHot(candidates, asOf);
    expect(rankedAfter(ranked, ranked[1]).map(({ id }) => id)).toEqual([1, 4]);
    expect(rankedAfter(ranked, null)).toEqual(ranked);
  });
});

describe("automated repliers", () => {
  const evidence = { replies: 200, roots: 150, templates: 4, topTemplateCount: 120 };

  it("flags many replies on many posts with few distinct openings", () => {
    expect(isTemplatedReplier(evidence)).toBe(true);
    expect(isTemplatedReplier({ ...evidence, templates: 30 })).toBe(true); // ratio 0.15
    expect(isTemplatedReplier({ ...evidence, templates: 31, topTemplateCount: 50 })).toBe(false);
  });

  it("flags one opening dominating even with varied others", () => {
    expect(isTemplatedReplier({ replies: 100, roots: 90, templates: 21, topTemplateCount: 80 })).toBe(true);
    expect(isTemplatedReplier({ replies: 100, roots: 90, templates: 21, topTemplateCount: 79 })).toBe(false);
  });

  it("needs volume and spread: a chatty person in a few threads is not a bot", () => {
    expect(isTemplatedReplier({ ...evidence, replies: 19, templates: 1, topTemplateCount: 19 })).toBe(false);
    expect(isTemplatedReplier({ ...evidence, roots: 4 })).toBe(false);
    // bitandi, 2026-12-20: 838 replies on 29 posts, 252 openings (top 25%): a person.
    expect(isTemplatedReplier({ replies: 838, roots: 29, templates: 252, topTemplateCount: 210 })).toBe(false);
  });

  it("applies the manual overrides first", () => {
    const [manual] = AUTOMATED_ACCOUNT_OVERRIDES.automated;
    expect(automatedSource(manual, null)).toBe("manual");
    expect(automatedSource("someone", evidence)).toBe("detected");
    expect(automatedSource("someone", null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Caps

/** A small deterministic PRNG, so property runs are reproducible. */
function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

function dataset(seed: number, size: number, authors: number, communities: number) {
  const random = prng(seed);
  const keys = new Map<number, CapKey>();
  const ranked: Ranked[] = [];
  for (let id = 1; id <= size; id += 1) {
    // Skewed, so some authors and communities dominate the top like on Hive.
    const author = `a${Math.floor(random() ** 2 * authors)}`;
    const community = random() < 0.15 ? null : `c${Math.floor(random() ** 2 * communities)}`;
    keys.set(id, { author, community });
    ranked.push({ id, score: Math.round(random() * 1000) / 100 });
  }
  ranked.sort((a, b) => b.score - a.score || b.id - a.id);
  return { keys, ranked };
}

function scroll(ranked: Ranked[], keys: Map<number, CapKey>, pageSizes: () => number) {
  const items: CappedItem[] = [];
  let cursor: CapCursor = START_CAP_CURSOR;
  for (let guard = 0; guard < 10_000; guard += 1) {
    const page = capPage(ranked, keys, cursor, pageSizes());
    items.push(...page.items);
    if (!page.hasMore) return items;
    cursor = page.cursor;
  }
  throw new Error("did not finish");
}

/** Indexes of items that break a cap within the CAPS.window ending at them. */
function violations(items: readonly CappedItem[], keys: Map<number, CapKey>) {
  const broken: number[] = [];
  items.forEach((item, index) => {
    const window = items.slice(Math.max(0, index - CAPS.window + 1), index + 1).map(({ id }) => keys.get(id));
    const key = keys.get(item.id);
    if (!key) return;
    const byAuthor = window.filter((other) => other?.author === key.author).length;
    const byCommunity = key.community === null ? 0 : window.filter((other) => other?.community === key.community).length;
    if (byAuthor > CAPS.perAuthor || byCommunity > CAPS.perCommunity) broken.push(index);
  });
  return broken;
}

describe("capPage", () => {
  it("holds a dominating author back and shows the next best instead", () => {
    const keys = new Map<number, CapKey>([
      [1, { author: "x", community: null }],
      [2, { author: "x", community: null }],
      [3, { author: "x", community: null }],
      [4, { author: "y", community: null }],
    ]);
    const ranked = [1, 2, 3, 4].map((id) => ({ id, score: 10 - id }));
    const page = capPage(ranked, keys, START_CAP_CURSOR, 4);
    expect(page.items.map(({ id }) => id)).toEqual([1, 2, 4, 3]);
    expect(page.items.map(({ deferred, forced }) => [deferred, forced])).toEqual([
      [false, false],
      [false, false],
      [false, false],
      [true, true],
    ]);
    expect(page.hasMore).toBe(false);
  });

  it("caps communities at three in a window", () => {
    const keys = new Map<number, CapKey>(
      Array.from({ length: 6 }, (_, i) => [i + 1, { author: `a${i}`, community: i < 4 ? "big" : "small" }] as const),
    );
    const ranked = [1, 2, 3, 4, 5, 6].map((id) => ({ id, score: 10 - id }));
    expect(capPage(ranked, keys, START_CAP_CURSOR, 6).items.map(({ id }) => id)).toEqual([1, 2, 3, 5, 6, 4]);
  });

  it("skips cursor ids no longer among the candidates", () => {
    const keys = new Map<number, CapKey>([[2, { author: "y", community: null }]]);
    const ranked = [{ id: 2, score: 1 }];
    const page = capPage(ranked, keys, { after: { id: 9, score: 5 }, deferred: [7], recent: [8] }, 5);
    expect(page.items.map(({ id }) => id)).toEqual([2]);
  });

  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`property (seed ${seed}): every candidate once, the same order for any page sizes, caps hold unless forced`, () => {
      const { keys, ranked } = dataset(seed, 400, 40 + seed * 10, 12 + seed);
      const random = prng(seed * 7);
      const oneLongPage = scroll(ranked, keys, () => 10_000);
      const paged = scroll(ranked, keys, () => 1 + Math.floor(random() * 30));
      const ids = paged.map(({ id }) => id);

      expect(new Set(ids).size).toBe(ids.length); // no duplicates
      expect([...ids].sort((a, b) => a - b)).toEqual(ranked.map(({ id }) => id).sort((a, b) => a - b)); // no gaps
      expect(paged).toEqual(oneLongPage); // page boundaries change nothing

      const forced = new Set(paged.flatMap(({ forced: isForced }, index) => (isForced ? [index] : [])));
      for (const index of violations(paged, keys)) expect(forced.has(index)).toBe(true);
      // With enough variety, the top of the feed needs no forcing at all.
      expect(paged.slice(0, 100).some(({ forced: isForced }) => isForced)).toBe(false);
    });
  }

  it("keeps the cursor bounded when one author floods the candidates", () => {
    const keys = new Map<number, CapKey>();
    const ranked: Ranked[] = [];
    for (let id = 1; id <= 500; id += 1) {
      keys.set(id, { author: id % 50 === 0 ? `other${id}` : "flood", community: null });
      ranked.push({ id, score: 1000 - id });
    }
    let cursor: CapCursor = START_CAP_CURSOR;
    const seen: number[] = [];
    for (;;) {
      const page = capPage(ranked, keys, cursor, 20);
      seen.push(...page.items.map(({ id }) => id));
      expect(page.cursor.deferred.length).toBeLessThanOrEqual(CAPS.maxDeferred);
      expect(page.cursor.recent.length).toBeLessThanOrEqual(CAPS.window - 1);
      if (!page.hasMore) break;
      cursor = page.cursor;
    }
    expect(new Set(seen).size).toBe(500);
  });
});

describe("counted readers (COUNTED_READER)", () => {
  const at = new Date("2027-01-10T00:00:00Z");
  const daysBefore = (days: number) => new Date(at.getTime() - days * 86_400_000);
  const reader = { createdAt: daysBefore(30), reputation: 40, automated: false };

  it("counts an account at least a week old, at or above the reputation floor, not automated", () => {
    expect(isCountedReader(reader, at)).toBe(true);
    expect(isCountedReader({ ...reader, createdAt: daysBefore(COUNTED_READER.minAccountAgeDays) }, at)).toBe(true);
  });

  it("does not count an account younger than a week when it acted, nor one whose age is unknown", () => {
    expect(isCountedReader({ ...reader, createdAt: daysBefore(COUNTED_READER.minAccountAgeDays - 0.01) }, at)).toBe(false);
    expect(isCountedReader({ ...reader, createdAt: null }, at)).toBe(false);
  });

  it("does not count a flagged or automated account; a reputation not read yet, or a new account's 25, passes", () => {
    expect(isCountedReader({ ...reader, reputation: 24 }, at)).toBe(false);
    expect(isCountedReader({ ...reader, automated: true }, at)).toBe(false);
    expect(isCountedReader({ ...reader, reputation: null }, at)).toBe(true);
    expect(isCountedReader({ ...reader, reputation: 25 }, at)).toBe(true);
  });
});
