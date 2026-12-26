import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainBlock, ChainOperation } from "./chain-blocks";
import { HANDOVER_OVERLAP_BLOCKS, HIVEMIND_HOLD_BLOCKS, MAX_BLOCKS_PER_RUN, MAX_POST_CALLS_PER_RUN } from "./ingest-source";

/**
 * The block source's run (`ingestChainBlocks`): where it starts, what each committed batch moves
 * the `chain` cursor to, and the bounds. The writes themselves are mocked; their mapping is tested
 * in content-chain.test.ts.
 */

const m = vi.hoisted(() => ({
  cursors: new Map<string, string | null>(),
  commits: [] as { stream: string; expected: string | null; next: string | null }[],
  blocks: new Map<number, ChainBlock>(),
  posts: new Set<string>(),
  newest: null as Date | null,
  writes: [] as { posts: string[]; deleted: string[]; likes: number; reblogs?: { account: string; undo: boolean }[] }[],
}));

vi.mock("./ingest.data", () => ({
  readStreamState: async (stream: string) => ({ cursor: m.cursors.get(stream) ?? null, completedAt: null }),
  commitPage: async (stream: string, expected: string | null, next: string | null, write: (tx: unknown) => Promise<number>) => {
    if ((m.cursors.get(stream) ?? null) !== expected) throw new Error(`conflict on ${stream}`);
    m.cursors.set(stream, next);
    m.commits.push({ stream, expected, next });
    return write({});
  },
  finishRun: async () => undefined,
}));
vi.mock("./chain-blocks.data", () => ({
  readBlocks: async (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => m.blocks.get(from + index) ?? { num: from + index, timestamp: new Date(), operations: [] }).filter(
      ({ num }) => num <= LIB,
    ),
}));
vi.mock("@/domain/content/content.data", () => ({
  newestMirroredAt: async () => m.newest,
  readBridgePostsMetered: async (keys: { author: string; permlink: string }[], calls: { queries: number }) => {
    calls.queries += keys.length;
    const found = new Map<string, { author: string; permlink: string; created: Date }>();
    for (const { author, permlink } of keys) {
      if (m.posts.has(`${author}/${permlink}`)) found.set(`${author}/${permlink}`, { author, permlink, created: new Date(0) });
    }
    return found;
  },
  chainCommentCreatedAt: async () => new Map(),
  writeChainContent: async (_tx: unknown, posts: { author: string; permlink: string }[], deleted: { author: string; permlink: string }[]) => {
    m.writes.push({ posts: posts.map((p) => `${p.author}/${p.permlink}`), deleted: deleted.map((d) => `${d.author}/${d.permlink}`), likes: 0 });
    return posts.length + deleted.length;
  },
}));
vi.mock("@/domain/like/like.data", () => ({
  writeLikePage: async (_tx: unknown, likes: unknown[]) => {
    const last = m.writes[m.writes.length - 1];
    if (last) last.likes = likes.length;
    return likes.length;
  },
}));

vi.mock("@/domain/reblog/reblog.data", () => ({
  writeReblogPage: async (_tx: unknown, reblogs: { account: string; undo: boolean }[]) => {
    const last = m.writes[m.writes.length - 1];
    if (last && reblogs.length > 0) last.reblogs = reblogs.map(({ account, undo }) => ({ account, undo }));
    return reblogs.length;
  },
}));

const LIB = 1_000_000;
const libTime = new Date("2026-12-23T16:00:00Z");
const head = { lib: LIB, libTime };

const { ingestChainBlocks } = await import("./chain-ingest.data");

/** A block with root posts by `author`, one per permlink; their bridge posts exist unless `missing`. */
function postsAt(num: number, author: string, permlinks: string[], { missing = false } = {}) {
  const operations: ChainOperation[] = permlinks.map((permlink, position) => ({ type: "comment", position, author, permlink, parentAuthor: "" }));
  m.blocks.set(num, { num, timestamp: new Date(), operations });
  if (!missing) for (const permlink of permlinks) m.posts.add(`${author}/${permlink}`);
}

beforeEach(() => {
  m.cursors.clear();
  m.commits.length = 0;
  m.blocks.clear();
  m.posts.clear();
  m.writes.length = 0;
  m.newest = null;
});

describe("hand-over HafSQL → chain", () => {
  it("starts at the newest mirrored item's block minus the overlap, recorded before any batch", async () => {
    m.newest = new Date(libTime.getTime() - 30_000); // 10 blocks before the head
    postsAt(LIB - 15, "alice", ["new-post"]);
    const result = await ingestChainBlocks(head);
    const start = LIB - 10 - HANDOVER_OVERLAP_BLOCKS;
    expect(m.commits[0]).toEqual({ stream: "chain", expected: null, next: String(start) });
    // 210 blocks to the head: this run reads MAX_BLOCKS_PER_RUN of them, the next run the rest.
    expect(m.cursors.get("chain")).toBe(String(start + MAX_BLOCKS_PER_RUN));
    expect(m.writes.flatMap(({ posts }) => posts)).toEqual(["alice/new-post"]);
    expect(result.details).toMatchObject({ blocks: MAX_BLOCKS_PER_RUN, behind: 10 });
  });

  it("never touches HafSQL's cursors: they wait, and re-read everything once HafSQL is back", async () => {
    m.cursors.set("content", "137985005");
    m.cursors.set("likes", "123");
    m.cursors.set("chain", String(LIB - 20));
    postsAt(LIB - 3, "alice", ["p"]);
    await ingestChainBlocks(head);
    expect(m.commits.every(({ stream }) => stream === "chain")).toBe(true);
    expect(m.cursors.get("content")).toBe("137985005");
    expect(m.cursors.get("likes")).toBe("123");
  });

  it("resumes from its own cursor on the next run, without re-reading", async () => {
    m.cursors.set("chain", String(LIB - 20));
    await ingestChainBlocks(head);
    expect(m.commits[0]).toMatchObject({ expected: String(LIB - 20) });
    expect(m.cursors.get("chain")).toBe(String(LIB));
  });

  it("a concurrent pass that moved the cursor first wins; this one stops (IngestConflictError in the job)", async () => {
    m.cursors.set("chain", String(LIB - 20));
    const run = ingestChainBlocks(head);
    m.cursors.set("chain", String(LIB - 10));
    await expect(run).rejects.toThrow(/conflict/);
  });
});

describe("bounded runs", () => {
  it("at most MAX_BLOCKS_PER_RUN blocks; the rest next run", async () => {
    m.cursors.set("chain", String(LIB - 1_000));
    const result = await ingestChainBlocks(head);
    expect(m.cursors.get("chain")).toBe(String(LIB - 1_000 + MAX_BLOCKS_PER_RUN));
    expect(result.rpc?.queries).toBe(MAX_BLOCKS_PER_RUN / 50);
    expect(result.details).toMatchObject({ behind: 1_000 - MAX_BLOCKS_PER_RUN });
  });

  it("cuts the range where the post reads run out, and continues there next run", async () => {
    m.cursors.set("chain", String(LIB - 100));
    const perBlock = 20;
    for (let num = LIB - 99; num <= LIB - 90; num++) postsAt(num, `a${num}`, Array.from({ length: perBlock }, (_, i) => `p${i}`));
    await ingestChainBlocks(head);
    const posts = m.writes.flatMap(({ posts: written }) => written);
    expect(posts.length).toBeLessThanOrEqual(MAX_POST_CALLS_PER_RUN);
    const reached = Number(m.cursors.get("chain"));
    expect(reached).toBe(LIB - 100 + MAX_POST_CALLS_PER_RUN / perBlock);

    m.writes.length = 0;
    await ingestChainBlocks(head);
    expect(m.writes.flatMap(({ posts: written }) => written)[0]).toBe(`a${reached + 1}/p0`);
  });

  it("a block busier than the whole budget is still read when it comes first (no stall)", async () => {
    m.cursors.set("chain", String(LIB - 10));
    postsAt(LIB - 9, "busy", Array.from({ length: MAX_POST_CALLS_PER_RUN + 5 }, (_, i) => `p${i}`));
    await ingestChainBlocks(head);
    expect(Number(m.cursors.get("chain"))).toBeGreaterThanOrEqual(LIB - 9);
  });
});

describe("hivemind lag", () => {
  it("a recent post the node does not have yet holds the cursor before its block", async () => {
    m.cursors.set("chain", String(LIB - 20));
    postsAt(LIB - 15, "alice", ["ok"]);
    postsAt(LIB - 5, "bob", ["not-yet"], { missing: true });
    const result = await ingestChainBlocks(head);
    expect(m.cursors.get("chain")).toBe(String(LIB - 6));
    expect(m.writes.flatMap(({ posts }) => posts)).toEqual(["alice/ok"]);
    expect(result.details).toMatchObject({ held: 1 });
  });

  it("an old miss is counted and skipped (deleted since; HafSQL fills it later)", async () => {
    m.cursors.set("chain", String(LIB - HIVEMIND_HOLD_BLOCKS - 50));
    postsAt(LIB - HIVEMIND_HOLD_BLOCKS - 40, "carol", ["gone"], { missing: true });
    const result = await ingestChainBlocks(head);
    expect(m.cursors.get("chain")).toBe(String(LIB));
    expect(result.details).toMatchObject({ missing: 1, held: 0 });
  });
});

describe("deletes and likes", () => {
  it("a delete op marks the item deleted; likes go to the likes index in the same commit", async () => {
    m.cursors.set("chain", String(LIB - 10));
    m.blocks.set(LIB - 5, {
      num: LIB - 5,
      timestamp: new Date(),
      operations: [
        { type: "delete", position: 0, author: "alice", permlink: "old" },
        { type: "custom_json", position: 1, id: "like", requiredPostingAuths: ["bob"], json: JSON.stringify(["like", { account: "bob", author: "alice", permlink: "x" }]) },
      ],
    });
    await ingestChainBlocks(head);
    expect(m.writes).toEqual([{ posts: [], deleted: ["alice/old"], likes: 1 }]);
  });
});

describe("reblogs", () => {
  it("reblogs and undos under either id (own-post reblogs too) go to the reblog index in the same commit; other follow ops are dropped", async () => {
    m.cursors.set("chain", String(LIB - 10));
    const reblog = (position: number, id: string, account: string, body: Record<string, string>) => ({
      type: "custom_json" as const,
      position,
      id,
      requiredPostingAuths: [account],
      json: JSON.stringify(["reblog", { account, ...body }]),
    });
    m.blocks.set(LIB - 5, {
      num: LIB - 5,
      timestamp: new Date(),
      operations: [
        { type: "delete", position: 0, author: "alice", permlink: "old" },
        reblog(1, "follow", "bob", { author: "alice", permlink: "x" }),
        reblog(2, "reblog", "carol", { author: "alice", permlink: "x", delete: "delete" }),
        reblog(3, "follow", "alice", { author: "alice", permlink: "x" }),
        { type: "custom_json", position: 4, id: "follow", requiredPostingAuths: ["dave"], json: JSON.stringify(["follow", { follower: "dave", following: "alice", what: ["blog"] }]) },
      ],
    });
    const result = await ingestChainBlocks(head);
    expect(m.writes).toEqual([
      {
        posts: [],
        deleted: ["alice/old"],
        likes: 0,
        reblogs: [
          { account: "bob", undo: false },
          { account: "carol", undo: true },
          { account: "alice", undo: false },
        ],
      },
    ]);
    expect(result.details).toMatchObject({ reblogs: 3 });
  });
});
