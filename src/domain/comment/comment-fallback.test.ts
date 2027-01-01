import { beforeEach, describe, expect, it, vi } from "vitest";

import { rawBridgePost, rawBridgeReply } from "@/test/bridge-fixtures";
/** A post's comment thread with its Hive API fallback (bridge.get_post, then bridge.get_discussion). */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});
vi.mock("@/server/db", () => ({ getDb: () => ({ automatedAccount: { findMany: async () => [] } }) }));
vi.mock("@/domain/like/like.data", () => ({ likeCounts: async () => new Map() }));
vi.mock("@/domain/content/content-render", () => ({ getContentRenderer: async () => (body: string) => `<p>${body}</p>` }));

const { HafsqlReservedError, HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { HiveRpcError } = await import("@/server/hive-rpc/client");
const { COMMENT_FETCH_LIMIT } = await import("./comment");
const { bridgeThread, getComments } = await import("./comment.data");

const post = { author: "aafeng", permlink: "macbook" };
const replyA = rawBridgeReply("alice", "a", post, { created: "2026-12-20T09:20:00" });
const replyB = rawBridgeReply("bob", "b", post, { created: "2026-12-20T09:10:00" });
const replyA1 = rawBridgeReply("carol", "a1", { author: "alice", permlink: "a" }, { depth: 2, created: "2026-12-20T09:30:00" });

/** The node's answers: get_post for the anchor, get_discussion for the thread. */
function node(anchor: Record<string, unknown>, discussion: Record<string, unknown>[]) {
  m.call.mockImplementation(async (method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) => {
    if (method === "bridge.get_post") return schema.parse(anchor);
    if (method === "bridge.get_discussion") return schema.parse(Object.fromEntries(discussion.map((p) => [`${p.author}/${p.permlink}`, p])));
    throw new Error(`unexpected ${method}`);
  });
}

/** The same thread as HafSQL's walk returns it. */
const hafsqlThread = [
  { id: 1, author: "aafeng", permlink: "macbook", parent_author: "", parent_permlink: "hive-105017", level: 0, body: null, children: 3, created: new Date("2026-12-20T09:09:00Z") },
  { id: 2, author: "bob", permlink: "b", parent_author: "aafeng", parent_permlink: "macbook", level: 1, body: "Reply by bob", children: 0, created: new Date("2026-12-20T09:10:00Z") },
  { id: 3, author: "alice", permlink: "a", parent_author: "aafeng", parent_permlink: "macbook", level: 1, body: "Reply by alice", children: 1, created: new Date("2026-12-20T09:20:00Z") },
  { id: 4, author: "carol", permlink: "a1", parent_author: "alice", parent_permlink: "a", level: 2, body: "Reply by carol", children: 0, created: new Date("2026-12-20T09:30:00Z") },
].map((row) => ({
  ...row,
  last_edited: null,
  pending_payout_value: "0.000",
  payout: "0.000",
  depth: row.level,
  net_rshares: "0",
  is_muted: false,
  muted_reasons: 0,
  is_hidden: false,
  role_id: null,
  is_grayed: false,
  listed: false,
}));

beforeEach(() => {
  m.query.mockReset();
  m.call.mockReset();
});

describe("bridgeThread", () => {
  it("walks the discussion breadth first from the anchor, oldest sibling first, with levels", async () => {
    node(rawBridgePost({ children: 3 }), [rawBridgePost({ children: 3 }), replyA, replyB, replyA1]);
    const { rows, degraded } = await bridgeThread("aafeng", "macbook");
    expect(degraded).toBe(false);
    expect(rows.map(({ permlink, level }) => [permlink, level])).toEqual([
      ["macbook", 0],
      ["b", 1],
      ["a", 1],
      ["a1", 2],
    ]);
    expect(rows[0].body).toBeNull();
  });

  it("does not ask for the discussion of a post without replies", async () => {
    node(rawBridgePost({ children: 0 }), []);
    expect((await bridgeThread("aafeng", "macbook")).rows).toHaveLength(1);
    expect(m.call).toHaveBeenCalledTimes(1);
  });

  it("never asks a public node for a thread larger than HafSQL would read: the anchor alone, degraded", async () => {
    node(rawBridgePost({ children: COMMENT_FETCH_LIMIT + 1 }), []);
    const { rows, degraded } = await bridgeThread("aafeng", "macbook");
    expect(degraded).toBe(true);
    expect(rows).toHaveLength(1);
    expect(m.call).toHaveBeenCalledTimes(1);
  });

  it("an unknown post is an empty thread", async () => {
    m.call.mockRejectedValue(new HiveRpcError("rpc", "bridge.get_post", "Post aafeng/x does not exist", { code: -32602 }));
    expect(await bridgeThread("aafeng", "x")).toEqual({ rows: [], degraded: false });
  });
});

describe("getComments with the Hive API fallback", () => {
  const shape = (page: Awaited<ReturnType<typeof getComments>>) =>
    page?.threads.map(({ author, permlink, depth, children }) => ({ author: author.name, permlink, depth, children: children.map((c) => c.permlink) }));

  it("HafSQL answers: its thread, no node asked", async () => {
    m.query.mockResolvedValue(hafsqlThread);
    const page = await getComments("aafeng", "macbook", "new");
    expect(page?.total).toBe(3);
    expect(m.call).not.toHaveBeenCalled();
  });

  it("HafSQL down: the same thread shape from the Hive API, not degraded", async () => {
    m.query.mockResolvedValueOnce(hafsqlThread);
    const primary = await getComments("aafeng", "macbook", "old");
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    node(rawBridgePost({ children: 3 }), [replyA, replyB, replyA1]);
    const fallback = await getComments("aafeng", "macbook", "old");
    expect(shape(fallback)).toEqual(shape(primary));
    expect(fallback?.total).toBe(primary?.total);
    expect(fallback?.degraded).toBeUndefined();
  });

  it("both down, or HafSQL reserved (anonymous) and the Hive API failing: an empty thread marked degraded, not an error", async () => {
    for (const error of [new HafsqlUnavailableError(), new HafsqlReservedError()]) {
      m.query.mockRejectedValue(error);
      m.call.mockRejectedValue(new HiveRpcError("busy", "bridge.get_post", "no node has room"));
      const page = await getComments("aafeng", "macbook", "new");
      expect(page).toMatchObject({ degraded: true });
      expect(page?.threads).toEqual([]);
    }
  });

  it("any other error still reaches the page's error boundary", async () => {
    m.query.mockRejectedValue(new Error("syntax error at or near"));
    await expect(getComments("aafeng", "macbook", "new")).rejects.toThrow("syntax error");
  });

  it("a comment published a moment ago: its own page reads its thread from the Hive API", async () => {
    m.query.mockResolvedValue([]);
    node(rawBridgeReply("alice", "a", post, { children: 0 }), []);
    const page = await getComments("alice", "a", "new");
    expect(page?.threads.map(({ permlink }) => permlink)).toEqual(["a"]);
  });
});
