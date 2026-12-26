import { beforeEach, describe, expect, it, vi } from "vitest";

import { CHAIN_ACTIVE_WINDOW_MS, STALE_BLOCKS } from "./ingest-source";

/**
 * The pass's source from live probes (`decidePassSource`): HafSQL errors are classified by the
 * request-time fallback's `hafsqlOutageOf`; the chain head comes from a Hive API node. Then the
 * hand-back to HafSQL and the status /api/health shows.
 */

const m = vi.hoisted(() => ({
  query: vi.fn(),
  chainHead: vi.fn(),
  forced: false,
  rows: [] as { stream: string; cursor: string | null; completedAt: Date | null; updatedAt: Date }[],
  updateMany: vi.fn(),
  newest: null as Date | null,
}));

vi.mock("@/config/env", () => ({
  env: {
    get INGEST_FORCE_FALLBACK() {
      return m.forced;
    },
  },
}));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));
vi.mock("./chain-blocks.data", () => ({ readChainHead: m.chainHead }));
vi.mock("@/domain/content/content.data", () => ({ newestMirroredAt: async () => m.newest }));
vi.mock("@/server/db", () => ({
  getDb: () => ({
    ingestState: {
      findUnique: async ({ where }: { where: { stream: string } }) => m.rows.find(({ stream }) => stream === where.stream) ?? null,
      findMany: async () => m.rows,
      updateMany: m.updateMany,
    },
  }),
}));

const { HafsqlUnavailableError, HafsqlConfigError } = await import("@/server/hafsql/errors");
const { decidePassSource, endChainFallback, readIngestSourceHealth, readStaleMirrorAlarm } = await import("./ingest-source.data");

const LIB = 1_000_000;
const head = { lib: LIB, libTime: new Date("2026-12-23T16:00:00Z") };

beforeEach(() => {
  m.query.mockReset();
  m.chainHead.mockReset().mockResolvedValue(head);
  m.forced = false;
  m.rows = [];
  m.updateMany.mockReset();
  m.newest = null;
});

/** The probe's one row: HafSQL's newest block and its comments table's newest row. */
const heads = (block: number, newestCommentAt: Date | null = new Date(head.libTime.getTime() - 30_000)) => [
  { block_num: block, newest_comment_at: newestCommentAt },
];

describe("decidePassSource: outage classification", () => {
  it("HafSQL answers near the head: HafSQL", async () => {
    m.query.mockResolvedValue(heads(LIB - 2).map((row) => ({ ...row, block_num: String(row.block_num) })));
    expect(await decidePassSource()).toMatchObject({ source: "hafsql", reason: "healthy", lagBlocks: 10, head, wasOnChain: false });
  });

  it.each([
    ["breaker-open", new HafsqlUnavailableError()],
    ["not-configured", new HafsqlConfigError(["HAFSQL_HOST"])],
    ["timeout", Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" })],
    ["unavailable", Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })],
    ["unavailable", Object.assign(new Error("sorry, too many clients"), { code: "53300" })],
  ])("%s: the chain", async (reason, error) => {
    m.query.mockRejectedValue(error);
    expect(await decidePassSource()).toMatchObject({ source: "chain", reason });
  });

  it("a SQL bug in the probe is not an outage: HafSQL, so the streams surface it", async () => {
    m.query.mockRejectedValue(Object.assign(new Error('relation "x" does not exist'), { code: "42P01" }));
    expect(await decidePassSource()).toMatchObject({ source: "hafsql", reason: "probe-failed" });
  });

  it("staleness: HafSQL answering but STALE_BLOCKS + 1 behind: the chain", async () => {
    m.query.mockResolvedValue(heads(LIB - STALE_BLOCKS - 1));
    expect(await decidePassSource()).toMatchObject({ source: "chain", reason: "stale" });
  });

  it("blocks current, comments table 15 hours old (2026-12-26): the chain, content-stale", async () => {
    m.query.mockResolvedValue(heads(LIB, new Date(head.libTime.getTime() - 15 * 3_600_000)));
    expect(await decidePassSource()).toMatchObject({ source: "chain", reason: "content-stale" });
  });

  it("on the chain already (cursor set), HafSQL 50 blocks behind: stays on the chain", async () => {
    m.rows = [{ stream: "chain", cursor: String(LIB - 5), completedAt: null, updatedAt: new Date() }];
    m.query.mockResolvedValue(heads(LIB - 50));
    expect(await decidePassSource()).toMatchObject({ source: "chain", reason: "stale", wasOnChain: true });
  });

  it("no Hive API node answers: HafSQL", async () => {
    m.chainHead.mockRejectedValue(new Error("no node"));
    m.query.mockRejectedValue(new HafsqlUnavailableError());
    expect(await decidePassSource()).toMatchObject({ source: "hafsql", reason: "chain-unreachable", head: null });
  });

  it("INGEST_FORCE_FALLBACK: the chain, without asking HafSQL", async () => {
    m.forced = true;
    expect(await decidePassSource()).toMatchObject({ source: "chain", reason: "forced" });
    expect(m.query).not.toHaveBeenCalled();
  });
});

describe("hand-back and health", () => {
  it("the mirror's newest item older than MIRROR_STALE_SECONDS marks the content stale, with both ages", async () => {
    const now = Date.now();
    m.newest = new Date(now - 15.5 * 3_600_000);
    const health = await readIngestSourceHealth({ chainLib: LIB, hafsqlHead: LIB, hafsqlNewestCommentAt: new Date(now - 20_000) }, now);
    expect(health).toMatchObject({ newestContentAgeSeconds: 55_800, hafsqlCommentsAgeSeconds: 20, contentStale: true, source: "hafsql" });
  });

  it("a fresh mirror is not stale", async () => {
    const now = Date.now();
    m.newest = new Date(now - 90_000);
    expect((await readIngestSourceHealth({ chainLib: LIB, hafsqlHead: LIB }, now)).contentStale).toBe(false);
  });

  it("the per-pass alarm line comes from the mirror's newest item, null when fresh", async () => {
    const now = Date.now();
    m.newest = new Date(now - 15.5 * 3_600_000);
    expect(await readStaleMirrorAlarm(now)).toContain("mirror stale");
    m.newest = new Date(now - 90_000);
    expect(await readStaleMirrorAlarm(now)).toBeNull();
  });

  it("endChainFallback clears the chain cursor", async () => {
    await endChainFallback();
    expect(m.updateMany).toHaveBeenCalledWith({ where: { stream: "chain" }, data: { cursor: null } });
  });

  it("on the chain: source chain, lag from the chain cursor", async () => {
    const now = Date.now();
    m.rows = [
      { stream: "chain", cursor: String(LIB - 40), completedAt: null, updatedAt: new Date(now - 20_000) },
      { stream: "content", cursor: "1", completedAt: new Date(now - 3_600_000), updatedAt: new Date(now - 3_600_000) },
    ];
    expect(await readIngestSourceHealth({ chainLib: LIB, hafsqlHead: null }, now)).toEqual({
      source: "chain",
      chainRunAt: new Date(now - 20_000).toISOString(),
      behindBlocks: 40,
      behindSeconds: 120,
      caughtUpAt: new Date(now - 3_600_000).toISOString(),
      newestContentAt: null,
      newestContentAgeSeconds: null,
      hafsqlCommentsAgeSeconds: null,
      contentStale: false,
    });
  });

  it("a chain cursor not written for CHAIN_ACTIVE_WINDOW_MS no longer counts as running on the chain", async () => {
    const now = Date.now();
    m.rows = [{ stream: "chain", cursor: String(LIB - 40), completedAt: null, updatedAt: new Date(now - CHAIN_ACTIVE_WINDOW_MS - 1) }];
    expect(await readIngestSourceHealth({ chainLib: LIB, hafsqlHead: LIB - 3 }, now)).toMatchObject({ source: "hafsql", behindBlocks: 3 });
  });
});
