import { describe, expect, it } from "vitest";

import { FOLLOW_CUSTOM_ID } from "@/domain/user/follow";

import {
  parseRebloggersCursor,
  isOwnReblog,
  parseReblogOperation,
  planReblogChanges,
  REBLOG_CUSTOM_ID,
  REBLOG_INDEXED_IDS,
  reblogInputSchema,
  reblogKey,
  reblogOperation,
  rebloggedByOf,
  rebloggersCursor,
  shownReblogCount,
  type ReblogOperation,
} from "./reblog";

const at = new Date("2026-12-23T10:00:00Z");
const raw = (json: unknown, auths: unknown = ["alice"], id = "100") => ({ id, timestamp: at, requiredPostingAuths: auths, json: typeof json === "string" ? json : JSON.stringify(json) });
const op = (opId: string, undo = false, account = "alice", permlink = "p"): ReblogOperation => ({ opId, timestamp: at, account, author: "bob", permlink, undo });

describe("reblogOperation", () => {
  it("is condenser's custom_json under the follow id, signed by the acting account's posting key", () => {
    expect(REBLOG_CUSTOM_ID).toBe(FOLLOW_CUSTOM_ID);
    expect(reblogOperation("alice", { author: "bob", permlink: "p", reblog: true })).toEqual([
      "custom_json",
      { required_auths: [], required_posting_auths: ["alice"], id: "follow", json: '["reblog",{"account":"alice","author":"bob","permlink":"p"}]' },
    ]);
  });

  it("undoes with delete: \"delete\"", () => {
    const [, body] = reblogOperation("alice", { author: "bob", permlink: "p", reblog: false });
    expect(JSON.parse(body.json)).toEqual(["reblog", { account: "alice", author: "bob", permlink: "p", delete: "delete" }]);
  });

  it("accepts only a valid post key and a boolean", () => {
    expect(reblogInputSchema.safeParse({ author: "bob", permlink: "p", reblog: true }).success).toBe(true);
    expect(reblogInputSchema.safeParse({ author: "Bob!", permlink: "p", reblog: true }).success).toBe(false);
    expect(reblogInputSchema.safeParse({ author: "bob", permlink: "p" }).success).toBe(false);
  });
});

describe("parseReblogOperation", () => {
  it("reads a reblog and an undo, from either id", () => {
    expect(REBLOG_INDEXED_IDS).toEqual(["follow", "reblog"]);
    expect(parseReblogOperation(raw(["reblog", { account: "alice", author: "bob", permlink: "p" }]))).toEqual(op("100"));
    expect(parseReblogOperation(raw(["reblog", { account: "alice", author: "bob", permlink: "p", delete: "delete" }]))).toEqual(op("100", true));
  });

  it("ignores other extra fields (hivemind does)", () => {
    expect(parseReblogOperation(raw(["reblog", { account: "alice", author: "bob", permlink: "p", app: "x" }]))).toEqual(op("100"));
  });

  it.each([
    ["not JSON", "{"],
    ["a follow", ["follow", { follower: "alice", following: "bob", what: ["blog"] }]],
    ["a bare object", { account: "alice", author: "bob", permlink: "p" }],
    ["three elements", ["reblog", { account: "alice", author: "bob", permlink: "p" }, 1]],
    ["a non-object body", ["reblog", "alice"]],
    ["a missing permlink", ["reblog", { account: "alice", author: "bob" }]],
    ["an empty author", ["reblog", { account: "alice", author: "", permlink: "p" }]],
    ["someone else's name", ["reblog", { account: "carol", author: "bob", permlink: "p" }]],
  ])("drops %s", (_name, json) => {
    expect(parseReblogOperation(raw(json))).toBeNull();
  });

  it("keeps a reblog of one's own post (a community post put on its author's blog)", () => {
    expect(parseReblogOperation(raw(["reblog", { account: "alice", author: "alice", permlink: "p" }]))).toMatchObject({ account: "alice", author: "alice", undo: false });
    expect(isOwnReblog({ account: "alice", author: "alice" })).toBe(true);
    expect(isOwnReblog({ account: "alice", author: "bob" })).toBe(false);
  });

  it("drops an operation not signed by exactly the reblogging account", () => {
    const json = ["reblog", { account: "alice", author: "bob", permlink: "p" }];
    expect(parseReblogOperation(raw(json, ["alice", "carol"]))).toBeNull();
    expect(parseReblogOperation(raw(json, []))).toBeNull();
    expect(parseReblogOperation(raw(json, "alice"))).toBeNull();
  });
});

describe("planReblogChanges", () => {
  it("inserts a new reblog and deletes an undone one", () => {
    const stored = new Set([reblogKey("alice", "bob", "old")]);
    expect(planReblogChanges([op("1"), op("2", true, "alice", "old")], stored)).toEqual({
      inserts: [{ account: "alice", author: "bob", permlink: "p", opId: "1", rebloggedAt: at }],
      deletes: [{ account: "alice", author: "bob", permlink: "old" }],
    });
  });

  it("keeps the latest operation per key, in chain order whatever the input order", () => {
    expect(planReblogChanges([op("20", true), op("10")], new Set())).toEqual({ inserts: [], deletes: [] });
    expect(planReblogChanges([op("20"), op("10", true)], new Set()).inserts).toHaveLength(1);
    // Ids past 2^53 compare as numbers, not text.
    expect(planReblogChanges([op("9007199254740993"), op("10000000000000000", true)], new Set()).inserts).toHaveLength(0);
  });

  it("a repeated reblog keeps the stored one; an undo of nothing changes nothing", () => {
    expect(planReblogChanges([op("5")], new Set([reblogKey("alice", "bob", "p")]))).toEqual({ inserts: [], deletes: [] });
    expect(planReblogChanges([op("5", true)], new Set())).toEqual({ inserts: [], deletes: [] });
  });
});

describe("rebloggedByOf", () => {
  it("names the first reblogger and counts the others", () => {
    expect(rebloggedByOf(["bob", "carol", "dave"], false)).toMatchObject({ by: { name: "bob" }, others: 2 });
    expect(rebloggedByOf(["bob"], false)).toMatchObject({ by: { name: "bob" }, others: 0 });
  });

  it("shows no line for a post that is in the feed on its own, or that nobody reblogged", () => {
    expect(rebloggedByOf(["bob"], true)).toBeUndefined();
    expect(rebloggedByOf(null, false)).toBeUndefined();
    expect(rebloggedByOf([], false)).toBeUndefined();
  });
});

describe("shownReblogCount", () => {
  it("adds the viewer's own change against what their state said", () => {
    expect(shownReblogCount(4, false, true)).toBe(5);
    expect(shownReblogCount(4, true, false)).toBe(3);
    expect(shownReblogCount(4, true, true)).toBe(4);
    expect(shownReblogCount(4, null, true)).toBe(5);
  });

  it("never goes below zero, and has no count for a post outside the index", () => {
    expect(shownReblogCount(0, true, false)).toBe(0);
    expect(shownReblogCount(null, false, true)).toBeNull();
  });
});

describe("the rebloggers cursor", () => {
  it("round-trips the time and account", () => {
    const cursor = rebloggersCursor({ reblogger: { name: "bob" } as never, rebloggedAt: "2026-12-23T10:00:00.000Z" });
    expect(parseRebloggersCursor(cursor)).toEqual({ rebloggedAt: "2026-12-23T10:00:00.000Z", account: "bob" });
    expect(parseRebloggersCursor("junk")).toBeNull();
  });
});
