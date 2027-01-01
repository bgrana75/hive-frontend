import { beforeEach, describe, expect, it, vi } from "vitest";

import { rawBridgePost, rawBridgeReply, UNKNOWN_POST_MESSAGE } from "@/test/bridge-fixtures";

/**
 * Parity: what the reader's browser reads from public Hive API nodes (src/client-chain) is the DTO
 * the server renders from the same node answers (its HafSQL → Hive API fallback: HafSQL down, the
 * mirror not holding the post). Facts only our database has (likes, reblogs in our index, automated
 * accounts) are empty on both sides here; reputations come from the bridge's display score.
 */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined, updateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});
vi.mock("@/server/db", () => ({
  isDbConfigured: () => true,
  getDb: () => ({
    $queryRaw: async () => [],
    automatedAccount: { findMany: async () => [] },
    community: { findMany: async () => [{ name: "hive-105017", title: "HIVE CN", isNsfw: false }] },
  }),
}));
vi.mock("@/domain/like/like.data", () => ({ likeCounts: async () => new Map() }));
vi.mock("@/domain/reblog/reblog.data", async (importOriginal) => ({ ...(await importOriginal<object>()), reblogCounts: async () => new Map() }));
vi.mock("@/domain/user/author-reputation.data", async (importOriginal) => {
  const { rawReputationOf } = await import("@/domain/user/user");
  return { ...(await importOriginal<object>()), storedReputations: async (names: string[]) => new Map(names.map((name) => [name, BigInt(rawReputationOf(77.42))])) };
});
// One stand-in renderer on both sides: the real renderer's own parity (Node and jsdom) is content-renderer.parity / .browser.
const render = (body: string) => `<p>${body}</p>`;
vi.mock("@/domain/content/content-render", () => ({ getContentRenderer: async () => render }));
vi.mock("@/domain/content/content-renderer", () => ({ renderBody: render }));

const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { HiveRpcError } = await import("@/server/hive-rpc/client");
const { getPostPage } = await import("@/domain/post/post.data");
const { getComments } = await import("@/domain/comment/comment.data");
const { commentPageOf } = await import("@/domain/comment/comment-map");
const { COMMENT_SORTS } = await import("@/domain/comment/comment");
const { getSnapPage } = await import("@/domain/snap/snap.data");
const { readCommentTree, readPermalink } = await import("./reads");
const { HiveApiError } = await import("./hive-api");

const post = { author: "aafeng", permlink: "macbook" };
const replyA = rawBridgeReply("alice", "a", post, { created: "2026-12-20T09:20:00" });
const replyB = rawBridgeReply("bob", "b", post, { created: "2026-12-20T09:10:00" });
const replyA1 = rawBridgeReply("carol", "a1", { author: "alice", permlink: "a" }, { depth: 2, created: "2026-12-20T09:30:00" });
const root = rawBridgePost({ children: 3 });
const container = rawBridgePost({ author: "peak.snaps", permlink: "snaps-container", title: "Snaps", url: "/hive-1/@peak.snaps/snaps-container", children: 1 });
const snap = rawBridgeReply("dave", "snap-1", { author: "peak.snaps", permlink: "snaps-container" }, { url: "/hive-1/@peak.snaps/snaps-container#@dave/snap-1", body: "A snap", children: 1 });
const snapReply = rawBridgeReply("erin", "re-snap-1", { author: "dave", permlink: "snap-1" }, { url: "/hive-1/@peak.snaps/snaps-container#@erin/re-snap-1", depth: 2 });
const NODE: Record<string, Record<string, unknown>> = Object.fromEntries(
  [root, replyA, replyB, replyA1, container, snap, snapReply].map((p) => [`${p.author}/${p.permlink}`, p]),
);

/** The node's answer to a method, as the server's gateway and the browser's client both get it. */
function answer(method: string, params: { author: string; permlink: string }): unknown {
  if (method === "bridge.get_post") {
    const found = NODE[`${params.author}/${params.permlink}`];
    if (!found) throw Object.assign(new Error(UNKNOWN_POST_MESSAGE), { unknown: true });
    return found;
  }
  if (method === "bridge.get_discussion") return NODE;
  throw new Error(`unexpected ${method}`);
}

const browserApi = {
  call: async <T>(method: string, params: unknown, schema: { parse: (value: unknown) => T }) => {
    try {
      return schema.parse(answer(method, params as { author: string; permlink: string }));
    } catch (error) {
      if ((error as { unknown?: boolean }).unknown) throw new HiveApiError("unknown", UNKNOWN_POST_MESSAGE);
      throw error;
    }
  },
};

/** Timestamps of the read itself differ by milliseconds; everything else must match. */
const withoutReadTimes = (value: unknown) => JSON.parse(JSON.stringify(value, (key, v) => (key === "asOf" ? undefined : v)));

beforeEach(() => {
  m.query.mockReset().mockRejectedValue(new HafsqlUnavailableError());
  m.call.mockReset().mockImplementation(async (method: string, params: { author: string; permlink: string }, schema: { parse: (value: unknown) => unknown }) => {
    try {
      return schema.parse(answer(method, params));
    } catch (error) {
      if ((error as { unknown?: boolean }).unknown) throw new HiveRpcError("rpc", method, UNKNOWN_POST_MESSAGE, { code: -32602 });
      throw error;
    }
  });
});

describe("browser reads = server reads", () => {
  it("a root post", async () => {
    const server = await getPostPage("aafeng", "macbook");
    const browser = await readPermalink("aafeng", "macbook", browserApi);
    expect(browser?.kind).toBe("post");
    expect(withoutReadTimes(browser?.page)).toEqual(withoutReadTimes(server));
  });

  it("a reply's permalink: its root post, focused on it", async () => {
    const server = await getPostPage("carol", "a1");
    const browser = await readPermalink("carol", "a1", browserApi);
    expect(server?.focus).toEqual({ author: "carol", permlink: "a1" });
    expect(withoutReadTimes(browser?.page)).toEqual(withoutReadTimes(server));
  });

  it("a snap, and a reply in its thread (the snap, focused on the reply)", async () => {
    for (const [author, permlink] of [
      ["dave", "snap-1"],
      ["erin", "re-snap-1"],
    ]) {
      expect(await getPostPage(author, permlink)).toBeNull();
      const server = await getSnapPage(author, permlink);
      const browser = await readPermalink(author, permlink, browserApi);
      expect(server).not.toBeNull();
      expect(browser?.kind).toBe("snap");
      expect(withoutReadTimes(browser?.page)).toEqual(withoutReadTimes(server));
    }
  });

  it("an unknown permalink", async () => {
    expect(await getPostPage("aafeng", "nonexistent")).toBeNull();
    expect(await readPermalink("aafeng", "nonexistent", browserApi)).toBeNull();
  });

  it("the comment thread, in every order and page", async () => {
    const tree = await readCommentTree("aafeng", "macbook", browserApi);
    expect(tree).not.toBeNull();
    for (const sort of COMMENT_SORTS) {
      const server = await getComments("aafeng", "macbook", sort);
      expect(withoutReadTimes(commentPageOf(tree!, sort))).toEqual(withoutReadTimes(server));
    }
  });
});
