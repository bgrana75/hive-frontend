import { describe, expect, it } from "vitest";

import { routes } from "@/config/routes";
import { ALL_POSTS, feedTabsOf, parseFeedTab } from "@/domain/post/post";

import { CAPS, START_CAP_CURSOR } from "./feed";
import {
  decodeNewUsersCursor,
  encodeNewUsersCursor,
  isInNewUsersWindow,
  newUsersPage,
  newUsersSince,
  parseNewUsersWindow,
  type NewUsersCandidate,
} from "./new-users";

const at = (iso: string) => new Date(iso);

describe("the account-age windows", () => {
  it("go back 1, 3 or 6 calendar months to the same day and time, an account created exactly then included", () => {
    const asOf = at("2026-12-23T10:00:00Z");
    expect(newUsersSince("1m", asOf).toISOString()).toBe("2026-11-23T10:00:00.000Z");
    expect(newUsersSince("3m", asOf).toISOString()).toBe("2026-09-23T10:00:00.000Z");
    expect(newUsersSince("6m", asOf).toISOString()).toBe("2026-06-23T10:00:00.000Z");
    expect(isInNewUsersWindow("1m", at("2026-11-23T10:00:00Z"), asOf)).toBe(true);
    expect(isInNewUsersWindow("1m", at("2026-11-23T09:59:59.999Z"), asOf)).toBe(false);
  });

  it("clamp the day to the end of a shorter month and cross the year", () => {
    expect(newUsersSince("3m", at("2026-05-31T12:00:00Z")).toISOString()).toBe("2026-02-28T12:00:00.000Z");
    expect(newUsersSince("1m", at("2028-03-31T00:00:00Z")).toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(newUsersSince("6m", at("2027-02-15T08:30:00Z")).toISOString()).toBe("2026-08-15T08:30:00.000Z");
  });

  it("parse from the URL, anything unknown being the month", () => {
    expect(parseNewUsersWindow("3m")).toBe("3m");
    expect(parseNewUsersWindow("6m")).toBe("6m");
    expect(parseNewUsersWindow("12m")).toBe("1m");
    expect(parseNewUsersWindow(undefined)).toBe("1m");
    expect(parseNewUsersWindow(["3m"])).toBe("1m");
  });
});

describe("the New users tab and its URLs", () => {
  it("is a home tab only, and the window rides in ?joined= (the month has none)", () => {
    expect(feedTabsOf(ALL_POSTS)).toContain("new-users");
    expect(feedTabsOf({ kind: "community", name: "hive-1" })).not.toContain("new-users");
    expect(feedTabsOf({ kind: "topic", tag: "photo" })).not.toContain("new-users");
    expect(parseFeedTab(ALL_POSTS, "new-users")).toBe("new-users");
    expect(parseFeedTab({ kind: "community", name: "hive-1" }, "new-users")).toBe("hot");
    expect(routes.newUsersFeed()).toBe("/?sort=new-users");
    expect(routes.newUsersFeed("1m")).toBe("/?sort=new-users");
    expect(routes.newUsersFeed("3m")).toBe("/?sort=new-users&joined=3m");
    expect(routes.scopedFeed(ALL_POSTS, "new-users")).toBe("/?sort=new-users");
  });
});

let nextId = 1;
const post = (author: string, minutesAgo: number, community: string | null = "hive-1"): NewUsersCandidate => ({
  id: nextId++,
  author,
  community,
  createdAt: Date.UTC(2026, 11, 23, 10) - minutesAgo * 60_000,
});

describe("newUsersPage", () => {
  it("is newest first", () => {
    const candidates = [post("a", 30), post("b", 10), post("c", 20)];
    expect(newUsersPage(candidates, START_CAP_CURSOR, 10).items.map(({ id }) => id)).toEqual([candidates[1].id, candidates[2].id, candidates[0].id]);
  });

  it("caps one prolific author at two in any twenty, the rest waiting until they fit", () => {
    const prolific = Array.from({ length: 6 }, (_, index) => post("spammy", index));
    const others = Array.from({ length: 30 }, (_, index) => post(`user${index}`, 10 + index));
    const { items } = newUsersPage([...prolific, ...others], START_CAP_CURSOR, 20);
    const ids = new Set(prolific.map(({ id }) => id));
    expect(items.filter(({ id }) => ids.has(id))).toHaveLength(CAPS.perAuthor);
    expect(items).toHaveLength(20);
  });

  it("does not cap a community: newcomers in the same welcome community all show in order", () => {
    const sameCommunity = Array.from({ length: 10 }, (_, index) => post(`new${index}`, index, "hive-welcome"));
    const { items } = newUsersPage(sameCommunity, START_CAP_CURSOR, 10);
    expect(items.map(({ id }) => id)).toEqual(sameCommunity.map(({ id }) => id));
  });

  it("continues across pages through the cursor with no repeats and no gaps", () => {
    const candidates = [...Array.from({ length: 8 }, (_, index) => post("spammy", index)), ...Array.from({ length: 40 }, (_, index) => post(`u${index}`, 5 + index))];
    const seen: number[] = [];
    let cursor = START_CAP_CURSOR;
    for (let guard = 0; guard < 20; guard += 1) {
      const page = newUsersPage(candidates, cursor, 7);
      seen.push(...page.items.map(({ id }) => id));
      if (!page.hasMore) break;
      const encoded = encodeNewUsersCursor("3m", page.cursor);
      expect(encoded).not.toBeNull();
      cursor = decodeNewUsersCursor("3m", encoded) ?? START_CAP_CURSOR;
    }
    expect(new Set(seen).size).toBe(candidates.length);
    expect(seen).toHaveLength(candidates.length);
  });

  it("refuses a cursor from another window or a malformed one (= the first page)", () => {
    const page = newUsersPage([post("a", 1), post("b", 2)], START_CAP_CURSOR, 1);
    const encoded = encodeNewUsersCursor("1m", page.cursor);
    expect(decodeNewUsersCursor("1m", encoded)).not.toBeNull();
    expect(decodeNewUsersCursor("6m", encoded)).toBeNull();
    expect(decodeNewUsersCursor("1m", "garbage")).toBeNull();
    expect(decodeNewUsersCursor("1m", null)).toBeNull();
  });
});
