import { describe, expect, it } from "vitest";

import { EMPTY_PROFILE, type InterestProfile } from "@/domain/interest-profile/interest-profile";

import { CONTENT_FLOOR } from "./feed";
import { affinityOf, explainAll, explainForYou, FOR_YOU, rankForYou, type ForYouCandidate, type ForYouViewer, type SeenStats } from "./for-you";

/** For you's network term: authors the reader's follows follow. */

const asOf = new Date("2026-12-25T12:00:00Z");
const hoursAgo = (hours: number) => new Date(asOf.getTime() - hours * 3_600_000);

let nextId = 1;
/** A quiet, substantive post by an established author, matching no topic or term. */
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
    authorCreatedAt: new Date("2024-01-01T00:00:00Z"),
    terms: [],
    readers: 0,
    opens: 0,
    completionSum: 0,
    ...overrides,
  };
};

const reader: InterestProfile = {
  ...EMPTY_PROFILE,
  tags: { travel: 10 },
  network: { niche: 1, weaker: 0.5, friend: 1 },
  signals: 20,
  // A broad reader (full confidence needs breadth too, FOR_YOU.fullConfidenceBreadth).
  breadth: 6,
};
const viewer: ForYouViewer = { account: "me", muted: new Set(), followed: new Set(["friend"]) };
const affinity = affinityOf(reader);

describe("the network term", () => {
  it("adds networkWeight × strength to interest for an author the reader does not follow", () => {
    const strong = explainForYou(post({ author: "niche" }), affinity, undefined, viewer, asOf);
    const weak = explainForYou(post({ author: "weaker" }), affinity, undefined, viewer, asOf);
    expect(strong.networkMatch).toBe(1);
    expect(strong.interest).toBeCloseTo(1 + FOR_YOU.networkWeight, 10);
    expect(weak.networkMatch).toBe(0.5);
    expect(weak.interest).toBeCloseTo(1 + 0.5 * FOR_YOU.networkWeight, 10);
  });

  it("stays below a follow, and is not added on top of one", () => {
    const followed = explainForYou(post({ author: "friend" }), affinity, undefined, viewer, asOf);
    expect(followed.networkMatch).toBe(0);
    expect(FOR_YOU.networkWeight).toBeLessThan(FOR_YOU.authorWeight + FOR_YOU.followWeight);
  });

  it("lets a network author's quiet post take a discovery slot without a topic match", () => {
    const quiet = explainForYou(post({ author: "niche" }), affinity, undefined, viewer, asOf);
    expect(quiet.topicMatch).toBe(0);
    expect(quiet.discoverable).toBe(true);
    expect(quiet.source).toBe("discovery");
    const stranger = explainForYou(post(), affinity, undefined, viewer, asOf);
    expect(stranger.discoverable).toBe(false);
    expect(quiet.score).toBeGreaterThan(stranger.score);
  });

  it("tags a well-received network post `network`, and never treats it as exploration", () => {
    const loud = explainForYou(post({ author: "niche", likes: 20, humanRepliers: 10, engagedRepliers: 10 }), affinity, undefined, viewer, asOf);
    expect(loud.discoverable).toBe(false);
    expect(loud.source).toBe("network");
    expect(loud.explorable).toBe(false);
  });

  it("gives way to a stronger topic match in the source tag", () => {
    const both = explainForYou(post({ author: "weaker", tags: ["travel"], likes: 20, humanRepliers: 10 }), affinity, undefined, viewer, asOf);
    expect(both.source).toBe("topic");
  });

  it("keeps the per-author fade and the reputation floor", () => {
    const faded = affinityOf({ ...reader, fatigue: { niche: 40 } });
    const fresh = explainForYou(post({ author: "niche" }), affinity, undefined, viewer, asOf);
    const tired = explainForYou(post({ author: "niche" }), faded, undefined, viewer, asOf);
    expect(tired.authorFade).toBeLessThan(1);
    expect(tired.score).toBeLessThan(fresh.score);
    const spam = explainForYou(post({ author: "niche", authorReputation: CONTENT_FLOOR.minReputation - 1 }), affinity, undefined, viewer, asOf);
    expect(spam.excluded).toBe("below-reputation-floor");
  });

  it("gives one discovery boost per network author per day, like any other", () => {
    const first = post({ author: "niche" });
    const second = post({ author: "niche" });
    const all = explainAll([first, second], affinity, new Map<number, SeenStats>(), viewer, asOf);
    expect([all.get(first.id)?.discoverable, all.get(second.id)?.discoverable].filter(Boolean)).toHaveLength(1);
    const demoted = [all.get(first.id), all.get(second.id)].find((breakdown) => !breakdown?.discoverable);
    expect(demoted?.source).toBe("network");
  });

  it("changes nothing without a network", () => {
    const plain = affinityOf({ ...reader, network: undefined });
    const candidates = [post({ author: "niche" }), post({ tags: ["travel"] })];
    const ranked = rankForYou(candidates, plain, new Map(), viewer, asOf);
    expect(explainForYou(candidates[0], plain, undefined, viewer, asOf).networkMatch).toBe(0);
    expect(ranked.ranked[0].id).toBe(candidates[1].id);
  });
});
