import { describe, expect, it } from "vitest";

import { EMPTY_PROFILE, type InterestProfile } from "@/domain/interest-profile/interest-profile";

import { CAPS, type CapKey } from "./feed";
import {
  affinityOf,
  decodeForYouCursor,
  encodeForYouCursor,
  explainForYou,
  FOR_YOU,
  FOR_YOU_CURSOR_MAX_LENGTH,
  forYouFeedPage,
  isHeldBack,
  placeOf,
  rankForYou,
  splitFresh,
  START_PLACE,
  withListFacts,
  type ForYouCandidate,
  type ForYouFeedPageItem,
  type ForYouPlace,
  type ForYouViewer,
  type FreshSplit,
  type SeenStats,
} from "./for-you";

/**
 * Fresh on reload (docs/RECOMMENDER.md "Fresh on reload"): posts shown lately are held back under
 * "You're caught up", opened and liked posts are left out, and one list pages as one sequence.
 */

const asOf = new Date("2027-01-01T12:00:00Z");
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
const strong = profile({ authors: { alice: 10 }, communities: { "hive-1": 8 }, tags: { photo: 4 }, signals: 20, breadth: 6 });
const keysOf = (candidates: readonly ForYouCandidate[]) =>
  new Map<number, CapKey>(candidates.map(({ id, author, community }) => [id, { author, community }]));
const shown = (hours: number, impressions = 1): SeenStats => ({ impressions, opened: false, lastShownAt: hoursAgo(hours) });

/** Forty posts by distinct authors, newest first, so the order is predictable and no cap interferes. */
function pool(count = 40) {
  return Array.from({ length: count }, (_, index) => candidate({ author: `p${index}`, tags: index % 3 === 0 ? ["photo"] : [], createdAt: hoursAgo(index) }));
}

/** Every page of one list with `size` posts a page, plus where the divider went. */
function scroll(split: FreshSplit, keys: ReadonlyMap<number, CapKey>, size: number) {
  const ids: number[] = [];
  const dividers: number[] = [];
  let place: ForYouPlace = START_PLACE;
  for (let guard = 0; guard < 500; guard++) {
    const page = forYouFeedPage(split, keys, place, size);
    ids.push(...page.items.map(({ id }) => id));
    if (page.dividerBefore !== null) dividers.push(page.dividerBefore);
    if (!page.hasMore) break;
    place = page.place;
  }
  return { ids, dividers };
}

describe("isHeldBack", () => {
  it("holds a post shown and not opened less than FOR_YOU.seen.holdBackHours ago", () => {
    expect(isHeldBack(shown(1), asOf)).toBe(true);
    expect(isHeldBack(shown(FOR_YOU.seen.holdBackHours - 0.1), asOf)).toBe(true);
    expect(isHeldBack(shown(FOR_YOU.seen.holdBackHours), asOf)).toBe(false);
    expect(isHeldBack(shown(30), asOf)).toBe(false);
  });

  it("never holds what was opened or liked (those are left out), nor a post never shown, nor one shown after the list's clock", () => {
    expect(isHeldBack({ ...shown(1), opened: true }, asOf)).toBe(false);
    expect(isHeldBack({ ...shown(1), liked: true }, asOf)).toBe(false);
    expect(isHeldBack({ impressions: 0, opened: false }, asOf)).toBe(false);
    expect(isHeldBack(undefined, asOf)).toBe(false);
    expect(isHeldBack({ impressions: 1, opened: false, lastShownAt: new Date(asOf.getTime() + 60_000) }, asOf)).toBe(false);
  });
});

describe("withListFacts and the exclusions", () => {
  it("marks liked posts, and they are left out like opened ones", () => {
    const post = candidate();
    const seen = withListFacts(new Map(), { liked: [post.id] }, asOf);
    expect(explainForYou(post, affinityOf(strong), seen.get(post.id), viewer, asOf).excluded).toBe("liked");
    expect(explainForYou(post, affinityOf(strong), { impressions: 0, opened: true }, viewer, asOf).excluded).toBe("opened");
  });

  it("marks posts the viewer is not interested in, and they are left out before anything else but own and muted", () => {
    const post = candidate();
    const seen = withListFacts(new Map([[post.id, { impressions: 0, opened: true }]]), { notInterested: [post.id], liked: [post.id] }, asOf);
    expect(seen.get(post.id)?.notInterested).toBe(true);
    expect(explainForYou(post, affinityOf(strong), seen.get(post.id), viewer, asOf).excluded).toBe("not-interested");
    expect(rankForYou([post], affinityOf(strong), seen, viewer, asOf).ranked).toEqual([]);
  });

  it("counts a just-shown post as shown at the list's clock, at least once and never twice", () => {
    const seen = withListFacts(new Map([[1, shown(30, 2)]]), { justShown: [1, 2] }, asOf);
    expect(seen.get(1)).toEqual({ impressions: 2, opened: false, lastShownAt: asOf });
    expect(seen.get(2)).toEqual({ impressions: 1, opened: false, lastShownAt: asOf });
    expect(isHeldBack(seen.get(2), asOf)).toBe(true);
  });

  it("a post back after its hold returns with the reduced score (FOR_YOU.seen.demotion per impression)", () => {
    const post = candidate({ humanRepliers: 2 });
    const fresh = explainForYou(post, affinityOf(strong), undefined, viewer, asOf);
    const back = explainForYou(post, affinityOf(strong), shown(FOR_YOU.seen.holdBackHours + 1), viewer, asOf);
    expect(back.excluded).toBeNull();
    expect(back.score).toBeCloseTo(fresh.score * FOR_YOU.seen.demotion, 10);
  });
});

describe("splitFresh", () => {
  it("puts held-back posts (and their pick pools) in the caught-up part, everything else in the fresh part", () => {
    const all = pool(10);
    const seen = new Map([
      [all[0].id, shown(2)],
      [all[3].id, shown(5)],
      [all[5].id, shown(40)],
    ]);
    const split = splitFresh(rankForYou(all, affinityOf(strong), seen, viewer, asOf), seen, asOf);
    expect(split.caughtUp.ranked.map(({ id }) => id).sort()).toEqual([all[0].id, all[3].id].sort());
    expect(split.fresh.ranked.map(({ id }) => id)).toContain(all[5].id);
    expect(split.fresh.ranked).toHaveLength(8);
    for (const id of split.fresh.explorable) expect(split.caughtUp.explorable.has(id)).toBe(false);
  });

  it("holds nothing back without reading history (logged out, personalisation off, no impressions): as before", () => {
    const all = pool(10);
    const ranking = rankForYou(all, affinityOf(strong), new Map(), viewer, asOf);
    const split = splitFresh(ranking, new Map(), asOf);
    expect(split.fresh.ranked).toEqual(ranking.ranked);
    expect(split.caughtUp.ranked).toEqual([]);
  });
});

describe("forYouFeedPage", () => {
  const all = pool(40);
  const seen = new Map(all.filter((_, index) => index % 4 === 1).map(({ id }, index) => [id, shown(1 + index)]));
  const keys = keysOf(all);
  const split = splitFresh(rankForYou(all, affinityOf(strong), seen, viewer, asOf), seen, asOf);

  it("shows every fresh post, then every held-back one, each once, with the divider exactly once above the first held-back post", () => {
    const { ids, dividers } = scroll(split, keys, 20);
    expect(ids).toHaveLength(all.length);
    expect(new Set(ids).size).toBe(all.length);
    const firstHeld = ids.findIndex((id) => seen.has(id));
    expect(ids.slice(0, firstHeld).every((id) => !seen.has(id))).toBe(true);
    expect(ids.slice(firstHeld).every((id) => seen.has(id))).toBe(true);
    expect(dividers).toEqual([ids[firstHeld]]);
  });

  it("gives one sequence whatever the page size, across the divider: no duplicates, no gaps", () => {
    const long = scroll(split, keys, 200);
    for (const size of [1, 3, 7, 10, 20, 30]) expect(scroll(split, keys, size)).toEqual(long);
  });

  it("places the divider on the next page when the fresh part ends exactly at a page's end", () => {
    const freshCount = split.fresh.ranked.length;
    const first = forYouFeedPage(split, keys, START_PLACE, freshCount);
    expect(first.hasMore).toBe(true);
    expect(first.dividerBefore).toBeNull();
    const second = forYouFeedPage(split, keys, first.place, 5);
    expect(second.dividerBefore).toBe(second.items[0].id);
    expect(second.items.every(({ caughtUp }) => caughtUp)).toBe(true);
  });

  it("ends with the fresh part when nothing is held back, with no divider", () => {
    const plain = splitFresh(rankForYou(all, affinityOf(strong), new Map(), viewer, asOf), new Map(), asOf);
    const { ids, dividers } = scroll(plain, keys, 20);
    expect(ids).toHaveLength(all.length);
    expect(dividers).toEqual([]);
  });

  it("never ends empty: everything shown lately still gives a list, under the divider from the top", () => {
    const everything = new Map(all.map(({ id }) => [id, shown(3)]));
    const held = splitFresh(rankForYou(all, affinityOf(strong), everything, viewer, asOf), everything, asOf);
    const page = forYouFeedPage(held, keys, START_PLACE, 20);
    expect(page.items).toHaveLength(20);
    expect(page.dividerBefore).toBe(page.items[0].id);
  });

  it("keeps the caps across the divider: the held-back part continues the fresh part's window", () => {
    const burst = Array.from({ length: 4 }, (_, index) => candidate({ author: "alice", createdAt: hoursAgo(index) }));
    const others = pool(40);
    const list = [...burst, ...others];
    // Two of alice's posts are fresh, two were shown lately: the first held-back one comes right after
    // the divider, where the fresh part's last twenty already hold alice twice.
    const lately = new Map([...burst.slice(0, 2), ...others.slice(0, 35)].map(({ id }) => [id, shown(2)]));
    const capped = splitFresh(rankForYou(list, affinityOf(strong), lately, viewer, asOf), lately, asOf);
    const keys = keysOf(list);
    const items: ForYouFeedPageItem[] = [];
    let place: ForYouPlace = START_PLACE;
    for (let guard = 0; guard < 50; guard++) {
      const page = forYouFeedPage(capped, keys, place, 20);
      items.push(...page.items);
      if (!page.hasMore) break;
      place = page.place;
    }
    const authorOf = new Map(list.map(({ id, author }) => [id, author]));
    items.forEach((item, index) => {
      if (item.capForced) return;
      const before = items.slice(Math.max(0, index - (CAPS.window - 1)), index).filter(({ id }) => authorOf.get(id) === authorOf.get(item.id));
      expect(before.length).toBeLessThan(CAPS.perAuthor);
    });
    expect(items.some(({ capDeferred, caughtUp }) => capDeferred && caughtUp)).toBe(true);
    expect(new Set(items.map(({ id }) => id)).size).toBe(list.length);
  });
});

describe("the For-you cursor with the list's part and snapshot", () => {
  it("round-trips the part, the divider flag and the just-shown note", () => {
    const all = pool(40);
    const seen = new Map([[all[0].id, shown(1)]]);
    const split = splitFresh(rankForYou(all, affinityOf(strong), seen, viewer, asOf), seen, asOf);
    const page = forYouFeedPage(split, keysOf(all), START_PLACE, 39);
    const encoded = encodeForYouCursor(asOf, page.place.state, { phase: page.place.phase, divided: page.place.divided, justShown: [7, 9] });
    const decoded = decodeForYouCursor(encoded);
    expect(decoded && placeOf(decoded)).toEqual(page.place);
    expect(decoded?.justShown).toEqual([7, 9]);
  });

  it("decodes a cursor from before the split as the fresh part", () => {
    const decoded = decodeForYouCursor(encodeForYouCursor(asOf, START_PLACE.state));
    expect(decoded && placeOf(decoded)).toEqual(START_PLACE);
    expect(decoded?.justShown).toEqual([]);
  });

  it("fits every list at its maximum with ten-digit ids", () => {
    const ids = (count: number) => Array.from({ length: count }, (_, index) => 9_000_000_000 + index);
    const encoded = encodeForYouCursor(
      asOf,
      { after: { id: 9_999_999_999, score: 123.456789012345 }, pulled: ids(FOR_YOU.maxPulled), position: 100_000, deferred: ids(CAPS.maxDeferred), recent: ids(CAPS.window - 1) },
      { phase: "caught-up", divided: true, justShown: ids(FOR_YOU.seen.maxJustShown) },
    );
    expect(encoded.length).toBeLessThanOrEqual(FOR_YOU_CURSOR_MAX_LENGTH);
    expect(decodeForYouCursor(encoded)?.justShown).toHaveLength(FOR_YOU.seen.maxJustShown);
  });
});
