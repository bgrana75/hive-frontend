import { describe, expect, it } from "vitest";

import { buildInterestProfile, EMPTY_PROFILE, RESPONSE, type InterestProfile } from "@/domain/interest-profile/interest-profile";

import { CAPS, CONTENT_FLOOR, explainHot, type CapKey } from "./feed";
import {
  affinityOf,
  decodeForYouCursor,
  encodeForYouCursor,
  explainAll,
  explainForYou,
  FOR_YOU,
  forYouPage,
  rankForYou,
  slotAt,
  START_FOR_YOU,
  type ForYouCandidate,
  type ForYouCursorState,
  type ForYouViewer,
  type SeenStats,
} from "./for-you";

/** For you's discovery path: candidates from everything, terms, followed slots, the quality floor and fade. */

const asOf = new Date("2026-12-25T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);
const daysAgo = (days: number) => new Date(asOf.getTime() - days * 86_400_000);
const noSeen = new Map<number, SeenStats>();

let nextId = 1;
/** A quiet, substantive post by an established author: the kind discovery is for. */
const post = (overrides: Partial<ForYouCandidate> = {}): ForYouCandidate => {
  const id = nextId++;
  return {
    id,
    author: `author${id}`,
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
    createdAt: hoursAgo(2),
    wordCount: 400,
    imageCount: 1,
    authorReputation: 45,
    authorCreatedAt: daysAgo(900),
    terms: [],
    readers: 0,
    opens: 0,
    completionSum: 0,
    ...overrides,
  };
};
const popular = (overrides: Partial<ForYouCandidate> = {}) => post({ likes: 20, humanRepliers: 10, engagedRepliers: 10, ...overrides });

const reader: InterestProfile = {
  ...EMPTY_PROFILE,
  authors: { fav: 10 },
  communities: { "hive-travel": 10 },
  tags: { travel: 10, photo: 5 },
  terms: { japan: 10, kyoto: 6, linux: 8 },
  signals: 20,
  // A broad reader (full confidence needs breadth too, FOR_YOU.fullConfidenceBreadth); only a few keys are spelled out.
  breadth: 6,
};
const viewer: ForYouViewer = { account: "me", muted: new Set(), followed: new Set(["friend"]) };
const keysOf = (candidates: readonly ForYouCandidate[]) =>
  new Map<number, CapKey>(candidates.map(({ id, author, community }) => [id, { author, community }]));

function scroll(candidates: ForYouCandidate[], profile: InterestProfile, pageSize: number, who: ForYouViewer = viewer) {
  const ranking = rankForYou(candidates, affinityOf(profile), noSeen, who, asOf);
  const keys = keysOf(candidates);
  let cursor: ForYouCursorState = START_FOR_YOU;
  const items: { id: number; slot: string | null }[] = [];
  let longest = 0;
  for (let guard = 0; guard < 500; guard += 1) {
    const page = forYouPage(ranking, keys, cursor, pageSize);
    items.push(...page.items.map(({ id, slot }) => ({ id, slot })));
    if (!page.hasMore) break;
    cursor = page.cursor;
    longest = Math.max(longest, encodeForYouCursor(asOf, cursor).length);
  }
  return { ids: items.map(({ id }) => id), items, longest };
}

describe("scoring: a strongly matching quiet post beats a weakly matching popular one", () => {
  it("damps popularity for a full profile, and is exactly Hot for an empty one", () => {
    const quiet = post({ tags: ["travel"], terms: ["japan", "kyoto"] });
    const loud = popular({ tags: ["photo"] });
    const affinity = affinityOf(reader);
    const quietScore = explainForYou(quiet, affinity, undefined, viewer, asOf).score;
    const loudScore = explainForYou(loud, affinity, undefined, viewer, asOf).score;
    expect(quietScore).toBeGreaterThan(loudScore);
    // Cold: Hot exactly, the popular post first.
    const cold = affinityOf(EMPTY_PROFILE);
    expect(explainForYou(loud, cold, undefined, viewer, asOf).score).toBe(explainHot(loud, asOf).score);
    expect(explainForYou(quiet, cold, undefined, viewer, asOf).score).toBe(explainHot(quiet, asOf).score);
  });

  it("matches terms against the profile: ratios summed, capped at a full match", () => {
    const affinity = affinityOf(reader);
    const one = explainForYou(post({ terms: ["kyoto", "ramen"] }), affinity, undefined, viewer, asOf);
    expect(one.matchedTerms).toEqual(["kyoto"]);
    expect(one.termMatch).toBeCloseTo(0.6 / FOR_YOU.terms.fullMatch, 10);
    const two = explainForYou(post({ terms: ["japan", "kyoto", "linux"] }), affinity, undefined, viewer, asOf);
    expect(two.termMatch).toBe(1);
    expect(two.source).toBe("discovery");
    expect(two.interest).toBeCloseTo(1 + FOR_YOU.termWeight, 10);
    const none = explainForYou(post({ terms: ["ramen"] }), affinity, undefined, viewer, asOf);
    expect(none.termMatch).toBe(0);
  });

  it("adds the follow weight for a followed author and labels the source", () => {
    const affinity = affinityOf(reader);
    const followed = explainForYou(post({ author: "friend" }), affinity, undefined, viewer, asOf);
    expect(followed.followed).toBe(true);
    expect(followed.source).toBe("followed");
    expect(followed.interest).toBeCloseTo(1 + FOR_YOU.followWeight, 10);
  });

  it("never reads payout or votes", () => {
    const base = post({ tags: ["travel"] });
    const withPayout = { ...base, pendingPayoutHbd: BigInt(9_999_999), netVotes: 500 } as ForYouCandidate;
    const affinity = affinityOf(reader);
    expect(explainForYou(withPayout, affinity, undefined, viewer, asOf).score).toBe(explainForYou(base, affinity, undefined, viewer, asOf).score);
  });
});

describe("discovery: first impressions for quiet on-profile posts, within a budget", () => {
  const affinity = affinityOf(reader);
  const explain = (overrides: Partial<ForYouCandidate>) => explainForYou(post({ tags: ["travel"], ...overrides }), affinity, undefined, viewer, asOf);

  it("boosts a quiet, substantive, on-profile post, less as more readers are shown it, and not past the budget", () => {
    const fresh = explain({});
    expect(fresh.discoverable).toBe(true);
    expect(fresh.discovery).toBeCloseTo(1 + FOR_YOU.discovery.boost, 10);
    expect(explain({ readers: 15 }).discovery).toBeCloseTo(1 + FOR_YOU.discovery.boost * 0.5, 10);
    expect(explain({ readers: FOR_YOU.discovery.readerBudget }).discoverable).toBe(false);
  });

  it("gives new (or unknown-age) accounts a smaller budget, but a chance", () => {
    expect(explain({ authorCreatedAt: daysAgo(3) }).discovery).toBeCloseTo(1 + FOR_YOU.discovery.boost, 10);
    expect(explain({ authorCreatedAt: daysAgo(3), readers: FOR_YOU.discovery.newAuthorBudget }).discoverable).toBe(false);
    expect(explain({ authorCreatedAt: null, readers: FOR_YOU.discovery.newAuthorBudget }).discoverable).toBe(false);
    expect(explain({ authorCreatedAt: daysAgo(3), authorReputation: 25 }).discoverable).toBe(true);
  });

  it("asks for the quality floor: substance, no penalty, reputation known and not below 25, not already well received", () => {
    expect(explain({ wordCount: 5, imageCount: 0 }).discoverable).toBe(false);
    expect(explain({ wordCount: 30, imageCount: 0 }).discoverable).toBe(false);
    expect(explain({ wordCount: 30, imageCount: 3 }).discoverable).toBe(true);
    expect(explain({ automatedAuthor: true }).discoverable).toBe(false);
    expect(explain({ seriesCount: 5 }).discoverable).toBe(false);
    expect(explain({ authorReputation: null }).discoverable).toBe(false);
    expect(explain({ likes: 3 }).discoverable).toBe(false);
    expect(explain({ tags: [], community: "hive-other" }).discoverable).toBe(false);
  });

  it("leaves out authors under the reputation floor, unless followed (a spam exclusion, not a ranking term)", () => {
    expect(explain({ authorReputation: CONTENT_FLOOR.minReputation - 1 }).excluded).toBe("below-reputation-floor");
    expect(explain({ author: "friend", authorReputation: 10 }).excluded).toBeNull();
    // Above the floor, reputation changes nothing.
    expect(explain({ authorReputation: 70 }).score).toBe(explain({ authorReputation: 26 }).score);
  });

  it("gives an author the boost for one post a day only, their best", () => {
    const farm = [post({ author: "farm", tags: ["travel"], terms: ["japan"] }), post({ author: "farm", tags: ["travel"] }), post({ author: "farm", tags: ["travel"], createdAt: hoursAgo(30) })];
    const all = explainAll(farm, affinity, noSeen, viewer, asOf);
    const boosted = farm.filter(({ id }) => all.get(id)?.discoverable).map(({ id }) => id);
    expect(boosted).toEqual([farm[0].id, farm[2].id]);
    expect(all.get(farm[1].id)?.discovery).toBe(1);
  });

  it("takes read quality into account once readers respond, smoothed toward the site average", () => {
    const loved = post({ id: 9001, tags: ["travel"], readers: 40, opens: 30, completionSum: 25 });
    const ignored = post({ id: 9002, tags: ["travel"], readers: 40, opens: 1, completionSum: 0.1 });
    const baseline = post({ id: 9003, tags: ["travel"], readers: 400, opens: 80, completionSum: 40 });
    const all = explainAll([loved, ignored, baseline], affinity, noSeen, viewer, asOf);
    expect(all.get(loved.id)?.readQuality).toBeGreaterThan(1);
    expect(all.get(ignored.id)?.readQuality).toBeLessThan(1);
    expect(all.get(loved.id)?.score).toBeGreaterThan(all.get(ignored.id)?.score ?? Infinity);
  });
});

describe("the per-author response measure in the feed", () => {
  it("fades an author the reader keeps ignoring, mildly for a followed one", () => {
    const evidence = Array.from({ length: 30 }, () => ({
      kind: "reading" as const,
      author: "ignored",
      community: null,
      tags: [],
      at: asOf,
      impressions: 1,
      opened: false,
      dwellMs: 0,
      wordCount: 300,
      imageCount: 0,
    }));
    const built = buildInterestProfile("me", [...evidence, ...evidence.map((item) => ({ ...item, author: "friend" }))], asOf);
    const profile = { ...reader, fatigue: built.fatigue };
    const affinity = affinityOf(profile);
    const faded = explainForYou(post({ author: "ignored", tags: ["travel"] }), affinity, undefined, viewer, asOf);
    const fresh = explainForYou(post({ tags: ["travel"] }), affinity, undefined, viewer, asOf);
    expect(faded.authorFade).toBeLessThan(0.2);
    expect(faded.score).toBeLessThan(fresh.score * 0.2);
    expect(explainForYou(post({ author: "friend" }), affinity, undefined, viewer, asOf).authorFade).toBe(RESPONSE.followedFloor);
  });

  it("lifts an author the reader responds to, bounded by the per-author cap", () => {
    const favs = Array.from({ length: 8 }, (_, index) => post({ author: "fav", createdAt: hoursAgo(index) }));
    const others = Array.from({ length: 40 }, (_, index) => post({ author: `o${index}`, likes: 2, humanRepliers: 2, engagedRepliers: 2, createdAt: hoursAgo(index) }));
    const { ids } = scroll([...favs, ...others], reader, 20);
    const favIds = new Set(favs.map(({ id }) => id));
    const firstScreen = ids.slice(0, 10).filter((id) => favIds.has(id));
    expect(firstScreen.length).toBeGreaterThan(0);
    expect(ids.slice(0, CAPS.window).filter((id) => favIds.has(id)).length).toBeLessThanOrEqual(CAPS.perAuthor);
  });
});

describe("the pager's pick slots", () => {
  it("places slots without collisions: followed 1 in 4, discovery and exploration 1 in 8 each", () => {
    const kinds = Array.from({ length: 16 }, (_, position) => slotAt(position));
    expect(kinds).toEqual([null, "followed", null, "discovery", null, "followed", null, "exploration", null, "followed", null, "discovery", null, "followed", null, "exploration"]);
  });

  /**
   * A pool: popular posts matching nothing (they lead the ranked order), fresh popular explorable
   * posts, quiet on-profile posts (discoverable) and followed authors' quiet posts, each by its own
   * author and community so the caps do not interfere.
   */
  function pool() {
    const unique = (prefix: string, index: number) => ({ author: `${prefix}${index}`, community: `hive-${prefix}${index}` });
    const lead = Array.from({ length: 30 }, (_, index) => popular({ ...unique("lead", index), tags: ["photo"], createdAt: hoursAgo(index) }));
    const quiet = Array.from({ length: 6 }, (_, index) => post({ ...unique("quiet", index), tags: ["travel"], createdAt: hoursAgo(40 + index) }));
    const friends = Array.from({ length: 6 }, (_, index) => post({ author: `friend${index}`, community: `hive-f${index}`, createdAt: hoursAgo(50 + index) }));
    return { lead, quiet, friends, all: [...lead, ...quiet, ...friends] };
  }
  const friendly: ForYouViewer = { account: "me", muted: new Set(), followed: new Set(Array.from({ length: 6 }, (_, index) => `friend${index}`)) };

  it("gives roughly 1 in 4 slots to followed authors' posts and 1 in 8 to discovery, each the best of its pool", () => {
    const { quiet, friends, all } = pool();
    const { items } = scroll(all, reader, 50, friendly);
    const friendIds = new Set(friends.map(({ id }) => id));
    const quietIds = new Set(quiet.map(({ id }) => id));
    const first16 = items.slice(0, 16);
    expect(first16.filter(({ id }) => friendIds.has(id)).length).toBeGreaterThanOrEqual(4);
    for (const { id, slot } of first16) if (slot === "followed") expect(friendIds.has(id)).toBe(true);
    for (const { id, slot } of first16) if (slot === "discovery") expect(quietIds.has(id)).toBe(true);
    expect(first16.filter(({ slot }) => slot === "discovery").length).toBe(2);
  });

  it("shows every candidate exactly once, pages of any size give one sequence, and the cursor stays small", () => {
    const { all } = pool();
    const long = scroll(all, reader, 100, friendly);
    expect(new Set(long.ids).size).toBe(all.length);
    for (const size of [1, 3, 7, 20]) expect(scroll(all, reader, size, friendly).ids).toEqual(long.ids);
    const paged = scroll(all, reader, 5, friendly);
    expect(paged.longest).toBeLessThan(2_048);
  });

  it("keeps exploration as it was: off-profile, well received, every 8th slot", () => {
    const { all } = pool();
    const offProfile = Array.from({ length: 4 }, (_, index) => popular({ author: `x${index}`, community: `hive-x${index}`, createdAt: hoursAgo(80 + index) }));
    const { items } = scroll([...all, ...offProfile], reader, 50, friendly);
    const explored = items.flatMap((item, index) => (item.slot === "exploration" ? [index] : []));
    expect(explored.length).toBeGreaterThan(0);
    for (const index of explored) expect((index + 1) % FOR_YOU.exploration.every).toBe(0);
  });

  it("is Hot order with no pick slots but exploration for an empty profile (cold, off)", () => {
    const { all } = pool();
    const { items } = scroll(all, EMPTY_PROFILE, 50, friendly);
    expect(items.some(({ slot }) => slot === "followed" || slot === "discovery")).toBe(false);
  });

  it("decodes a cursor of the previous shape (explored) as a first page, never an error", () => {
    const old = Buffer.from(JSON.stringify({ sort: "for-you", asOf: asOf.toISOString(), after: null, explored: [1], position: 3, deferred: [], recent: [] })).toString("base64url");
    const decoded = decodeForYouCursor(old);
    expect(decoded === null || decoded.pulled.length === 0).toBe(true);
  });
});
