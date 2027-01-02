import { describe, expect, it } from "vitest";

import { EMPTY_PROFILE } from "@/domain/interest-profile/interest-profile";

import { explainHot, HOT_WEIGHTS } from "./feed";
import { affinityOf, FOR_YOU, START_FOR_YOU, type ForYouViewer, type SeenStats } from "./for-you";
import { ANONYMOUS_VIEWER, explainShort, PUBLIC_AFFINITY, rankShorts, SHORTS, shortsPage, type ShortCandidate } from "./shorts";

const asOf = new Date("2026-12-24T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);
const noSeen = new Map<number, SeenStats>();

let nextId = 1;
const short = (overrides: Partial<ShortCandidate> = {}): ShortCandidate => {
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
    createdAt: asOf,
    ...overrides,
  };
};

describe("the Shorts score", () => {
  it("is Hot's quality and penalties with a 24-hour half-life instead of 36", () => {
    const candidate = short({ likes: 2, humanRepliers: 1, createdAt: hoursAgo(24) });
    const breakdown = explainShort(candidate, PUBLIC_AFFINITY, undefined, ANONYMOUS_VIEWER, asOf);
    expect(SHORTS.halfLifeHours).toBeLessThan(HOT_WEIGHTS.halfLifeHours);
    expect(breakdown.hot.freshness).toBeCloseTo(0.5, 10);
    expect(breakdown.hot.quality).toBe(explainHot(candidate, asOf).quality);
    expect(breakdown.score).toBeCloseTo(breakdown.hot.quality * breakdown.hot.penalty * 0.5, 10);
  });

  it("keeps the automated-author penalty and never reads payout or Hive votes (no such input)", () => {
    const person = explainShort(short({ likes: 3 }), PUBLIC_AFFINITY, undefined, ANONYMOUS_VIEWER, asOf);
    const bot = explainShort(short({ likes: 3, automatedAuthor: true }), PUBLIC_AFFINITY, undefined, ANONYMOUS_VIEWER, asOf);
    expect(bot.score).toBeCloseTo(person.score * 0.3, 10);
  });

  it("is plain Hot for a logged-out reader (no profile: interest 1)", () => {
    const breakdown = explainShort(short({ likes: 5 }), PUBLIC_AFFINITY, undefined, ANONYMOUS_VIEWER, asOf);
    expect(breakdown.interest).toBe(1);
  });

  it("lifts shorts by authors and tags the reader likes", () => {
    const viewer: ForYouViewer = { account: "me", muted: new Set() };
    const affinity = affinityOf({ ...EMPTY_PROFILE, authors: { alice: 10 }, tags: { cooking: 5 }, signals: 20, breadth: 6 });
    const liked = explainShort(short({ author: "alice", tags: ["cooking"] }), affinity, undefined, viewer, asOf);
    const other = explainShort(short({ author: "bob" }), affinity, undefined, viewer, asOf);
    expect(liked.interest).toBeCloseTo(1 + FOR_YOU.topicWeight + FOR_YOU.authorWeight, 10);
    expect(other.interest).toBe(1);
  });
});

describe("rankShorts", () => {
  it("orders by score, newest winning among equals", () => {
    const old = short({ likes: 3, createdAt: hoursAgo(48) });
    const fresh = short({ likes: 3, createdAt: hoursAgo(1) });
    const liked = short({ likes: 20, createdAt: hoursAgo(12) });
    const ranking = rankShorts([old, fresh, liked], PUBLIC_AFFINITY, noSeen, ANONYMOUS_VIEWER, asOf);
    expect(ranking.ranked.map(({ id }) => id)).toEqual([liked.id, fresh.id, old.id]);
  });

  it("leaves out the reader's own shorts, muted authors (own mutes and followed lists) and shorts already watched", () => {
    const own = short({ author: "me" });
    const muted = short({ author: "troll" });
    const watched = short();
    const shown = short();
    const fresh = short();
    const viewer: ForYouViewer = { account: "me", muted: new Set(["troll"]) };
    const seen = new Map<number, SeenStats>([
      [watched.id, { impressions: 1, opened: true }],
      [shown.id, { impressions: FOR_YOU.seen.dropAfter, opened: false }],
    ]);
    const ranking = rankShorts([own, muted, watched, shown, fresh], PUBLIC_AFFINITY, seen, viewer, asOf);
    expect(ranking.ranked.map(({ id }) => id)).toEqual([fresh.id]);
  });
});

describe("shortsPage", () => {
  it("spaces each author's shorts (Hot's per-author cap) and has no per-community cap", () => {
    const busy = Array.from({ length: 6 }, (_, index) => short({ author: "busy", community: "hive-1", likes: 50 - index }));
    const others = Array.from({ length: 20 }, (_, index) => short({ community: "hive-1", likes: 5 - index * 0.1 }));
    const candidates = [...busy, ...others];
    const ranking = rankShorts(candidates, PUBLIC_AFFINITY, noSeen, ANONYMOUS_VIEWER, asOf);
    const page = shortsPage(ranking, candidates, START_FOR_YOU, 10);
    const authors = page.items.map(({ id }) => candidates.find((candidate) => candidate.id === id)?.author);
    expect(authors.filter((author) => author === "busy").length).toBeLessThanOrEqual(2);
    // The others, all in one community, fill the rest of the page: no community cap.
    expect(authors.filter((author) => author !== "busy").length).toBe(page.items.length - 2);
  });

  it("pages on, with nothing shown twice", () => {
    const candidates = Array.from({ length: 25 }, (_, index) => short({ likes: 25 - index }));
    const ranking = rankShorts(candidates, PUBLIC_AFFINITY, noSeen, ANONYMOUS_VIEWER, asOf);
    const first = shortsPage(ranking, candidates, START_FOR_YOU, 10);
    const second = shortsPage(ranking, candidates, first.cursor, 10);
    const third = shortsPage(ranking, candidates, second.cursor, 10);
    const ids = [...first.items, ...second.items, ...third.items].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(25);
    expect(third.hasMore).toBe(false);
  });
});
