import { beforeEach, describe, expect, it, vi } from "vitest";

import { rawBridgePost, rawBridgeReply, UNKNOWN_POST_MESSAGE } from "@/test/bridge-fixtures";
/**
 * Content by key with its Hive API fallback (`chainContentByKeys` / `chainContentByKey`): HafSQL
 * first; bridge.get_post when HafSQL is down or, for one key, does not have it yet.
 */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});

const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { HiveRpcError } = await import("@/server/hive-rpc/client");
const { bridgePostSchema } = await import("./bridge.data");
const { bridgeLookupRow, chainContentByKey, chainContentByKeys } = await import("./content.data");

/** The HafSQL lookup row for the fixture post, as CHAIN_LOOKUP_SQL returns it. */
const hafsqlRow = {
  id: 137985005,
  author: "aafeng",
  permlink: "macbook",
  parent_author: "",
  parent_permlink: "hive-105017",
  title: "Finally a MacBook",
  body: "Some words here.",
  category: "hive-105017",
  tags: ["cn", "work"],
  metadata: { app: "hiveblog/0.1", tags: ["cn", "work"], image: ["https://images.hive.blog/a.png"], format: "markdown" },
  created: new Date("2026-12-20T09:09:00Z"),
  last_edited: null,
  deleted: false,
  pending_payout_value: "7.896",
  payout: "0.000",
  root_author: "aafeng",
  root_permlink: "macbook",
  children: 0,
  is_muted: false,
  muted_reasons: 0,
  is_hidden: false,
  role_id: null,
  is_grayed: false,
  listed: false,
};

/** The bridge answers by method; get_post looks the key up in `posts`. */
function bridgeAnswers(posts: Record<string, Record<string, unknown>>) {
  m.call.mockImplementation(async (method: string, params: { author: string; permlink: string }, schema: { parse: (value: unknown) => unknown }) => {
    if (method !== "bridge.get_post") throw new Error(`unexpected ${method}`);
    const post = posts[`${params.author}/${params.permlink}`];
    if (!post) throw new HiveRpcError("rpc", method, UNKNOWN_POST_MESSAGE, { code: -32602 });
    return schema.parse(post);
  });
}

beforeEach(() => {
  m.query.mockReset();
  m.call.mockReset();
});

describe("chainContentByKeys with the Hive API fallback", () => {
  it("HafSQL answers: its rows, the Hive API is never asked", async () => {
    m.query.mockResolvedValue([hafsqlRow]);
    const found = await chainContentByKeys([{ author: "aafeng", permlink: "macbook" }]);
    expect(found.get("aafeng/macbook")?.source).toBe("primary");
    expect(m.call).not.toHaveBeenCalled();
  });

  it("HafSQL down: the same ChainContent from bridge.get_post (only the stand-in id and the source differ)", async () => {
    m.query.mockResolvedValueOnce([hafsqlRow]);
    const primary = (await chainContentByKeys([{ author: "aafeng", permlink: "macbook" }])).get("aafeng/macbook");

    m.query.mockRejectedValue(new HafsqlUnavailableError());
    bridgeAnswers({ "aafeng/macbook": rawBridgePost() });
    const fallback = (await chainContentByKeys([{ author: "aafeng", permlink: "macbook" }])).get("aafeng/macbook");

    expect(fallback?.source).toBe("fallback");
    expect(fallback?.record?.sourceId).toBeLessThan(0);
    const comparable = (content: typeof primary) => ({ ...content, source: null, record: { ...content?.record, sourceId: null } });
    expect(comparable(fallback)).toEqual(comparable(primary));
  });

  it("a reply read from the bridge names its thread's root (from its url)", async () => {
    const reply = bridgePostSchema.parse(rawBridgeReply("davidke20", "re-1", { author: "aafeng", permlink: "macbook" }));
    expect(bridgeLookupRow(reply, { author: "aafeng", permlink: "macbook" })).toMatchObject({
      parent_author: "aafeng",
      parent_permlink: "macbook",
      root_author: "aafeng",
      root_permlink: "macbook",
    });
  });

  it("both down: HafSQL's error (the page keeps its error state)", async () => {
    const outage = new HafsqlUnavailableError();
    m.query.mockRejectedValue(outage);
    m.call.mockRejectedValue(new HiveRpcError("unavailable", "bridge.get_post", "no node answered"));
    await expect(chainContentByKeys([{ author: "aafeng", permlink: "macbook" }])).rejects.toBe(outage);
  });

  it("a wrong-SQL error is not hidden behind the fallback", async () => {
    const bug = Object.assign(new Error('column "nope" does not exist'), { code: "42703" });
    m.query.mockRejectedValue(bug);
    await expect(chainContentByKeys([{ author: "aafeng", permlink: "macbook" }])).rejects.toBe(bug);
    expect(m.call).not.toHaveBeenCalled();
  });
});

describe("chainContentByKey: content published a moment ago", () => {
  it("HafSQL does not have it yet: read from the Hive API", async () => {
    m.query.mockResolvedValue([]);
    bridgeAnswers({ "aafeng/macbook": rawBridgePost() });
    const found = await chainContentByKey("aafeng", "macbook");
    expect(found).toMatchObject({ author: "aafeng", permlink: "macbook", source: "fallback" });
  });

  it("neither has it: null", async () => {
    m.query.mockResolvedValue([]);
    bridgeAnswers({});
    expect(await chainContentByKey("aafeng", "nonexistent")).toBeNull();
  });

  it("a batch (likes, profile tabs) does not ask the Hive API for keys HafSQL lacks", async () => {
    m.query.mockResolvedValue([]);
    expect((await chainContentByKeys([{ author: "aafeng", permlink: "gone" }])).size).toBe(0);
    expect(m.call).not.toHaveBeenCalled();
  });
});
