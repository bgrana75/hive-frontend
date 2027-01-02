import { describe, expect, it } from "vitest";

import {
  buildInterestProfile,
  completionBaseMs,
  decay,
  EMPTY_PROFILE,
  evidencePoints,
  expectedReadingMs,
  parseAffinityMap,
  authorFade,
  fadeExcess,
  fadeFactor,
  galleryPoints,
  PROFILE,
  READING,
  readingCompletion,
  RESPONSE,
  readingPoints,
  responseOf,
  withRelations,
  type ProfileEvidence,
} from "./interest-profile";

const now = new Date("2026-12-22T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

const like = (overrides: Partial<ProfileEvidence> = {}): ProfileEvidence =>
  ({ kind: "like", author: "alice", community: "hive-1", tags: ["photo", "travel"], at: now, ...overrides }) as ProfileEvidence;
const reading = (overrides: Partial<Extract<ProfileEvidence, { kind: "reading" }>> = {}): ProfileEvidence => ({
  kind: "reading",
  author: "bob",
  community: null,
  tags: ["food"],
  at: now,
  impressions: 1,
  opened: true,
  dwellMs: 0,
  wordCount: 460,
  imageCount: 0,
  ...overrides,
});

describe("reading time", () => {
  it("expects words ÷ 230 per minute plus 4 s per image", () => {
    expect(expectedReadingMs(460, 0)).toBe(120_000);
    expect(expectedReadingMs(230, 3)).toBe(72_000);
  });

  it("gives 1, 2 and 3 points at 30, 60 and 90 % completion, nothing for a bounce or an unknown length", () => {
    expect(readingPoints(4_999, 10, 0)).toBe(0);
    expect(readingPoints(36_000, 460, 0)).toBe(1);
    expect(readingPoints(72_000, 460, 0)).toBe(2);
    expect(readingPoints(108_000, 460, 0)).toBe(3);
    expect(readingPoints(600_000, null, null)).toBe(0);
    expect(readingCompletion(10_000_000, 460, 0)).toBe(1);
  });

  it("measures a short post against at least READING.minExpectedMs (15 s), so a glance is not a full read", () => {
    expect(READING.minExpectedMs).toBe(15_000);
    expect(completionBaseMs(20, 0)).toBe(15_000);
    expect(completionBaseMs(460, 0)).toBe(120_000);
    expect(completionBaseMs(0, 0)).toBeNull();
    expect(completionBaseMs(null, null)).toBeNull();
    // A 20-word post (5 s expected): 5 s was a full read (3 points); now 1, 2 and 3 points at 5, 9 and 13.5 s.
    expect(readingCompletion(5_000, 20, 0)).toBeCloseTo(1 / 3, 10);
    expect(readingPoints(5_000, 20, 0)).toBe(1);
    expect(readingPoints(9_000, 20, 0)).toBe(2);
    expect(readingPoints(13_500, 20, 0)).toBe(3);
    // Photos: two pictures (8 s expected) need the floor too; a long post is unchanged.
    expect(readingCompletion(8_000, 0, 2)).toBeCloseTo(8 / 15, 10);
    expect(readingPoints(108_000, 460, 0)).toBe(3);
  });

  it("keeps the composer's estimate plain (no floor)", () => {
    expect(expectedReadingMs(20, 0)).toBeCloseTo(5_217, 0);
  });

    it("gives a post shown and never opened no points: it is the response measure's (RESPONSE)", () => {
    expect(evidencePoints(reading({ opened: false, impressions: 5 }))).toBe(0);
    expect(evidencePoints(reading({ opened: true, dwellMs: 1_000 }))).toBe(0);
  });
});

describe("browsing a card's pictures (the gallery event)", () => {
  it("is worth READING.gallery.points (1, as a short read) from the second picture on", () => {
    expect(READING.gallery).toEqual({ minPicture: 2, points: 1 });
    expect(galleryPoints(undefined)).toBe(0);
    expect(galleryPoints(1)).toBe(0);
    expect(galleryPoints(2)).toBe(1);
    expect(galleryPoints(10)).toBe(1);
  });

  it("counts without opening the post, and as a response that ignores no impressions", () => {
    const browsed = reading({ opened: false, impressions: 3, galleryPicture: 4 });
    expect(evidencePoints(browsed)).toBe(1);
    expect(responseOf(browsed)).toEqual({ responded: true, ignored: 0 });
    expect(responseOf(reading({ opened: false, impressions: 3, galleryPicture: 1 }))).toEqual({ responded: false, ignored: 3 });
  });

  it("a post both browsed and read counts the better of the two, never both", () => {
    expect(evidencePoints(reading({ dwellMs: 108_000, galleryPicture: 5 }))).toBe(3);
    expect(evidencePoints(reading({ dwellMs: 1_000, galleryPicture: 5 }))).toBe(1);
  });

  it("feeds the post's author, community and tags like any signal", () => {
    const profile = buildInterestProfile("me", [reading({ opened: false, galleryPicture: 3, community: "hive-1" })], now);
    expect(profile).toMatchObject({ authors: { bob: 1 }, communities: { "hive-1": 1 }, tags: { food: 1 }, signals: 1 });
  });
});

describe("signal weights", () => {
  it("a reblog outweighs a like and a save, and equals a follow (for one post instead of an author)", () => {
    expect(PROFILE.weights).toMatchObject({ like: 3, save: 4, reblog: 5, follow: 5 });
    expect(evidencePoints(like({ kind: "reblog" } as Partial<ProfileEvidence>))).toBe(5);
  });

  it("a reblog's points go to the post's author, community and tags", () => {
    const profile = buildInterestProfile("me", [like({ kind: "reblog" } as Partial<ProfileEvidence>)], now);
    expect(profile).toEqual({ ...EMPTY_PROFILE, authors: { alice: 5 }, communities: { "hive-1": 5 }, tags: { photo: 2.5, travel: 2.5 }, signals: 1 });
  });
});

describe("decay", () => {
  it("halves every 30 days", () => {
    expect(decay(now, now)).toBe(1);
    expect(decay(daysAgo(30), now)).toBeCloseTo(0.5, 10);
    expect(decay(daysAgo(60), now)).toBeCloseTo(0.25, 10);
  });
});

describe("buildInterestProfile", () => {
  it("gives a like's points to its author and community, split across its tags", () => {
    const profile = buildInterestProfile("me", [like()], now);
    expect(profile).toEqual({ ...EMPTY_PROFILE, authors: { alice: 3 }, communities: { "hive-1": 3 }, tags: { photo: 1.5, travel: 1.5 }, signals: 1 });
  });

  it("weighs a save 4, a comment 3 and reading by completion, decayed by age", () => {
    const profile = buildInterestProfile(
      "me",
      [
        like({ kind: "save", author: "carol", community: null, tags: [] }),
        like({ kind: "comment", author: "carol", community: null, tags: [], at: daysAgo(30) }),
        reading({ dwellMs: 108_000 }),
      ],
      now,
    );
    expect(profile.authors.carol).toBeCloseTo(4 + 1.5, 10);
    expect(profile.authors.bob).toBe(3);
    expect(profile.tags.food).toBe(3);
    expect(profile.signals).toBe(3);
  });

  it("ignores the account's own posts and keeps only positive affinities", () => {
    const profile = buildInterestProfile("me", [like({ author: "me" }), reading({ opened: false, author: "dave", tags: ["x"] })], now);
    expect(profile).toEqual(EMPTY_PROFILE);
  });

  it("keeps the strongest PROFILE.maxEntries per map", () => {
    const many = Array.from({ length: PROFILE.maxEntries + 20 }, (_, index) => like({ author: `a${index}`, community: null, tags: [], at: daysAgo(index) }));
    const profile = buildInterestProfile("me", many, now);
    expect(Object.keys(profile.authors)).toHaveLength(PROFILE.maxEntries);
    expect(profile.authors.a0).toBe(3);
    expect(profile.authors[`a${PROFILE.maxEntries + 19}`]).toBeUndefined();
  });

  it("uses only the first five tags of a post", () => {
    const profile = buildInterestProfile("me", [like({ tags: ["a", "b", "c", "d", "e", "f"] })], now);
    expect(Object.keys(profile.tags)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("withRelations", () => {
  it("adds follows to authors and joined communities, each +5 and one signal", () => {
    const profile = withRelations({ ...EMPTY_PROFILE, authors: { alice: 1 }, signals: 1 }, { following: ["alice", "bob"], joined: ["hive-1"] });
    expect(profile.authors).toEqual({ alice: 6, bob: 5 });
    expect(profile.communities).toEqual({ "hive-1": 5 });
    expect(profile.signals).toBe(4);
  });
});

describe("parseAffinityMap", () => {
  it("keeps finite positive numbers only", () => {
    expect(parseAffinityMap({ a: 1, b: -1, c: "2", d: Number.NaN })).toEqual({ a: 1 });
    expect(parseAffinityMap(null)).toEqual({});
    expect(parseAffinityMap([1])).toEqual({});
  });
});

describe("the response measure (shown versus responded)", () => {
  /** `posts` posts by `author`, each shown `impressions` times and never opened. */
  const ignored = (author: string, posts: number, impressions = 1, at = now) =>
    Array.from({ length: posts }, () => reading({ author, opened: false, impressions, at }));

  it("leaves an author alone until the ignored impressions pass the allowance, then slides toward the floor", () => {
    expect(fadeFactor(0, RESPONSE.author)).toBe(1);
    const fade = (posts: number) => authorFade(buildInterestProfile("me", ignored("carol", posts), now), "carol", false);
    expect(fade(RESPONSE.grace)).toBe(1);
    const curve = [6, 9, 13, 21, 29, 60].map(fade);
    for (let index = 1; index < curve.length; index += 1) expect(curve[index]).toBeLessThan(curve[index - 1]);
    expect(fade(13)).toBeCloseTo(RESPONSE.author.floor + (1 - RESPONSE.author.floor) * Math.exp(-8 / RESPONSE.author.scale), 3);
    expect(fade(200)).toBeCloseTo(RESPONSE.author.floor, 3);
  });

  it("counts at most three impressions per post (For you drops it after that)", () => {
    const profile = buildInterestProfile("me", ignored("carol", 4, 10), now);
    expect(profile.fatigue.carol).toBeCloseTo(4 * RESPONSE.impressionsPerPost - RESPONSE.grace, 6);
  });

  it("lifts the fade with any real response: one like cancels RESPONSE.responseCredit ignored impressions", () => {
    const faded = buildInterestProfile("me", ignored("carol", 12), now);
    const answered = buildInterestProfile("me", [...ignored("carol", 12), like({ author: "carol" })], now);
    expect(faded.fatigue.carol).toBeCloseTo(12 - RESPONSE.grace, 6);
    expect(answered.fatigue.carol).toBeCloseTo(fadeExcess(12, 1), 6);
    expect(authorFade(answered, "carol", false)).toBeGreaterThan(authorFade(faded, "carol", false));
    // Opening a post is a response too, and the author gains affinity from the like: the two ends of one measure.
    expect(answered.authors.carol).toBeGreaterThan(0);
    const opened = buildInterestProfile("me", [...ignored("carol", 8), reading({ author: "carol", opened: true, dwellMs: 1_000 })], now);
    expect(opened.fatigue.carol ?? 0).toBe(0);
  });

  it("recovers with time: old ignored impressions decay with the profile's half-life", () => {
    const recent = buildInterestProfile("me", ignored("carol", 20), now);
    const old = buildInterestProfile("me", ignored("carol", 20, 1, daysAgo(60)), now);
    expect(old.fatigue.carol ?? 0).toBeLessThan(recent.fatigue.carol);
    expect(authorFade(old, "carol", false)).toBeGreaterThan(authorFade(recent, "carol", false));
  });

  it("never fades a followed author below RESPONSE.followedFloor", () => {
    const profile = buildInterestProfile("me", ignored("carol", 100), now);
    expect(authorFade(profile, "carol", false)).toBeLessThan(0.1);
    expect(authorFade(profile, "carol", true)).toBe(RESPONSE.followedFloor);
  });

  it("fades topics more gently, never below RESPONSE.topic.floor, so wrong guesses are forgotten", () => {
    const evidence = [
      like({ community: "hive-9", tags: ["cars"] }),
      ...Array.from({ length: 40 }, (_, index) => reading({ author: `a${index}`, community: "hive-9", tags: ["cars"], opened: false, impressions: 3 })),
    ];
    const profile = buildInterestProfile("me", evidence, now);
    const unfaded = buildInterestProfile("me", [like({ community: "hive-9", tags: ["cars"] })], now);
    expect(profile.communities["hive-9"]).toBeLessThan(unfaded.communities["hive-9"]);
    expect(profile.communities["hive-9"]).toBeGreaterThanOrEqual(unfaded.communities["hive-9"] * RESPONSE.topic.floor - 1e-4);
  });

  it("learns terms from responded posts by at least two authors, never one author alone", () => {
    const one = buildInterestProfile("me", [like({ author: "x", terms: ["japan", "kyoto"] }), like({ author: "x", terms: ["japan"] })], now);
    expect(one.terms).toEqual({});
    const two = buildInterestProfile("me", [like({ author: "x", terms: ["japan", "kyoto"] }), like({ author: "y", terms: ["japan"] })], now);
    expect(Object.keys(two.terms)).toEqual(["japan"]);
  });
});

describe("Not interested (the negative signal)", () => {
  const notInterested = (overrides: Partial<ProfileEvidence> = {}): ProfileEvidence =>
    ({ kind: "notInterested", author: "alice", community: "hive-1", tags: ["photo", "travel"], at: now, ...overrides }) as ProfileEvidence;

  it("is worth PROFILE.weights.notInterested (−5) and is neither a response nor ignored impressions", () => {
    expect(PROFILE.weights.notInterested).toBe(-5);
    expect(evidencePoints(notInterested())).toBe(-5);
    expect(responseOf(notInterested())).toEqual({ responded: false, ignored: 0 });
  });

  it("takes −5 off the post's author, community and tags, and never changes the signal count", () => {
    const liked = [like(), like({ at: daysAgo(1) }), like({ author: "carol", tags: ["photo"] })];
    const before = buildInterestProfile("me", liked, now);
    const after = buildInterestProfile("me", [...liked, notInterested({ author: "carol", tags: ["photo"] })], now);
    expect(after.signals).toBe(before.signals);
    expect(after.authors.carol).toBeUndefined();
    expect(after.authors.alice).toBe(before.authors.alice);
    expect(after.communities["hive-1"]).toBeCloseTo(before.communities["hive-1"] - 5, 3);
    expect(after.tags.photo).toBeCloseTo(before.tags.photo - 5, 3);
  });

  it("alone leaves nothing stored (only positive affinities are kept)", () => {
    const profile = buildInterestProfile("me", [notInterested()], now);
    expect(profile).toEqual({ ...EMPTY_PROFILE, fatigue: {} });
  });

  it("decays like every signal: a month-old mark takes half as much", () => {
    const liked = [like(), like(), like(), like()];
    const fresh = buildInterestProfile("me", [...liked, notInterested()], now);
    const old = buildInterestProfile("me", [...liked, notInterested({ at: daysAgo(PROFILE.halfLifeDays) })], now);
    expect(fresh.authors.alice).toBeCloseTo(12 - 5, 3);
    expect(old.authors.alice).toBeCloseTo(12 - 2.5, 3);
  });

  it("takes its share off the words the profile knows, without adding any", () => {
    const terms = ["kayak", "river"];
    const liked = [like({ terms }), like({ author: "bob", terms })];
    const before = buildInterestProfile("me", liked, now);
    const after = buildInterestProfile("me", [...liked, notInterested({ author: "dave", terms: ["kayak", "sunset"] })], now);
    expect(after.terms.kayak).toBeLessThan(before.terms.kayak);
    expect(after.terms.river).toBe(before.terms.river);
    expect(after.terms.sunset).toBeUndefined();
  });
});

describe("seeding from the account's own history (PROFILE.seed)", () => {
  const own = (overrides: Partial<ProfileEvidence> = {}): ProfileEvidence =>
    ({ kind: "ownPost", author: "me", community: "hive-1", tags: ["photo", "travel"], at: now, ...overrides }) as ProfileEvidence;

  it("weighs own posts and comments below a like, as topic signals only", () => {
    expect(PROFILE.seed.weights.ownPost).toBeLessThan(PROFILE.weights.like);
    expect(PROFILE.seed.weights.ownComment).toBeLessThan(PROFILE.seed.weights.ownPost);
    const profile = buildInterestProfile("me", [own(), own({ kind: "ownComment", author: "me", community: "hive-2", tags: ["food"] })], now);
    expect(profile.authors).toEqual({});
    expect(profile.communities).toEqual({ "hive-1": 1, "hive-2": 0.5 });
    expect(profile.tags).toEqual({ photo: 0.5, travel: 0.5, food: 0.5 });
    expect(profile.signals).toBe(2);
    expect(profile.fatigue).toEqual({});
  });

  it("never gives the reader an author affinity for themself, nor for the post a comment answered", () => {
    const profile = buildInterestProfile("me", [own(), own({ kind: "ownComment", author: "alice" })], now);
    expect(profile.authors).toEqual({});
  });

  it("adds at most PROFILE.seed.maxPerKey per community or tag, and counts as at most PROFILE.seed.maxSignals signals", () => {
    const daily = Array.from({ length: 30 }, () => own({ tags: [] }));
    const profile = buildInterestProfile("me", [...daily, like({ community: "hive-1" })], now);
    expect(profile.communities["hive-1"]).toBeCloseTo(PROFILE.seed.maxPerKey + PROFILE.weights.like, 6);
    expect(profile.signals).toBe(PROFILE.seed.maxSignals + 1);
  });

  it("decays like everything else, and a post with no community or tags counts for nothing", () => {
    const old = buildInterestProfile("me", [own({ at: daysAgo(PROFILE.halfLifeDays), tags: [] })], now);
    expect(old.communities["hive-1"]).toBeCloseTo(0.5, 6);
    expect(buildInterestProfile("me", [own({ community: null, tags: [] })], now).signals).toBe(0);
  });
});
