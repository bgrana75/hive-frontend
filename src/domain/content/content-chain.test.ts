import { beforeEach, describe, expect, it, vi } from "vitest";

import { rawBridgePost } from "@/test/bridge-fixtures";

/**
 * The ingest's chain source writes the SAME mirror rows as the HafSQL path: a bridge post goes
 * through `bridgeLookupRow` and the one mapper `toContentRecord`; only the id differs (a stand-in
 * until HafSQL rewrites it). docs/INGEST.md §9.
 */

const m = vi.hoisted(() => ({ query: vi.fn(), call: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("@/server/hive-rpc", async () => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return { HiveRpcError, hiveRpc: { call: m.call } };
});

const { bridgePostSchema } = await import("./bridge.data");
const { bridgeMirrorRow, replyScanStart, toContentRecord, writeChainContent } = await import("./content.data");
const { moderationOfFacts } = await import("./moderation.data");

/** comments_table + hivemind facts for the fixture post, as the HafSQL ingest reads them. */
const hafsqlPost = {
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
};

const snapMetadata = { app: "peakd/2026.12.9", tags: ["hive-140877", "snaps"], image: ["https://files.peakd.com/a.png"] };
const snapBody = "![PENUP.png](https://files.peakd.com/a.png) drawing for the contest #art";

/** A peak.snaps snap as bridge.get_post returns it (shape from api.hive.blog, 2026-12-23). */
const bridgeSnap = rawBridgePost({
  url: "/hive-124838/@peak.snaps/snap-container-1798012080#@jadung/re-peaksnaps-tqi9jz",
  author: "jadung",
  permlink: "re-peaksnaps-tqi9jz",
  parent_author: "peak.snaps",
  parent_permlink: "snap-container-1798012080",
  depth: 1,
  title: "RE: Snaps Container // 12/23/2026, 7:48:00 AM",
  body: snapBody,
  category: "hive-124838",
  community: "hive-124838",
  created: "2026-12-23T15:55:12",
  updated: "2026-12-23T15:56:15",
  json_metadata: snapMetadata,
  is_paidout: false,
  payout: 0.021,
  pending_payout_value: "0.021 HBD",
});

const hafsqlSnap = {
  id: 138100000,
  author: "jadung",
  permlink: "re-peaksnaps-tqi9jz",
  parent_author: "peak.snaps",
  parent_permlink: "snap-container-1798012080",
  title: "RE: Snaps Container // 12/23/2026, 7:48:00 AM",
  body: snapBody,
  category: "hive-124838",
  tags: ["hive-140877", "snaps"],
  metadata: snapMetadata,
  created: new Date("2026-12-23T15:55:12Z"),
  last_edited: new Date("2026-12-23T15:56:15Z"),
  deleted: false,
  pending_payout_value: "0.021",
  payout: "0.000",
};

const withoutId = <T extends { sourceId: number }>(record: T | null | undefined) => (record ? { ...record, sourceId: null } : record);

describe("mapper parity: same content, same mirror row from either source", () => {
  it("a community post", () => {
    const fromBridge = bridgeMirrorRow(bridgePostSchema.parse(rawBridgePost()));
    expect(fromBridge?.record.sourceId).toBeLessThan(0);
    expect(withoutId(fromBridge?.record)).toEqual(withoutId(toContentRecord(hafsqlPost)));
    expect(fromBridge?.record).toMatchObject({ kind: "POST", community: "hive-105017", tags: ["cn", "work"], app: "hiveblog/0.1" });
  });

  it("a snap: container detection, its community tag, no title, the edit time", () => {
    const fromBridge = bridgeMirrorRow(bridgePostSchema.parse(bridgeSnap));
    expect(withoutId(fromBridge?.record)).toEqual(withoutId(toContentRecord(hafsqlSnap)));
    expect(fromBridge?.record).toMatchObject({
      kind: "SNAP",
      title: "",
      parentAuthor: "peak.snaps",
      snapCommunity: "hive-140877",
      editedAt: new Date("2026-12-23T15:56:15Z"),
    });
  });

  it("an ordinary reply is not a mirror row", () => {
    const reply = rawBridgePost({ parent_author: "aafeng", parent_permlink: "macbook", depth: 1, url: "/hive-105017/@aafeng/macbook#@bob/re" });
    expect(bridgeMirrorRow(bridgePostSchema.parse(reply))).toBeNull();
  });

  it("moderation: the bridge's muted reasons give HafSQL's mask; a clean post gives 0", () => {
    const clean = bridgeMirrorRow(bridgePostSchema.parse(rawBridgePost()));
    expect(clean?.moderation).toBe(0);
    const muted = bridgeMirrorRow(bridgePostSchema.parse(rawBridgePost({ stats: { gray: true, hide: false, muted_reasons: [0] } })));
    const hafsqlFacts = { is_muted: true, muted_reasons: 1, is_hidden: false, role_id: null, is_grayed: false, listed: false };
    expect(muted?.moderation).toBe(moderationOfFacts(hafsqlFacts, hafsqlFacts));
    expect(muted?.moderation).not.toBe(0);
  });
});

describe("writeChainContent", () => {
  const writes: { sql: string; rows: Record<string, unknown>[] }[] = [];
  const tx = {
    content: { findMany: vi.fn() },
    $executeRawUnsafe: async (sql: string, json: string) => {
      const rows = JSON.parse(json) as Record<string, unknown>[];
      writes.push({ sql, rows });
      return rows.length;
    },
  };

  beforeEach(() => {
    writes.length = 0;
    tx.content.findMany.mockReset();
  });

  it("upserts through the content write, keeping HafSQL's id of a row already mirrored", async () => {
    tx.content.findMany.mockResolvedValue([{ author: "aafeng", permlink: "macbook", sourceId: 137985005 }]);
    const post = bridgePostSchema.parse(rawBridgePost());
    const snap = bridgePostSchema.parse(bridgeSnap);
    await writeChainContent(tx as never, [post, snap], [{ author: "alice", permlink: "gone" }]);

    const upsert = writes.find(({ sql }) => sql.includes("INSERT INTO content"));
    expect(upsert?.rows.find((row) => row.permlink === "macbook")?.source_id).toBe(137985005);
    expect(upsert?.rows.find((row) => row.permlink === "re-peaksnaps-tqi9jz")?.source_id).toBeLessThan(0);
    // Title, tags and body are in the write, so the search-vector triggers fire as for HafSQL rows.
    for (const column of ["title", "tags", "body"]) expect(upsert?.sql).toContain(`${column} = EXCLUDED.${column}`);

    const moderation = writes.find(({ sql }) => sql.includes("moderation = r.moderation"));
    expect(moderation?.rows).toEqual([
      { author: "aafeng", permlink: "macbook", moderation: 0 },
      { author: "jadung", permlink: "re-peaksnaps-tqi9jz", moderation: 0 },
    ]);
    const deleted = writes.find(({ sql }) => sql.includes("deleted = r.deleted"));
    expect(deleted?.rows).toEqual([{ author: "alice", permlink: "gone", deleted: true }]);
  });
});

describe("replyScanStart", () => {
  it("ignores the chain source's negative stand-in ids (a scan from them would cover the whole table)", () => {
    expect(replyScanStart([{ sourceId: 500 }, { sourceId: -42 }, { sourceId: 300 }])).toBe(299);
    expect(replyScanStart([{ sourceId: -1 }])).toBe(0);
  });
});
