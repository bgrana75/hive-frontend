import { describe, expect, it, vi } from "vitest";

import {
  likeOperationJson,
  parseLikeOperation,
  pendingSettledBy,
  PENDING_LIKE_SKEW_MS,
  settlesPending,
  viewerLikeState,
  type LikeOperation,
  type PendingLikeRecord,
} from "./like";

vi.mock("@/server/db", () => ({ getDb: () => null }));
const { writeLikePage } = await import("./like.data");

const T0 = new Date("2026-12-20T10:00:00Z");
const at = (offsetMs: number) => new Date(T0.getTime() + offsetMs);

const pending = (action: "like" | "unlike", createdAt = T0): PendingLikeRecord => ({
  account: "alice",
  author: "bob",
  permlink: "post",
  action,
  createdAt,
});

const operation = (action: "like" | "unlike", timestamp: Date, account = "alice"): LikeOperation => ({
  opId: String(BigInt("483907067522842632") + BigInt(timestamp.getTime())),
  timestamp,
  action,
  account,
  author: "bob",
  permlink: "post",
  app: null,
});

describe("the like operation this app sends", () => {
  it("is exactly what the indexer accepts (LIKES_SPEC §2)", () => {
    const json = likeOperationJson("alice", { author: "bob", permlink: "post", action: "like" }, "hivebr.app/0.1");
    expect(JSON.parse(json)).toEqual(["like", { account: "alice", author: "bob", permlink: "post", app: "hivebr.app/0.1" }]);
    expect(parseLikeOperation({ id: "1", timestamp: T0, requiredPostingAuths: ["alice"], json })).toMatchObject({
      action: "like",
      account: "alice",
      app: "hivebr.app/0.1",
    });
  });
});

describe("pending likes and the ingest", () => {
  it("the same action seen on chain settles a pending like, allowing for clock skew", () => {
    expect(settlesPending(pending("like"), operation("like", at(3_000)))).toBe(true);
    expect(settlesPending(pending("like"), operation("like", at(-PENDING_LIKE_SKEW_MS + 1)))).toBe(true);
    expect(settlesPending(pending("like"), operation("like", at(-PENDING_LIKE_SKEW_MS - 1)))).toBe(false);
  });

  it("an older opposite operation does not settle it; a clearly later one does (latest wins)", () => {
    expect(settlesPending(pending("unlike"), operation("like", at(-60_000)))).toBe(false);
    expect(settlesPending(pending("unlike"), operation("like", at(PENDING_LIKE_SKEW_MS + 1)))).toBe(true);
  });

  it("matches only the same account and target", () => {
    expect(pendingSettledBy([pending("like")], [operation("like", at(1_000), "carol")])).toEqual([]);
    expect(pendingSettledBy([pending("like")], [operation("like", at(1_000))])).toHaveLength(1);
  });

  it("the viewer sees their pending action; the count moves by one only when it differs from the index", () => {
    expect(viewerLikeState(10, false, null)).toEqual({ liked: false, count: 10 });
    expect(viewerLikeState(10, false, "like")).toEqual({ liked: true, count: 11 });
    expect(viewerLikeState(10, true, "like")).toEqual({ liked: true, count: 10 });
    expect(viewerLikeState(10, true, "unlike")).toEqual({ liked: false, count: 9 });
    expect(viewerLikeState(0, true, "unlike")).toEqual({ liked: false, count: 0 });
  });
});

describe("writeLikePage reconciles pending rows with the chain (same key, no double count)", () => {
  function fakeTx(pendingRows: PendingLikeRecord[]) {
    const deletedPending: unknown[] = [];
    const created: unknown[] = [];
    const raw: unknown[][] = [];
    const tx = {
      like: {
        findMany: async () => [],
        createMany: async ({ data }: { data: unknown[] }) => {
          created.push(...data);
          return { count: data.length };
        },
        deleteMany: async () => ({ count: 0 }),
      },
      pendingLike: {
        findMany: async () => pendingRows.map((row) => ({ ...row, txId: null, expiresAt: at(900_000) })),
        deleteMany: async ({ where }: { where: { OR: unknown[] } }) => {
          deletedPending.push(...where.OR);
          return { count: where.OR.length };
        },
      },
      $executeRaw: async (...args: unknown[]) => {
        raw.push(args);
        return 1;
      },
    };
    return { tx, deletedPending, created, raw };
  }

  it("stores the on-chain like once (count +1 via like_count) and deletes the matching pending row", async () => {
    const { tx, deletedPending, created, raw } = fakeTx([pending("like")]);
    const targets = new Map([["bob/post", at(-3_600_000)]]);
    await writeLikePage(tx as never, [operation("like", at(3_000))], targets);
    expect(created).toEqual([expect.objectContaining({ account: "alice", author: "bob", permlink: "post" })]);
    expect(deletedPending).toEqual([{ account: "alice", author: "bob", permlink: "post" }]);
    const deltas = raw.map((call) => call.find((value) => typeof value === "string" && value.includes("delta")));
    expect(deltas.filter(Boolean).map((value) => JSON.parse(String(value)))).toContainEqual([
      { author: "bob", permlink: "post", delta: 1 },
    ]);
  });

  it("keeps a pending row the page does not settle", async () => {
    const { tx, deletedPending } = fakeTx([pending("unlike")]);
    await writeLikePage(tx as never, [operation("like", at(-60_000))], new Map([["bob/post", at(-3_600_000)]]));
    expect(deletedPending).toEqual([]);
  });
});
