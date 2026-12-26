import { describe, expect, it } from "vitest";

import {
  commentsLagBlocks,
  decideIngestSource,
  isMirrorStale,
  MIRROR_STALE_SECONDS,
  handoverCursor,
  HANDOVER_OVERLAP_BLOCKS,
  MAX_BLOCKS_PER_RUN,
  MAX_CATCHUP_BLOCKS,
  mirrorLag,
  planBlocks,
  RECOVER_BLOCKS,
  STALE_BLOCKS,
  staleMirrorAlarm,
  type SourceInputs,
} from "./ingest-source";

const LIB = 112_779_620;
const LIB_TIME = new Date("2026-12-26T16:46:00Z");
const CHAIN = { lib: LIB, libTime: LIB_TIME };
const healthy = (lag: number): SourceInputs["hafsql"] => ({ head: LIB - lag });
const inputs = (overrides: Partial<SourceInputs>): SourceInputs => ({ forced: false, onChain: false, hafsql: healthy(3), chain: CHAIN, ...overrides });

describe("decideIngestSource: outage", () => {
  it.each(["breaker-open", "not-configured", "unavailable", "timeout"] as const)("HafSQL %s: the chain", (outage) => {
    expect(decideIngestSource(inputs({ hafsql: { outage } }))).toEqual({ source: "chain", reason: outage, lagBlocks: null });
  });

  it("a probe error that is not an outage (a bug) stays on HafSQL, where the streams show it", () => {
    expect(decideIngestSource(inputs({ hafsql: { failed: true } }))).toMatchObject({ source: "hafsql", reason: "probe-failed" });
  });

  it("no Hive API node answers: HafSQL, even when it is down (there is nothing to fall back to)", () => {
    expect(decideIngestSource(inputs({ hafsql: { outage: "unavailable" }, chain: null }))).toMatchObject({ source: "hafsql", reason: "chain-unreachable" });
  });

  it("forced: the chain, without regard to HafSQL", () => {
    expect(decideIngestSource(inputs({ forced: true }))).toMatchObject({ source: "chain", reason: "forced" });
  });
});

describe("decideIngestSource: staleness, with hysteresis", () => {
  it("a few blocks behind is healthy", () => {
    expect(decideIngestSource(inputs({ hafsql: healthy(3) }))).toEqual({ source: "hafsql", reason: "healthy", lagBlocks: 3 });
  });

  it("switches only beyond STALE_BLOCKS", () => {
    expect(decideIngestSource(inputs({ hafsql: healthy(STALE_BLOCKS) })).source).toBe("hafsql");
    expect(decideIngestSource(inputs({ hafsql: healthy(STALE_BLOCKS + 1) }))).toEqual({ source: "chain", reason: "stale", lagBlocks: STALE_BLOCKS + 1 });
  });

  it("on the chain, stays until HafSQL is within RECOVER_BLOCKS", () => {
    expect(decideIngestSource(inputs({ onChain: true, hafsql: healthy(STALE_BLOCKS - 1) }))).toMatchObject({ source: "chain", reason: "stale" });
    expect(decideIngestSource(inputs({ onChain: true, hafsql: healthy(RECOVER_BLOCKS + 1) })).source).toBe("chain");
    expect(decideIngestSource(inputs({ onChain: true, hafsql: healthy(RECOVER_BLOCKS) }))).toEqual({ source: "hafsql", reason: "recovered", lagBlocks: RECOVER_BLOCKS });
  });

  it("HafSQL ahead of the irreversible block counts as 0 behind", () => {
    expect(decideIngestSource(inputs({ hafsql: { head: LIB + 2 } })).lagBlocks).toBe(0);
  });
});

describe("decideIngestSource: the comments table the content stream reads (2026-12-26)", () => {
  const minutesAgo = (minutes: number) => new Date(LIB_TIME.getTime() - minutes * 60_000);

  it("blocks current and a comment a minute ago: healthy", () => {
    expect(decideIngestSource(inputs({ hafsql: { head: LIB, newestCommentAt: minutesAgo(1) } }))).toEqual({ source: "hafsql", reason: "healthy", lagBlocks: 20 });
  });

  it("blocks current but no comment for more than STALE_BLOCKS: the chain, naming the comments table", () => {
    const decision = decideIngestSource(inputs({ hafsql: { head: LIB, newestCommentAt: minutesAgo(16 * 60) } }));
    expect(decision).toMatchObject({ source: "chain", reason: "content-stale" });
    expect(decision.lagBlocks).toBe(16 * 60 * 20);
  });

  it("blocks behind too: plain stale", () => {
    expect(decideIngestSource(inputs({ hafsql: { head: LIB - 500, newestCommentAt: minutesAgo(20) } }))).toMatchObject({ source: "chain", reason: "stale", lagBlocks: 500 });
  });

  it("on the chain, returns only when the comments table is back within RECOVER_BLOCKS too", () => {
    expect(decideIngestSource(inputs({ onChain: true, hafsql: { head: LIB, newestCommentAt: minutesAgo(5) } })).source).toBe("chain");
    expect(decideIngestSource(inputs({ onChain: true, hafsql: { head: LIB, newestCommentAt: minutesAgo(0.5) } })).source).toBe("hafsql");
  });

  it("commentsLagBlocks: age at the head in blocks; unknown without a comment", () => {
    expect(commentsLagBlocks(minutesAgo(1), CHAIN)).toBe(20);
    expect(commentsLagBlocks(new Date(LIB_TIME.getTime() + 9_000), CHAIN)).toBe(0);
    expect(commentsLagBlocks(null, CHAIN)).toBeNull();
  });
});

describe("isMirrorStale (health)", () => {
  it("stale past MIRROR_STALE_SECONDS; an empty mirror is not reported stale", () => {
    expect(isMirrorStale(MIRROR_STALE_SECONDS)).toBe(false);
    expect(isMirrorStale(MIRROR_STALE_SECONDS + 1)).toBe(true);
    expect(isMirrorStale(15.5 * 3600)).toBe(true);
    expect(isMirrorStale(null)).toBe(false);
  });
});

describe("handoverCursor: where the chain takes over from HafSQL", () => {
  const libTime = new Date("2026-12-23T16:00:00Z");
  const head = { lib: LIB, libTime };

  it("the block of the newest mirrored item, minus the overlap", () => {
    const newest = new Date(libTime.getTime() - 60_000); // 20 blocks ago
    expect(handoverCursor(newest, head)).toBe(LIB - 20 - HANDOVER_OVERLAP_BLOCKS);
  });

  it("rounds the distance up (more overlap, never less)", () => {
    expect(handoverCursor(new Date(libTime.getTime() - 4_000), head)).toBe(LIB - 2 - HANDOVER_OVERLAP_BLOCKS);
  });

  it("never more than MAX_CATCHUP_BLOCKS back", () => {
    expect(handoverCursor(new Date("2026-11-01T00:00:00Z"), head)).toBe(LIB - MAX_CATCHUP_BLOCKS);
  });

  it("an empty mirror starts at the overlap before the head", () => {
    expect(handoverCursor(null, head)).toBe(LIB - HANDOVER_OVERLAP_BLOCKS);
  });

  it("an item newer than the head (clock skew) still gets the overlap", () => {
    expect(handoverCursor(new Date(libTime.getTime() + 30_000), head)).toBe(LIB - HANDOVER_OVERLAP_BLOCKS);
  });
});

describe("planBlocks: bounded, resumable runs", () => {
  it("reads at most MAX_BLOCKS_PER_RUN after the cursor", () => {
    expect(planBlocks(LIB - 1_000, LIB)).toEqual({ cursor: LIB - 1_000, skipped: 0, last: LIB - 1_000 + MAX_BLOCKS_PER_RUN });
  });

  it("stops at the head; nothing to read at the head", () => {
    expect(planBlocks(LIB - 10, LIB).last).toBe(LIB);
    const done = planBlocks(LIB, LIB);
    expect(done.last).toBe(done.cursor);
  });

  it("a cursor older than MAX_CATCHUP_BLOCKS moves up and says how much it skipped", () => {
    expect(planBlocks(LIB - MAX_CATCHUP_BLOCKS - 500, LIB)).toMatchObject({ cursor: LIB - MAX_CATCHUP_BLOCKS, skipped: 500 });
  });
});

describe("mirrorLag", () => {
  it("blocks and seconds behind; unknown without both positions", () => {
    expect(mirrorLag(LIB, LIB - 20)).toEqual({ blocks: 20, seconds: 60 });
    expect(mirrorLag(LIB, LIB + 1)).toEqual({ blocks: 0, seconds: 0 });
    expect(mirrorLag(null, LIB)).toBeNull();
    expect(mirrorLag(LIB, null)).toBeNull();
  });
});

describe("staleMirrorAlarm (one line per pass)", () => {
  const now = Date.parse("2026-12-26T16:47:00Z");
  it("names the newest item, its age and the threshold once the mirror is stale", () => {
    const line = staleMirrorAlarm(new Date("2026-12-26T01:09:57Z"), now);
    expect(line).toContain("mirror stale");
    expect(line).toContain("2026-12-26T01:09:57.000Z");
    expect(line).toContain("937 min old");
    expect(line).toContain(`threshold ${MIRROR_STALE_SECONDS / 60} min`);
  });

  it("is null for a fresh or empty mirror", () => {
    expect(staleMirrorAlarm(new Date(now - MIRROR_STALE_SECONDS * 1000), now)).toBeNull();
    expect(staleMirrorAlarm(null, now)).toBeNull();
  });
});
