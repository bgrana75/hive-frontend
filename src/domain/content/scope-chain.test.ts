import { beforeEach, describe, expect, it, vi } from "vitest";

import { rawBridgePost } from "@/test/bridge-fixtures";

/**
 * A community's or topic's root posts past the mirror (`scopeChainPage`): hivemind's keys, then
 * the posts by key; `bridge.get_ranked_posts` when HafSQL cannot answer, mapped by the same lookup
 * mapper; and the cursor that continues either way.
 */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});

const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { bridgePostSchema } = await import("./bridge.data");
const { authorChainPage, bridgeListNext, bridgeListPage, scopeChainPage } = await import("./content.data");

/** The lookup row CHAIN_LOOKUP_SQL returns for a post (the fixture's, under another permlink). */
function lookupRow(permlink: string, created: string) {
  return {
    id: 137985005,
    author: "aafeng",
    permlink,
    parent_author: "",
    parent_permlink: "hive-105017",
    title: "Finally a MacBook",
    body: "Some words here.",
    category: "hive-105017",
    tags: ["cn", "work"],
    metadata: { app: "hiveblog/0.1", tags: ["cn", "work"], image: ["https://images.hive.blog/a.png"], format: "markdown" },
    created: new Date(created),
    last_edited: null,
    deleted: false,
    pending_payout_value: "7.896",
    payout: "0.000",
    root_author: "aafeng",
    root_permlink: permlink,
    children: 0,
    is_muted: false,
    muted_reasons: 0,
    is_hidden: false,
    role_id: null,
    is_grayed: false,
    listed: false,
  };
}

const community = { kind: "community", name: "hive-105017" } as const;
const fromTop = { beforeId: null, createdBefore: null, last: null };

beforeEach(() => {
  m.query.mockReset();
  m.call.mockReset();
});

describe("scopeChainPage from HafSQL", () => {
  it("reads one more key than shown, and continues before the last shown id, with its key", async () => {
    m.query
      .mockResolvedValueOnce([
        { id: 30, author: "aafeng", permlink: "a" },
        { id: 20, author: "aafeng", permlink: "b" },
        { id: 10, author: "aafeng", permlink: "c" },
      ])
      .mockResolvedValueOnce([lookupRow("a", "2026-12-20T09:00:00Z"), lookupRow("b", "2026-12-19T09:00:00Z")]);
    const page = (await scopeChainPage(community, fromTop, 2))!;
    expect(page.items.map(({ permlink }) => permlink)).toEqual(["a", "b"]);
    expect(page.next).toEqual({ beforeId: 20, createdBefore: null, last: { author: "aafeng", permlink: "b" } });
    const [sql, params] = m.query.mock.calls[0];
    expect(sql).toContain("community_id");
    expect(params).toEqual(["hive-105017", null, null, 3, null, null]);
  });

  it("ends when there is no key beyond the page", async () => {
    m.query.mockResolvedValueOnce([{ id: 30, author: "aafeng", permlink: "a" }]).mockResolvedValueOnce([lookupRow("a", "2026-12-20T09:00:00Z")]);
    expect((await scopeChainPage(community, fromTop, 2))!.next).toBeNull();
  });

  it("at the mirror's end: below the oldest post shown, found by its key (HafSQL resolves its id)", async () => {
    m.query.mockResolvedValueOnce([]);
    const createdBefore = new Date("2026-12-13T00:00:00Z");
    await scopeChainPage({ kind: "topic", tag: "photography" }, { beforeId: null, createdBefore, last: { author: "x", permlink: "y" } }, 20);
    const [sql, params] = m.query.mock.calls[0];
    expect(sql).toContain("hive_post_tags");
    expect(params).toEqual(["photography", null, "2026-12-13T00:00:00.000Z", 21, "x", "y"]);
  });
});

describe("scopeChainPage when HafSQL is down: bridge.get_ranked_posts", () => {
  it("one call after the last key (a full batch: hivemind refuses a limit above 20), mapped by the lookup mapper, continuing by key and time", async () => {
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    m.call.mockImplementation(async (method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) => {
      if (method !== "bridge.get_ranked_posts") throw new Error(`unexpected ${method}`);
      return schema.parse([
        rawBridgePost({ permlink: "start" }),
        rawBridgePost({ permlink: "p1", created: "2026-12-10T10:00:00" }),
        rawBridgePost({ permlink: "p2", created: "2026-12-09T10:00:00" }),
        rawBridgePost({ permlink: "p3", created: "2026-12-08T10:00:00" }),
      ]);
    });
    const page = (await scopeChainPage(community, { beforeId: 99, createdBefore: null, last: { author: "aafeng", permlink: "start" } }, 2))!;
    expect(m.call).toHaveBeenCalledWith(
      "bridge.get_ranked_posts",
      { sort: "created", tag: "hive-105017", limit: 20, start_author: "aafeng", start_permlink: "start" },
      expect.anything(),
      expect.anything(),
    );
    expect(page.items.map(({ permlink, source }) => [permlink, source])).toEqual([
      ["p1", "fallback"],
      ["p2", "fallback"],
    ]);
    expect(page.next).toEqual({ beforeId: null, createdBefore: new Date("2026-12-09T10:00:00Z"), last: { author: "aafeng", permlink: "p2" } });
  });
});

describe("bridgeListPage", () => {
  const post = (permlink: string, created: string, extra: Record<string, unknown> = {}) =>
    bridgePostSchema.parse(rawBridgePost({ permlink, created, ...extra }));

  it("drops the start key (nodes differ on repeating it), replies, and what is not older than the mirror's oldest", () => {
    const posts = [
      post("start", "2026-12-12T00:00:00"),
      post("reply", "2026-12-11T00:00:00", { depth: 1 }),
      post("newer", "2026-12-14T00:00:00"),
      post("older", "2026-12-11T00:00:00"),
    ];
    const kept = bridgeListPage(posts, { beforeId: null, createdBefore: new Date("2026-12-13T00:00:00Z"), last: { author: "aafeng", permlink: "start" } }, true);
    expect(kept.map(({ permlink }) => permlink)).toEqual(["older"]);
  });

  it("in a community read from the top, leaves out the pinned posts hivemind puts first", () => {
    const pinned = post("pinned", "2026-01-01T00:00:00", { stats: { gray: false, hide: false, is_pinned: true } });
    const plain = post("plain", "2026-12-11T00:00:00");
    expect(bridgeListPage([pinned, plain], fromTop, true).map(({ permlink }) => permlink)).toEqual(["plain"]);
    expect(bridgeListPage([pinned, plain], fromTop, false).map(({ permlink }) => permlink)).toEqual(["pinned", "plain"]);
  });
});

describe("bridgeListNext", () => {
  const post = (permlink: string, created = "2026-12-11T00:00:00") => bridgePostSchema.parse(rawBridgePost({ permlink, created }));
  const batchOf = (count: number) => Array.from({ length: count }, (_, index) => post(`p${index}`));
  const after = { beforeId: null, createdBefore: new Date("2026-12-13T00:00:00Z"), last: null };

  it("more kept than a page: after the last shown", () => {
    const batch = batchOf(20);
    expect(bridgeListNext(batch, batch, after, 2)).toEqual({ beforeId: null, createdBefore: batch[1].created, last: { author: "aafeng", permlink: "p1" } });
  });

  it("a full batch with fewer kept (filtered): after the batch's last post, the time bound kept", () => {
    const batch = batchOf(20);
    expect(bridgeListNext(batch, batch.slice(0, 5), after, 20)).toEqual({ ...after, last: { author: "aafeng", permlink: "p19" } });
  });

  it("a short batch: the list has ended", () => {
    const batch = batchOf(7);
    expect(bridgeListNext(batch, batch, after, 20)).toBeNull();
  });
});

describe("authorChainPage where the mirror ends", () => {
  it("starts strictly after the mirror's last item by its hivemind id (found by key), not by time alone", async () => {
    m.query.mockResolvedValueOnce([]);
    const createdBefore = new Date("2026-12-24T10:21:06Z");
    await authorChainPage("evertonwap", "post", { beforeId: null, createdBefore, last: { author: "evertonwap", permlink: "natal-de-40-c-como" } }, 20);
    const [sql, params] = m.query.mock.calls[0];
    expect(sql).toMatch(/hp\.id < COALESCE\(\$2::int, \(SELECT lp\.id FROM hivemind_app\.hive_posts lp[\s\S]*lpd\.permlink = \$5/);
    expect(params).toEqual(["evertonwap", null, "2026-12-24T10:21:06.000Z", 21, "natal-de-40-c-como"]);
  });

  it("snaps and replies pass the key as $7, after the scan budget and the containers", async () => {
    m.query.mockResolvedValueOnce([]);
    await authorChainPage("evertonwap", "snap", { beforeId: 99, createdBefore: null, last: null }, 10);
    const [sql, params] = m.query.mock.calls[0];
    expect(sql).toContain("lpd.permlink = $7");
    expect(params[1]).toBe(99);
    expect(params[6]).toBeNull();
  });

  it("another author's key is never used as this author's start", async () => {
    m.query.mockResolvedValueOnce([]);
    await authorChainPage("evertonwap", "post", { beforeId: null, createdBefore: null, last: { author: "someone", permlink: "x" } }, 5);
    expect(m.query.mock.calls[0][1][4]).toBeNull();
  });
});
