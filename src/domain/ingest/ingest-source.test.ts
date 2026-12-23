import { describe, expect, it } from "vitest";

import {
  decideIngestSource,
  handoverCursor,
  HANDOVER_OVERLAP_BLOCKS,
  MAX_BLOCKS_PER_RUN,
  MAX_CATCHUP_BLOCKS,
  mirrorLag,
  planBlocks,
  RECOVER_BLOCKS,
  STALE_BLOCKS,
  type SourceInputs,
} from "./ingest-source";

const LIB = 112_779_620;
const healthy = (lag: number): SourceInputs["hafsql"] => ({ head: LIB - lag });
const inputs = (overrides: Partial<SourceInputs>): SourceInputs => ({ forced: false, onChain: false, hafsql: healthy(3), chainLib: LIB, ...overrides });

describe("decideIngestSource: outage", () => {
  it.each(["breaker-open", "not-configured", "unavailable", "timeout"] as const)("HafSQL %s: the chain", (outage) => {
    expect(decideIngestSource(inputs({ hafsql: { outage } }))).toEqual({ source: "chain", reason: outage, lagBlocks: null });
  });

  it("a probe error that is not an outage (a bug) stays on HafSQL, where the streams show it", () => {
    expect(decideIngestSource(inputs({ hafsql: { failed: true } }))).toMatchObject({ source: "hafsql", reason: "probe-failed" });
  });

  it("no Hive API node answers: HafSQL, even when it is down (there is nothing to fall back to)", () => {
    expect(decideIngestSource(inputs({ hafsql: { outage: "unavailable" }, chainLib: null }))).toMatchObject({ source: "hafsql", reason: "chain-unreachable" });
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
