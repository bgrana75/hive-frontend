import { describe, expect, it } from "vitest";

import { EMPTY_PROFILE, withRelations, type InterestProfile } from "@/domain/interest-profile/interest-profile";

import { CAPS, explainHot, rankHot, type CapKey } from "./feed";
import {
  affinityOf,
  breadthOf,
  confidenceOf,
  cursorState,
  decodeForYouCursor,
  encodeForYouCursor,
  explainForYou,
  FOR_YOU,
  forYouMode,
  forYouPage,
  rankForYou,
  START_FOR_YOU,
  type ForYouCandidate,
  type ForYouCursorState,
  type ForYouViewer,
  type SeenStats,
} from "./for-you";

const asOf = new Date("2026-12-22T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);
const viewer: ForYouViewer = { account: "me", muted: new Set() };

let nextId = 1;
const candidate = (overrides: Partial<ForYouCandidate> = {}): ForYouCandidate => ({
  id: nextId++,
  author: `author${nextId}`,
  community: null,
  tags: [],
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

const profile = (overrides: Partial<InterestProfile> = {}): InterestProfile => ({ ...EMPTY_PROFILE, ...overrides });
const strong = profile({ authors: { alice: 10, bob: 5 }, communities: { "hive-1": 8 }, tags: { photo: 4, food: 2 }, signals: 20, breadth: 6 });
const noSeen = new Map<number, SeenStats>();
const keysOf = (candidates: readonly ForYouCandidate[]) =>
  new Map<number, CapKey>(candidates.map(({ id, author, community }) => [id, { author, community }]));

describe("explainForYou", () => {
  it("is interest × Hot with popularity damped (quality ^ 0.4 at full confidence), matches relative to the strongest affinity", () => {
    const post = candidate({ author: "bob", community: "hive-1", tags: ["food"], humanRepliers: 2, createdAt: hoursAgo(10) });
    const result = explainForYou(post, affinityOf(strong), undefined, viewer, asOf);
    const hot = explainHot(post, asOf);
    expect(result.authorMatch).toBe(0.5);
    expect(result.topicMatch).toBe(1);
    expect(result.interest).toBeCloseTo(1 + FOR_YOU.topicWeight * 1 + FOR_YOU.authorWeight * 0.5, 10);
    expect(result.popularity).toBeCloseTo(hot.quality ** FOR_YOU.popularity.minExponent, 10);
    expect(result.score).toBeCloseTo(result.interest * result.popularity * hot.penalty * hot.freshness, 10);
    expect(result.excluded).toBeNull();
  });

  it("takes the best of the community and the tags as the topic match", () => {
    const affinity = affinityOf(strong);
    expect(explainForYou(candidate({ tags: ["food", "photo"] }), affinity, undefined, viewer, asOf).topicMatch).toBe(1);
    expect(explainForYou(candidate({ tags: ["food"] }), affinity, undefined, viewer, asOf).topicMatch).toBe(0.5);
    expect(explainForYou(candidate({ community: "hive-1", tags: ["food"] }), affinity, undefined, viewer, asOf).topicMatch).toBe(1);
    expect(explainForYou(candidate({ community: "hive-2", tags: ["x"] }), affinity, undefined, viewer, asOf).topicMatch).toBe(0);
  });

  it("bends Hot only partly while the profile is thin: few signals, or signals on too few authors", () => {
    const thin = affinityOf(profile({ authors: { alice: 3 }, signals: 1 }));
    const result = explainForYou(candidate({ author: "alice" }), thin, undefined, viewer, asOf);
    expect(thin.confidence).toBeCloseTo(1 / FOR_YOU.fullConfidenceSignals, 10);
    expect(result.interest).toBeCloseTo(1 + thin.confidence * FOR_YOU.authorWeight, 10);
  });
});

describe("confidenceOf (FOR_YOU.fullConfidenceSignals, FOR_YOU.fullConfidenceBreadth)", () => {
  const authors = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`a${index}`, 3]));

  it("needs about fifteen signals AND four distinct authors or joined communities for a fully personal feed", () => {
    expect(FOR_YOU.fullConfidenceSignals).toBe(15);
    expect(FOR_YOU.fullConfidenceBreadth).toBe(4);
    expect(confidenceOf(profile({ authors: authors(4), signals: 15 }))).toBe(1);
    expect(confidenceOf(profile({ authors: authors(8), signals: 40 }))).toBe(1);
  });

  it("five likes on one author: a quarter (it was fully personal); fifteen on one author: still a quarter", () => {
    expect(confidenceOf(profile({ authors: authors(1), signals: 5 }))).toBeCloseTo(0.25, 10);
    expect(confidenceOf(profile({ authors: authors(1), signals: 15 }))).toBeCloseTo(0.25, 10);
  });

  it("grows linearly with whichever is shorter", () => {
    expect(confidenceOf(profile({ authors: authors(4), signals: 6 }))).toBeCloseTo(6 / 15, 10);
    expect(confidenceOf(profile({ authors: authors(3), signals: 30 }))).toBeCloseTo(3 / 4, 10);
    expect(confidenceOf(EMPTY_PROFILE)).toBe(0);
  });

  it("counts joined communities and follows as breadth (withRelations), and a stored row's authors without it", () => {
    const joinsOnly = withRelations(EMPTY_PROFILE, { following: [], joined: ["hive-1", "hive-2", "hive-3"] });
    expect(breadthOf(joinsOnly)).toBe(3);
    expect(confidenceOf(joinsOnly)).toBeCloseTo(3 / 15, 10);
    const followed = withRelations(profile({ authors: { alice: 3 }, signals: 12 }), { following: ["alice", "bob", "carol"], joined: ["hive-1"] });
    expect(breadthOf(followed)).toBe(4);
    expect(confidenceOf(followed)).toBe(1);
    expect(breadthOf(profile({ authors: authors(2) }))).toBe(2);
  });

  it("is exactly Hot for an empty profile", () => {
    const post = candidate({ humanRepliers: 3, createdAt: hoursAgo(20) });
    const result = explainForYou(post, affinityOf(EMPTY_PROFILE), undefined, viewer, asOf);
    expect(result.score).toBe(explainHot(post, asOf).score);
  });

  it("demotes a post each time it was shown and not opened, and drops it after three", () => {
    const post = candidate();
    const affinity = affinityOf(strong);
    expect(explainForYou(post, affinity, { impressions: 1, opened: false }, viewer, asOf).seenFactor).toBe(FOR_YOU.seen.demotion);
    expect(explainForYou(post, affinity, { impressions: 2, opened: false }, viewer, asOf).seenFactor).toBeCloseTo(FOR_YOU.seen.demotion ** 2, 10);
    expect(explainForYou(post, affinity, { impressions: 3, opened: false }, viewer, asOf).excluded).toBe("shown-too-often");
  });

  it("leaves out posts the viewer opened, their own posts and muted authors", () => {
    const affinity = affinityOf(strong);
    expect(explainForYou(candidate(), affinity, { impressions: 1, opened: true }, viewer, asOf).excluded).toBe("opened");
    expect(explainForYou(candidate({ author: "me" }), affinity, undefined, viewer, asOf).excluded).toBe("own");
    const muting = { account: "me", muted: new Set(["troll"]) };
    expect(explainForYou(candidate({ author: "troll" }), affinity, undefined, muting, asOf).excluded).toBe("muted");
  });

  it("marks well-received posts that match nothing as explorable, and only those", () => {
    const affinity = affinityOf(strong);
    const busy = { humanRepliers: 3, engagedRepliers: 3 };
    expect(explainForYou(candidate(busy), affinity, undefined, viewer, asOf).explorable).toBe(true);
    expect(explainForYou(candidate({ ...busy, author: "alice" }), affinity, undefined, viewer, asOf).explorable).toBe(false);
    expect(explainForYou(candidate({ humanRepliers: 1 }), affinity, undefined, viewer, asOf).explorable).toBe(false);
  });

  it("never reads payout or votes: the inputs have none, and votes cannot change the score", () => {
    const post = candidate({ humanRepliers: 1 });
    const withPayout = { ...post, pendingPayoutHbd: BigInt(1_000_000), votes: 999 } as ForYouCandidate;
    expect(explainForYou(withPayout, affinityOf(strong), undefined, viewer, asOf).score).toBe(
      explainForYou(post, affinityOf(strong), undefined, viewer, asOf).score,
    );
  });
});

describe("rankForYou", () => {
  it("orders by score, newer id first on ties, without excluded posts; empty profile = Hot order", () => {
    const candidates = [candidate({ createdAt: hoursAgo(5) }), candidate({ createdAt: hoursAgo(1) }), candidate({ author: "me" })];
    const { ranked } = rankForYou(candidates, affinityOf(EMPTY_PROFILE), noSeen, viewer, asOf);
    const hot = rankHot(candidates.slice(0, 2), asOf);
    expect(ranked.map(({ id }) => id)).toEqual(hot.map(({ id }) => id));
  });

  it("puts a matching post above a fresher one that matches nothing", () => {
    const fresh = candidate({ createdAt: hoursAgo(0) });
    const liked = candidate({ author: "alice", createdAt: hoursAgo(20) });
    const { ranked } = rankForYou([fresh, liked], affinityOf(strong), noSeen, viewer, asOf);
    expect(ranked[0].id).toBe(liked.id);
  });
});

/** Runs the pager page by page until the end, returning every id in order. */
function scroll(candidates: ForYouCandidate[], prof: InterestProfile, pageSize: number) {
  const ranking = rankForYou(candidates, affinityOf(prof), noSeen, viewer, asOf);
  const keys = keysOf(candidates);
  let cursor: ForYouCursorState = START_FOR_YOU;
  const ids: number[] = [];
  const exploration: number[] = [];
  for (let guard = 0; guard < 500; guard += 1) {
    const page = forYouPage(ranking, keys, cursor, pageSize);
    page.items.forEach((item) => {
      ids.push(item.id);
      if (item.exploration) exploration.push(ids.length - 1);
    });
    if (!page.hasMore) break;
    cursor = page.cursor;
  }
  return { ids, exploration };
}

/**
 * A pool: matching posts by different authors (fresh, so they all rank above the rest), and
 * well-received older posts that match nothing (each in its own community, so no cap interferes).
 */
function pool() {
  const matching = Array.from({ length: 20 }, (_, index) => candidate({ author: `m${index}`, tags: ["photo"], createdAt: hoursAgo(index) }));
  const outside = Array.from({ length: 10 }, (_, index) =>
    candidate({ author: `o${index}`, community: `hive-${100 + index}`, humanRepliers: 4, engagedRepliers: 4, createdAt: hoursAgo(70 + index) }),
  );
  return { matching, outside, all: [...matching, ...outside] };
}

describe("forYouPage", () => {
  it("fills one slot in eight with the best post outside the profile", () => {
    const { outside, all } = pool();
    const { ids, exploration } = scroll(all, strong, 50);
    const outsideIds = new Set(outside.map(({ id }) => id));
    // Without exploration the first 20 would all be matching posts.
    expect(rankForYou(all, affinityOf(strong), noSeen, viewer, asOf).ranked.slice(0, 20).every(({ id }) => !outsideIds.has(id))).toBe(true);
    expect(exploration).toEqual([7, 15]);
    for (const slot of exploration) expect(outsideIds.has(ids[slot])).toBe(true);
    expect(ids.slice(0, 22).filter((id) => outsideIds.has(id))).toHaveLength(2);
    // The best of them (newest) comes first.
    expect(ids[FOR_YOU.exploration.every - 1]).toBe(outside[0].id);
  });

  it("shows every candidate exactly once, and pages of any size give the same sequence", () => {
    const { all } = pool();
    const long = scroll(all, strong, 100).ids;
    expect(new Set(long).size).toBe(all.length);
    expect(long).toHaveLength(all.length);
    for (const size of [1, 3, 7, 20]) expect(scroll(all, strong, size).ids).toEqual(long);
  });

  it("applies the public caps: at most two per author in any twenty", () => {
    const sameAuthor = Array.from({ length: 6 }, (_, index) => candidate({ author: "alice", createdAt: hoursAgo(index) }));
    const others = Array.from({ length: 30 }, (_, index) => candidate({ author: `x${index}`, createdAt: hoursAgo(10 + index) }));
    const all = [...sameAuthor, ...others];
    const { ids } = scroll(all, strong, 20);
    const authorOf = new Map(all.map(({ id, author }) => [id, author]));
    const window = ids.slice(0, CAPS.window).filter((id) => authorOf.get(id) === "alice");
    expect(window.length).toBeLessThanOrEqual(CAPS.perAuthor);
    expect(new Set(ids).size).toBe(all.length);
  });

  it("does not repeat posts when the profile changes between pages (keysets, not offsets)", () => {
    const { all } = pool();
    const keys = keysOf(all);
    const first = forYouPage(rankForYou(all, affinityOf(strong), noSeen, viewer, asOf), keys, START_FOR_YOU, 10);
    const changed = profile({ ...strong, authors: { ...strong.authors, o3: 50 } });
    const second = forYouPage(rankForYou(all, affinityOf(changed), noSeen, viewer, asOf), keys, first.cursor, 10);
    const shown = [...first.items, ...second.items].map(({ id }) => id);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("is Hot with exploration for a profile without signals", () => {
    const { all } = pool();
    const { ids } = scroll(all, EMPTY_PROFILE, 100);
    expect(new Set(ids).size).toBe(all.length);
  });
});

describe("the For-you cursor and mode", () => {
  it("round-trips, and anything malformed is the first page", () => {
    const { all } = pool();
    const page = forYouPage(rankForYou(all, affinityOf(strong), noSeen, viewer, asOf), keysOf(all), START_FOR_YOU, 20);
    const encoded = encodeForYouCursor(asOf, page.cursor);
    const decoded = decodeForYouCursor(encoded);
    expect(decoded?.asOf).toBe(asOf.toISOString());
    expect(decoded && cursorState(decoded)).toEqual(page.cursor);
    expect(encoded.length).toBeLessThan(2_048);
    expect(decodeForYouCursor("not-a-cursor")).toBeNull();
    expect(decodeForYouCursor(null)).toBeNull();
  });

  it("is off when the user said so, cold without signals, personal otherwise", () => {
    expect(forYouMode(false, strong)).toBe("off");
    expect(forYouMode(true, EMPTY_PROFILE)).toBe("cold");
    expect(forYouMode(true, strong)).toBe("personal");
  });
});
