import { describe, expect, it } from "vitest";

import { contentKey } from "@/domain/content/content";
import type { RawCustomJsonOperation } from "@/lib/hive-operations";

import {
  compareOpIds,
  decodeLikedCursor,
  encodeLikedCursor,
  likeKey,
  parseLikeOperation,
  planLikeChanges,
  type LikeOperation,
} from "./like";

/**
 * Test vectors for docs/LIKES_SPEC.md §3: sample operations and the state they must produce.
 * Op ids are realistic (beyond Number.MAX_SAFE_INTEGER); chain order is id order.
 */

const BASE_ID = BigInt("483907067522842632");
const T0 = new Date("2026-12-19T12:00:00Z");

let sequence = 0;
function raw(
  json: unknown,
  { auths = ["alice"], at = T0, id }: { auths?: unknown; at?: Date; id?: string } = {},
): RawCustomJsonOperation {
  sequence += 1;
  return {
    id: id ?? (BASE_ID + BigInt(sequence)).toString(),
    timestamp: at,
    requiredPostingAuths: auths,
    json: typeof json === "string" ? json : JSON.stringify(json),
  };
}

const like = (body: Record<string, unknown>, options?: Parameters<typeof raw>[1]) =>
  raw(["like", { account: "alice", author: "bob", permlink: "post", ...body }], options);
const unlike = (body: Record<string, unknown>, options?: Parameters<typeof raw>[1]) =>
  raw(["unlike", { account: "alice", author: "bob", permlink: "post", ...body }], options);

const parse = (...operations: RawCustomJsonOperation[]) =>
  operations.map(parseLikeOperation).filter((operation): operation is LikeOperation => operation !== null);

/** Every target in these tests exists from an hour before T0. */
const existing = (...targets: [string, string][]) =>
  new Map(targets.map(([author, permlink]) => [contentKey(author, permlink), new Date(T0.getTime() - 3_600_000)]));

const BOB_POST = existing(["bob", "post"]);

describe("parseLikeOperation (LIKES_SPEC §3 rules 1, 2, 4, 5)", () => {
  it("accepts a like and an unlike", () => {
    expect(parseLikeOperation(like({}))).toMatchObject({
      action: "like",
      account: "alice",
      author: "bob",
      permlink: "post",
      app: null,
    });
    expect(parseLikeOperation(unlike({}))?.action).toBe("unlike");
  });

  it("keeps the op id exactly, as text", () => {
    const id = "483907067522842633";
    expect(parseLikeOperation(like({}, { id }))?.opId).toBe(id);
  });

  it("rule 1: ignores malformed json, wrong shapes and unknown actions", () => {
    for (const json of [
      "{not json",
      "",
      "null",
      '"like"',
      JSON.stringify({ account: "alice", author: "bob", permlink: "post" }),
      JSON.stringify(["like"]),
      JSON.stringify(["like", { account: "alice", author: "bob", permlink: "post" }, "extra"]),
      JSON.stringify(["like", ["alice", "bob", "post"]]),
      JSON.stringify(["like", null]),
      JSON.stringify(["Like", { account: "alice", author: "bob", permlink: "post" }]),
      JSON.stringify(["dislike", { account: "alice", author: "bob", permlink: "post" }]),
      JSON.stringify(["react", { account: "alice", author: "bob", permlink: "post", type: "heart" }]),
    ]) {
      expect(parseLikeOperation(raw(json)), json).toBeNull();
    }
  });

  it("rule 2: account must be the single required posting authority", () => {
    expect(parseLikeOperation(like({}, { auths: ["mallory"] }))).toBeNull();
    expect(parseLikeOperation(like({}, { auths: ["alice", "mallory"] }))).toBeNull();
    expect(parseLikeOperation(like({}, { auths: [] }))).toBeNull();
    expect(parseLikeOperation(like({}, { auths: null }))).toBeNull();
    expect(parseLikeOperation(like({ account: "mallory" }))).toBeNull();
  });

  it("rule 3 (shape): account, author and permlink are non-empty strings", () => {
    expect(parseLikeOperation(like({ author: "" }))).toBeNull();
    expect(parseLikeOperation(like({ permlink: 42 }))).toBeNull();
    expect(parseLikeOperation(like({ author: undefined }))).toBeNull();
    expect(parseLikeOperation(like({ account: ["alice"] }))).toBeNull();
  });

  it("rule 4: keeps a valid app, treats a missing or malformed app as absent", () => {
    expect(parseLikeOperation(like({ app: "example/1.0" }))?.app).toBe("example/1.0");
    expect(parseLikeOperation(like({ app: "x".repeat(64) }))?.app).toBe("x".repeat(64));
    for (const app of ["x".repeat(65), 7, { name: "example" }, null]) {
      const operation = parseLikeOperation(like({ app }));
      expect(operation, String(app)).not.toBeNull();
      expect(operation?.app).toBeNull();
    }
  });

  it("rule 5: ignores unknown extra fields", () => {
    expect(parseLikeOperation(like({ weight: 100, emoji: "❤", nested: { a: 1 } }))).toMatchObject({
      action: "like",
      account: "alice",
    });
  });
});

describe("planLikeChanges (LIKES_SPEC §3 state rules)", () => {
  it("stores a new like and counts it", () => {
    const changes = planLikeChanges(parse(like({ app: "example/1.0" })), BOB_POST, new Set());
    expect(changes.inserts).toEqual([
      expect.objectContaining({ account: "alice", author: "bob", permlink: "post", app: "example/1.0", likedAt: T0 }),
    ]);
    expect(changes.deletes).toEqual([]);
    expect([...changes.countDeltas.values()]).toEqual([{ author: "bob", permlink: "post", delta: 1 }]);
  });

  it("an unlike removes a stored like", () => {
    const changes = planLikeChanges(parse(unlike({})), BOB_POST, new Set([likeKey("alice", "bob", "post")]));
    expect(changes.deletes).toEqual([{ account: "alice", author: "bob", permlink: "post" }]);
    expect([...changes.countDeltas.values()]).toEqual([{ author: "bob", permlink: "post", delta: -1 }]);
  });

  it("an unlike without a like changes nothing", () => {
    const changes = planLikeChanges(parse(unlike({})), BOB_POST, new Set());
    expect(changes).toEqual({ inserts: [], deletes: [], countDeltas: new Map() });
  });

  it("repeating a like changes nothing, in the same page or after a stored like", () => {
    const repeated = planLikeChanges(parse(like({}), like({}), like({})), BOB_POST, new Set());
    expect(repeated.inserts).toHaveLength(1);
    expect(repeated.countDeltas.get(contentKey("bob", "post"))?.delta).toBe(1);

    const alreadyLiked = planLikeChanges(parse(like({})), BOB_POST, new Set([likeKey("alice", "bob", "post")]));
    expect(alreadyLiked).toEqual({ inserts: [], deletes: [], countDeltas: new Map() });
  });

  it("the latest operation in chain order wins, within a page and within a block", () => {
    // Same block (same timestamp), positions in id order: like, unlike, like.
    const [a, b, c] = [like({}), unlike({}), like({ app: "last/1" })];
    const changes = planLikeChanges(parse(c, a, b), BOB_POST, new Set());
    expect(changes.inserts).toEqual([expect.objectContaining({ opId: c.id, app: "last/1" })]);

    const unlikedLast = planLikeChanges(parse(like({}), unlike({})), BOB_POST, new Set());
    expect(unlikedLast).toEqual({ inserts: [], deletes: [], countDeltas: new Map() });
  });

  it("like then unlike of a stored like removes it once", () => {
    const changes = planLikeChanges(
      parse(like({}), unlike({})),
      BOB_POST,
      new Set([likeKey("alice", "bob", "post")]),
    );
    expect(changes.deletes).toHaveLength(1);
    expect(changes.countDeltas.get(contentKey("bob", "post"))?.delta).toBe(-1);
  });

  it("rule 3: ignores operations on a target that does not exist, or did not exist yet", () => {
    const missing = planLikeChanges(parse(like({ permlink: "nope" })), BOB_POST, new Set());
    expect(missing.inserts).toEqual([]);

    const later = new Map([[contentKey("bob", "post"), new Date(T0.getTime() + 1_000)]]);
    expect(planLikeChanges(parse(like({})), later, new Set()).inserts).toEqual([]);

    const sameTime = new Map([[contentKey("bob", "post"), T0]]);
    expect(planLikeChanges(parse(like({})), sameTime, new Set()).inserts).toHaveLength(1);
  });

  it("an invalid unlike does not remove a valid like", () => {
    const stored = new Set([likeKey("alice", "bob", "post")]);
    const operations = parse(
      unlike({}, { auths: ["mallory"] }), // wrong account (rule 2)
      raw('["unlike", {"account": "alice"'), // malformed (rule 1)
    );
    expect(planLikeChanges(operations, BOB_POST, stored)).toEqual({
      inserts: [],
      deletes: [],
      countDeltas: new Map(),
    });
  });

  it("keeps accounts and targets apart, and allows self-likes", () => {
    const targets = existing(["bob", "post"], ["carol", "post"], ["alice", "mine"]);
    const changes = planLikeChanges(
      parse(
        like({}),
        like({ account: "dave" }, { auths: ["dave"] }),
        like({ author: "carol" }),
        like({ author: "alice", permlink: "mine" }),
      ),
      targets,
      new Set(),
    );
    expect(changes.inserts).toHaveLength(4);
    expect(changes.countDeltas.get(contentKey("bob", "post"))?.delta).toBe(2);
    expect(changes.countDeltas.get(contentKey("carol", "post"))?.delta).toBe(1);
    expect(changes.countDeltas.get(contentKey("alice", "mine"))?.delta).toBe(1);
  });

  it("orders op ids numerically beyond Number precision", () => {
    expect(compareOpIds("483907067522842633", "483907067522842632")).toBe(1);
    expect(compareOpIds("99", "100")).toBe(-1);
    expect(compareOpIds("100", "100")).toBe(0);
  });
});

describe("liked cursor", () => {
  it("round-trips and rejects malformed input", () => {
    const cursor = { likedAt: "2026-12-20T09:00:00.000Z", author: "alice", permlink: "my-post" };
    expect(decodeLikedCursor(encodeLikedCursor(cursor))).toEqual(cursor);
    for (const value of ["", "x", encodeLikedCursor({ ...cursor, author: "A!" }), "a".repeat(600), null]) expect(decodeLikedCursor(value)).toBeNull();
  });
});
